"use strict";

const player = $("player");
let currentVideoId = null;
let loadedUrl = "";
let loadSequence = 0;
let copyingVideos = false;
const audioTypes = {
  mp3:"audio/mpeg", wav:"audio/wav", m4a:"audio/mp4", aac:"audio/aac",
  flac:"audio/flac", ogg:"audio/ogg", oga:"audio/ogg", opus:"audio/ogg",
  aif:"audio/aiff", aiff:"audio/aiff", wma:"audio/x-ms-wma", weba:"audio/webm"
};
const audioExtensions = Object.keys(audioTypes);
function audioTypeFromName(name) {
  const ext = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  return Object.hasOwn(audioTypes,ext) ? audioTypes[ext] : "";
}
function recordAudioType(record) {
  return record.mimeType?.startsWith("audio/") ? record.mimeType : audioTypeFromName(record.name);
}
$("videoFiles").accept += ","+audioExtensions.map(ext=>"."+ext).join(",");

function validVideoLibrary(videos) {
  if (videos === undefined) return true;
  return Array.isArray(videos) && videos.every(v =>
    typeof v?.id === "string" && typeof v.name === "string" && typeof v.memo === "string" &&
    (v.displayName === undefined || typeof v.displayName === "string") &&
    (v.sourceFileName === undefined || typeof v.sourceFileName === "string") &&
    (v.prompt === undefined || typeof v.prompt === "string") &&
    (v.mimeType === undefined || typeof v.mimeType === "string") &&
    /^videos\/[^/\\]+$/.test(v.path) && Array.isArray(v.marks) &&
    v.marks.every(m => typeof m?.id === "string" && Number.isFinite(m.start) && m.start >= 0 &&
      (m.end === null || (Number.isFinite(m.end) && m.end >= m.start)) &&
      ["可用","不可用"].includes(m.status) && typeof m.text === "string"));
}

function videoRecords() { return book.videos || []; }
function currentVideo() { return videoRecords().find(v => v.id === currentVideoId); }
function videoDisplayName(record) { return record.displayName || record.sourceFileName || record.name; }
function videoTags(record) {
  return Array.isArray(record?.tags) ? record.tags.filter(t=>typeof t==="string" && t.trim()) : [];
}

function editVideoTags(record) {
  if (!record || !videoRecords().includes(record)) return;
  const current=videoTags(record);
  const update=(name,remove=false)=>{
    name=name.trim();
    if (!name || !videoRecords().includes(record)) return;
    const tags=videoTags(record);
    if(remove || !tags.includes(name)){
      record.tags=remove ? tags.filter(t=>t!==name) : [...tags,name];
      changed();renderLibrary();
    }
    $("dialog").close();
  };
  const form=make("form"), input=make("input"), add=make("button","primary","添加");
  input.required=true;input.placeholder="例如：第二批";add.type="submit";
  form.append(field("新标签",input),add);
  form.onsubmit=e=>{e.preventDefault();update(input.value);};
  const sections=[make("p","sub",videoDisplayName(record)),form];
  const choices=(heading,tags,remove)=>{
    if(!tags.length)return;
    const row=make("div","videoTagChoices");
    for(const t of tags)row.append(button(remove?t+" ×":t,()=>update(t,remove)));
    sections.push(make("p","sub",heading),row);
  };
  choices("已添加 · 点击移除",current,true);
  choices("本项目标签 · 点击添加",[...new Set(videoRecords().flatMap(videoTags))].filter(t=>!current.includes(t)),false);
  modal("素材标签",...sections);input.focus();
}
$("editVideoTags").onclick=()=>editVideoTags(currentVideo());

function videoNameFromMemo(record) {
  return (record?.memo || "").trim().replace(/\s+/g," ");
}

function pendingVideoName(record) {
  if (!videoNameFromMemo(record)) return "";
  const target=videoDiskName(record);
  // 旧项目的显示名可能已经等于备注，但磁盘上还是导入时的文件名。
  return target===(record.sourceFileName || record.name) && target===videoDisplayName(record) ? "" : target;
}

function updateMemoRename(record) {
  const target=pendingVideoName(record), button=$("renameFromMemo");
  button.disabled=!target;
  button.title=target ? "在原目录复制为「"+target+"」，核对成功后删除旧文件" :
    (videoNameFromMemo(record) ? "文件名与显示名已一致" : "请先填写整段备注");
}

$("renameFromMemo").onclick=()=>run(()=>videoDiskAction(currentVideo(),"copyRename"));

function bindVideoNotes(record) {
  for (const [id, key] of [["videoMemo","memo"], ["videoPrompt","prompt"]]) {
    const field = $(id);
    field.value = record[key] ?? "";
    field.oninput = () => { record[key] = field.value; changed(field); };
  }
}

function timestamp(seconds) {
  const tenths = Math.floor(seconds * 10 + 0.000001);
  return Math.floor(tenths / 600) + ":" + String(Math.floor(tenths / 10) % 60).padStart(2,"0") + "." + tenths % 10;
}

function videoTimeRange(mark) {
  return timestamp(mark.start) + (mark.end === null ? "" : " – " + timestamp(mark.end));
}

function videoNotesText(record,filename) {
  const audio = recordAudioType(record);
  const lines = ["项目　"+book.name, (audio ? "音频　" : "视频　")+filename];
  const sourceName=record.sourceFileName || record.name;
  if (filename !== sourceName) lines.push("原文件名　"+sourceName);
  if (videoTags(record).length) lines.push("标签　"+videoTags(record).join("、"));
  lines.push("", "【整段备注】", record.memo?.trim() ? record.memo : "未填写", "", "【镜头备注】");
  for (const mark of [...record.marks].sort((a,b) => a.start - b.start)) {
    lines.push([videoTimeRange(mark),mark.status,mark.text].filter(Boolean).join("　"));
  }
  if (!record.marks.length) lines.push("暂无时间码标记");
  lines.push("", "【提示词】", record.prompt?.trim() ? record.prompt : "未填写", "");
  return lines.join("\n").replace(/\r\n?|\n/g,"\r\n");
}

function videoExportNames(record,file,used) {
  const title = videoNameFromMemo(record) || videoDisplayName(record);
  const clean = title.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").replace(/[. ]+$/,"");
  const suffix = record.name.replace(/[. ]+$/,"").match(/\.[a-z0-9]{1,8}$/i)?.[0] || "";
  const fallback = {"video/mp4":".mp4","video/webm":".webm","video/quicktime":".mov","video/x-matroska":".mkv"};
  const audioExt = audioExtensions.find(ext => audioTypes[ext] === (record.mimeType || file.type));
  const ext = suffix && suffix.toLowerCase() !== ".txt" ? suffix :
    (audioExt ? "."+audioExt : fallback[file.type] || ".video");
  const ending = [suffix,ext].find(s => s && clean.toLowerCase().endsWith(s.toLowerCase()));
  let base = (ending ? clean.slice(0,-ending.length) : clean).replace(/[. ]+$/,"") || "视频";
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(base)) base = "_"+base;
  // Keep each pair extractable on both Windows and UTF-8 filesystems, including a collision suffix.
  const encoder = new TextEncoder();
  let stem = "", bytes = 0;
  for (const ch of base) {
    bytes += encoder.encode(ch).length;
    if (bytes > 235) break;
    stem += ch;
  }
  let name = stem, n = 1;
  while (used.has(name.normalize("NFC").toLowerCase())) name = stem+" ("+(++n)+")";
  used.add(name.normalize("NFC").toLowerCase());
  return {video:name+ext, notes:name+".txt"};
}

$("downloadVideo").onclick = () => run(async () => {
  const record = currentVideo();
  if (!record) return;
  const file = await readMedia(record.path);
  const names = videoExportNames(record,file,new Set());
  download(file,names.video);
});

function exportVideos(all) {
  const records = all ? videoRecords() : [currentVideo()].filter(Boolean);
  if (!records.length) return message("请先导入视频。");
  const number = String(videoRecords().indexOf(records[0])+1).padStart(2,"0");
  const label = all ? "全部视频及备注" : "视频"+number+"及备注";
  return exportVideoArchive(records,label,true);
}

function exportVideoArchive(records,label,includeNotes) {
  const title=includeNotes ? "导出视频及备注" : "打包下载";
  const success=includeNotes ? "已导出 "+records.length+" 条视频及同名备注。" : "已打包 "+records.length+" 条素材。";
  return exportZipArchive(title,exportName(label,"zip"),"lishun-videos",async target => {
    const entries = [], used = new Set();
    for (const record of records) {
      let file;
      try {
        if (target && (await mediaRoot(record.path).resolve(target))?.join("/") === record.path)
          throw Error("请另选 ZIP 的保存位置，以保留原视频。");
        file = await readMedia(record.path);
      } catch (error) { throw Error("无法导出「"+videoDisplayName(record)+"」："+error.message); }
      const names = videoExportNames(record,file,used);
      entries.push([names.video,file]);
      if (includeNotes) entries.push([names.notes,new Blob(["\uFEFF",videoNotesText(record,names.video)],{type:"text/plain;charset=utf-8"})]);
    }
    return entries;
  },success);
}

function videoExportOptions() {
  const current = currentVideo();
  const options = [[false,"当前视频及备注",current ? videoDisplayName(current) : "请先选择视频"],
    [true,"全部视频及备注",videoRecords().length+" 条视频，每条附同名 TXT"]].map(([all,label,detail]) => {
    const item = button("",() => exportVideos(all),"option");
    item.disabled = all ? !videoRecords().length : !currentVideo();
    item.append(make("strong","",label+" · ZIP"),make("small","",detail));
    return item;
  });
  const count=selectedVideoRecords().length;
  if (count) {
    const selected=button("",downloadSelectedVideos,"option");
    selected.append(make("strong","","打包下载所选素材 · ZIP"),make("small","",count+" 条原始素材，优先用整段备注命名"));
    options.unshift(selected);
  }
  return options;
}

function playable() { return player.readyState >= 1 && !player.error; }

function setPlaybackTools(available) {
  $("markGood").disabled = $("markBad").disabled = !available;
  for (const b of $("videoMarks").querySelectorAll("[data-playback]")) b.disabled = !available;
}

function clearPlayer() {
  loadSequence++;
  player.onloadedmetadata = player.onerror = null;
  player.pause();
  player.removeAttribute("src");
  player.load();
  if (loadedUrl) URL.revokeObjectURL(loadedUrl);
  loadedUrl = "";
  $("videoTime").textContent = timestamp(0);
  setPlaybackTools(false);
}

function showVideoError(text) {
  $("videoError").textContent = text;
  $("videoError").hidden = false;
  setPlaybackTools(false);
}

function matchesVideoSearch(record,terms) {
  const tags=videoTags(record);
  const text = [record.name, record.sourceFileName, record.displayName, record.memo, record.prompt, ...tags, ...record.marks.map(mark => mark.text)]
    .join("\n").normalize("NFKC").toLowerCase();
  return terms.every(term => {
    if (term === "可用" || term === "不可用") return tags.includes(term) || record.marks.some(mark => mark.status === term);
    return text.includes(term);
  });
}

$("videoSearch").oninput = () => {
  renderLibrary();
  $("videoList").scrollTop = 0;
};
$("videoEditor").addEventListener("input", event => {
  if (event.target.id === "videoMemo") updateMemoRename(currentVideo());
  if (event.target.matches("textarea") && $("videoSearch").value.trim()) renderLibrary();
});

function removeLibraryMedia(record) {
  if (!book || projectBusy || copyingVideos) return;
  const library=videoRecords(), bulk=record===null;
  if (!library.length || (!bulk && !library.includes(record))) return;
  const label=bulk ? "清空全部 "+library.length+" 条素材" : "删除「"+videoDisplayName(record)+"」";
  if (!confirm("从「"+book.name+"」"+label+"及其备注、提示词和标记？\n磁盘上的文件会保留，可按 Ctrl+Z 撤销。")) return;
  const index=library.findIndex(record=>record.id===currentVideoId);
  book.videos=bulk ? [] : library.filter(item=>item!==record);
  if (bulk) $("videoSearch").value="";
  changed();
  if (currentVideo()) renderLibrary();
  else {
    const terms=$("videoSearch").value.trim().normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
    const visible=record=>matchesVideoSearch(record,terms);
    const next=book.videos.slice(Math.max(0,index)).find(visible) || book.videos.findLast(visible);
    showVideo(next?.id);
  }
  message((bulk ? "已清空" : "已删除")+"，可按 Ctrl+Z 撤销");
}

$("clearVideos").onclick=()=>removeLibraryMedia(null);
$("deleteMedia").onclick=()=>removeLibraryMedia(currentVideo());

function renderLibrary() {
  const list = $("videoList");
  const current = currentVideo();
  updateMemoRename(current);
  const title = $("videoTitle");
  title.textContent = current ? videoDisplayName(current) : "";
  title.title = title.textContent;
  list.replaceChildren();
  const terms = $("videoSearch").value.normalize("NFKC").toLowerCase().match(/\S+/g) || [];
  const records = videoRecords();
  $("clearVideos").disabled=copyingVideos || !records.length;
  $("deleteMedia").disabled=copyingVideos || !current;
  const matches = terms.length ? records.filter(record => matchesVideoSearch(record,terms)) : records;
  $("videoCount").textContent = terms.length ? matches.length+" / "+records.length+" 条" : (records.length ? records.length+" 条" : "");
  if (terms.length && !matches.length) list.append(make("p","videoNoMatch sub","未找到匹配的素材"));
  for (const record of matches) {
    const entry = button("", event => clickVideoEntry(event,record), "videoEntry quiet");
    const label = make("span",record.displayName ? "videoAlias" : "",videoDisplayName(record));
    if (record.displayName) label.title = record.displayName;
    entry.append(label);
    const tags=videoTags(record);
    if(tags.length){
      const chips=make("span","videoTagChoices");
      for(const tag of tags)chips.append(make("span","videoTagChip",tag));
      entry.append(chips);
    }
    entry.title = record.sourceFileName || record.name;
    entry.oncontextmenu = event => {
      event.preventDefault();
      popover(entry, [
        videoCopyItem(record),
        {label:"标签…", fn:() => editVideoTags(record)},
        {label:"重命名",disabled:!pendingVideoName(record),fn:()=>videoDiskAction(record,"copyRename")},
        {label:"定位原视频", fn:() => revealVideoFile(record)},
        {label:"删除",danger:true,disabled:copyingVideos,fn:()=>removeLibraryMedia(record)}
      ], {x:event.clientX,y:event.clientY});
    };
    entry.setAttribute("aria-pressed", String(currentVideoId === record.id));
    const good = record.marks.filter(m => m.status === "可用").length;
    const bad = record.marks.length - good;
    entry.classList.toggle("hasUsable",good > 0);
    const summary = [good && "✓ "+good+" 段可用",bad && bad+" 段不可用"].filter(Boolean).join(" · ") || "暂无镜头标记";
    entry.append(make("small","",summary));
    list.append(videoBatchRow(record,entry));
  }
  syncVideoBatch();
}

function seekTo(time) {
  player.pause();
  player.currentTime = time;
}

// 播放到哪条备注，就点亮哪条。
function trackPlayhead() {
  const time = player.currentTime || 0;
  $("videoTime").textContent = timestamp(time);
  for (const item of $("videoMarks").children) {
    const start = Number(item.dataset.start), end = item.dataset.end === "" ? start + 0.4 : Number(item.dataset.end);
    item.classList.toggle("playing", playable() && time >= start - 0.05 && time <= end);
  }
}
player.addEventListener("timeupdate", trackPlayhead);
player.addEventListener("seeked", trackPlayhead);

function renderMarks(record, focusId) {
  const list = $("videoMarks");
  list.replaceChildren();
  $("markCount").textContent = record.marks.length ? record.marks.length + " 条" : "";
  if (!record.marks.length) list.append(make("p","empty","播放到镜头起点，点「可用」或「不可用」记下时间码。"));
  for (const mark of [...record.marks].sort((a,b) => a.start - b.start)) {
    const article = make("article","videoMark");
    article.dataset.start = mark.start;
    article.dataset.end = mark.end === null ? "" : mark.end;
    const controls = make("div","markTools");
    const range = videoTimeRange(mark);
    const seek = button(range, () => seekTo(mark.start), "timecode quiet");
    seek.title = "跳到镜头起点";
    const verdict = button(mark.status, () => {
      mark.status = mark.status === "可用" ? "不可用" : "可用";
      changed();
      renderMarks(record);
      renderLibrary();
    }, "verdict " + (mark.status === "可用" ? "good" : "bad"));
    verdict.title = "点击切换可用 / 不可用";
    verdict.setAttribute("aria-label","镜头可用性：" + mark.status);
    const end = button(mark.end === null ? "设终点" : "改终点", () => {
      if (player.currentTime <= mark.start) { message("先把播放位置移到起点之后"); return; }
      mark.end = player.currentTime;
      changed();
      renderMarks(record);
    }, "quiet");
    end.title = "把当前播放位置设为这个镜头的终点";
    for (const b of [seek,end]) {
      b.dataset.playback = "";
      b.disabled = !playable();
    }
    const remove = button("", () => {
      if (mark.text.trim() && !confirm("删除这条镜头备注？")) return;
      record.marks = record.marks.filter(item => item.id !== mark.id);
      changed();
      renderMarks(record);
      renderLibrary();
    }, "quiet iconOnly");
    remove.title = "删除这条备注";
    remove.setAttribute("aria-label","删除这条备注");
    remove.append(icon("trash"));
    const gap = make("span","spacer");
    controls.append(seek,verdict,gap,end,remove);
    const note = make("textarea");
    note.rows = 2;
    note.placeholder = mark.status === "可用" ? "哪一段可用…" : "需要重做的原因…";
    note.setAttribute("aria-label",range + " 镜头备注");
    note.value = mark.text;
    note.oninput = () => { mark.text = note.value; changed(note); };
    article.append(controls,note);
    list.append(article);
    if (mark.id === focusId) { note.focus(); article.scrollIntoView({block:"nearest"}); }
  }
  trackPlayhead();
}

async function showVideo(id, focusMemo = false) {
  clearPlayer();
  const token = loadSequence;
  currentVideoId = id;
  if (activeProjectTab && activeProjectTab.video!==id) {
    activeProjectTab.video=id;
    rememberProjectTabs();
  }
  renderLibrary();
  const record = currentVideo();
  $("videoEditor").hidden = !record;
  $("videoEmpty").hidden = !!record;
  if (!record) return;
  bindVideoNotes(record);
  $("videoError").hidden = true;
  renderMarks(record);
  if (focusMemo) $("videoMemo").focus();
  try {
    const file = await readMedia(record.path);
    if (token !== loadSequence) return;
    const type = recordAudioType(record);
    loadedUrl = URL.createObjectURL(type && type !== file.type ? file.slice(0,file.size,type) : file);
    player.onloadedmetadata = () => setPlaybackTools(!player.error);
    player.onerror = () => showVideoError("浏览器无法播放这个文件，仍可以写整段备注。");
    player.src = loadedUrl;
  } catch {
    if (token === loadSequence) showVideoError(sourceByMedia.has(record.path)?"请关联包含此视频的素材目录。":"读取视频副本失败，请检查项目的 videos 文件夹。");
  }
}

function refreshVideoAfterUndo() {
  const record = currentVideo();
  if (!record) { showVideo(videoRecords()[0]?.id); return; }
  renderLibrary();
  renderMarks(record);
  bindVideoNotes(record);
}

function addMark(status) {
  const record = currentVideo();
  if (!record || !playable()) return;
  player.pause();
  const mark = {id:crypto.randomUUID(),start:player.currentTime,end:null,status,text:""};
  record.marks.push(mark);
  changed();
  renderLibrary();
  renderMarks(record,mark.id);
}

async function importVideos(files) {
  if (copyingVideos) { message("正在复制上一批视频"); return; }
  const videos = files.filter(f => /^(audio|video)\//.test(f.type) || audioTypeFromName(f.name) || /\.(mp4|mov|m4v|webm|mkv|avi|mpg|mpeg|ogv)$/i.test(f.name));
  if (!videos.length) { message("请选择本地音频或视频文件"); return; }
  copyingVideos = true;
  $("clearVideos").disabled = $("deleteMedia").disabled = true;
  imports++;
  const added = [];
  const progress = $("videoFilesState");
  try {
    const dir = await root.getDirectoryHandle("videos",{create:true});
    for (const file of videos) {
      progress.textContent = "正在复制 " + (added.length + 1) + "/" + videos.length + " · " + file.name;
      const id = crypto.randomUUID();
      const type = file.type.startsWith("audio/") ? file.type : audioTypeFromName(file.name);
      const audioExt = audioExtensions.find(ext => audioTypes[ext] === type);
      const name = id + (file.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] || (audioExt ? "."+audioExt : ""));
      try { await write(dir,name,file); }
      catch (error) { await dir.removeEntry(name).catch(()=>{}); throw error; }
      const record = {id,name:file.name,path:"videos/"+name,memo:"",marks:[]};
      if (type) record.mimeType = type;
      (book.videos ??= []).push(record);
      added.push(record);
      changed(added);
    }
    await save();
    message("已导入 " + added.length + " 个文件");
  } finally {
    imports--;
    copyingVideos = false;
    progress.textContent = "";
    if (!$("videoView").hidden) {
      if (added.length) await showVideo(added[0].id, true);
      else renderLibrary();
    }
  }
}

const projectViews = ["script","board","video","whiteboard"];
function videoDiskName(record) {
  return videoExportNames(record,{type:record.mimeType || ""},new Set()).video;
}

// 核对磁盘新文件后再同步标题和定位。撤销编辑时也不能恢复已删除的旧路径或旧别名。
function syncVideoSourceName(record,name) {
  const apply=entry=>{
    entry.sourceFileName=name;
    delete entry.displayName;
  };
  const align=snapshot=>{
    if(!snapshot)return snapshot;
    const project=JSON.parse(snapshot);
    const entry=project.videos?.find(v=>v.id===record.id && v.path===record.path);
    if(!entry)return snapshot;
    apply(entry);
    return JSON.stringify(project);
  };
  for(const steps of [undoSteps,redoSteps]) {
    for(let i=0;i<steps.length;i++)steps[i]=align(steps[i]);
  }
  apply(record);
  currentSnapshot=contentSnapshot();
  book.modifiedAt=Date.now();
  endEditGroup();
  scheduleSave();
  renderLibrary();
}

async function videoFingerprint(file) {
  // 与 Windows 组件约定按 8 MiB 分块，避免把长视频一次性载入内存。
  const chunk=8*1024*1024, hashes=[];
  for(let offset=0;offset<file.size;offset+=chunk)
    hashes.push(await digest(await file.slice(offset,offset+chunk).arrayBuffer()));
  return digest(new TextEncoder().encode(hashes.join("")));
}

async function requestVideoDisk(record,action,pick) {
  const folder=mediaRoot(record.path);
  const data={action,original:record.sourceFileName || record.name,asset:record.path.split("/")[1],
    key:await digest(new TextEncoder().encode(book.id)),pick:pick?"yes":"no"};
  if(action==="copyRename")data.newName=videoDiskName(record);
  if(folder instanceof NativeDirectory) {
    return (await folder.request("video",record.path,JSON.stringify(data))).json();
  }
  // 直接从浏览器打开项目时，借助同一套已连接的本机组件，不需要知道项目绝对路径。
  const file=await mediaFileIn(folder,record.path);
  data.size=String(file.size);
  data.hash=await videoFingerprint(file);
  let response;
  try {
    const ep=await localCopyEndpoint();
    response=await fetch("http://127.0.0.1:"+ep.port+"/video",{method:"POST",credentials:"omit",redirect:"error",
      referrerPolicy:"no-referrer",headers:{Authorization:"Bearer "+ep.token},body:JSON.stringify(data)});
  } catch {return {offline:true};}
  const result=await response.json().catch(()=>null);
  if(!response.ok || !result)throw Error(result?.error || "请重新启动新版「理顺分镜.exe」。");
  return result;
}

function videoDiskAction(record,action,pick=false) {
  // 只定位不改名时，不要求它还登记在「视频」页，格子里的视频也从这里定位。
  if(!record || copyingVideos || (action!=="show" && !videoRecords().includes(record)))return;
  const rename=action==="copyRename";
  if(rename && !videoNameFromMemo(record))return message("请先填写整段备注。");
  return projectAction(async()=>{
    if(rename)await save();
    message(rename ? "正在重命名并校验文件…" : "正在核对原文件…");
    const result=await requestVideoDisk(record,action,pick);
    if(result.offline) {
      message("本机组件未连接。启动后再试，或双击本机的「理顺分镜.exe」。",true);
      const start=make("a","","启动组件");
      start.href="lishun-copy-images://start";
      start.style.color="inherit";
      $("notice").append(" ",start);
      clearTimeout(message.t);
      return;
    }
    if(result.cancelled)return message("已取消，文件未改动。");
    if(result.missing) {
      const choose=button("选择原文件",()=>{
        $("dialog").close();
        return videoDiskAction(record,action,true);
      },"primary");
      const items=[make("p","hint","下载目录和上次使用的目录里没有找到内容一致的原文件。选一次后，软件会记住它的位置。"),choose];
      if(!(root instanceof DraftFolder) && !(root instanceof NativeDirectory)) {
        items.push(button("定位项目副本",()=>{$("dialog").close();return revealMediaFile(record,"video");}));
      }
      return modal("未找到原文件",...items);
    }
    if(!rename)return message((result.copy ? "已定位到项目副本：" : "已定位到原文件：")+result.name);
    if(!result.name)throw Error("未收到新文件名，请重新启动理顺分镜。");
    syncVideoSourceName(record,result.name);
    try { await save(); }
    catch {throw Error("原文件已改为「"+result.name+"」，项目未保存，请按 Ctrl+S 重试。");}
    message("已重命名为「"+result.name+"」");
  });
}

function revealVideoFile(record) {
  return videoDiskAction(record,"show");
}
$("revealVideo").onclick = () => run(() => revealVideoFile(currentVideo()));
function switchView(view, remember=true) {
  if (remember && activeProjectTab && activeProjectTab.view!==view) {
    activeProjectTab.view=view;
    rememberProjectTabs();
  }
  const leavingVideo = !$("videoView").hidden && view !== "video";
  for (const name of projectViews) {
    $(name + "View").hidden = name !== view;
    $(name==="video" || name==="whiteboard" ? name+"Tab" : name+"Space").setAttribute("aria-pressed",String(view===name));
  }
  showVersionNames();
  $("stats").hidden = view !== "board";
  select(null,null);
  if (leavingVideo) clearPlayer();
  if (view === "whiteboard") { paintWhiteboard(); $("wbCanvas").focus({preventScroll:true}); }
  if (view === "video") return showVideo(currentVideo()?.id || videoRecords()[0]?.id);
  if (view === "script") $("projectScript").focus();
}
$("videoTab").onclick=()=>{ if ($("videoView").hidden) run(()=>switchView("video")); };
for (const kind of ["script","board"]) $(kind+"Space").onclick=()=>{ if ($(kind+"View").hidden) run(()=>switchView(kind)); };
$("markGood").onclick = () => addMark("可用");
$("markBad").onclick = () => addMark("不可用");
bindProjectFilePicker($("videoDrop"),$("videoFiles"),importVideos);

// 看片时不用找按钮：G 记可用，B 记不可用，空格播放 / 暂停。
document.addEventListener("keydown", event => {
  if ($("videoView").hidden || $("dialog").open || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (event.target.closest?.("input,textarea,select,[contenteditable]")) return;
  const key = event.key.toLowerCase();
  if (key === "g" || key === "b") {
    event.preventDefault();
    addMark(key === "g" ? "可用" : "不可用");
  } else if (event.key === " " && playable() && !event.target.closest?.("button,video")) {
    event.preventDefault();
    if (player.paused) player.play(); else player.pause();
  }
});

const videoPanel = $("videoView");
videoPanel.ondragenter = videoPanel.ondragover = event => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = copyingVideos ? "none" : "copy";
  videoPanel.classList.add("receiving");
};
videoPanel.ondragleave = event => {
  if (!videoPanel.contains(event.relatedTarget)) videoPanel.classList.remove("receiving");
};
videoPanel.ondrop = event => {
  videoPanel.classList.remove("receiving");
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  const files = Array.from(event.dataTransfer.files);
  run(() => importVideos(files));
};
