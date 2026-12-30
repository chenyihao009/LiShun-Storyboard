"use strict";
const $ = id => document.getElementById(id);
const bookFile = "分镜项目.json";
// 首页和右上角的版本标记。每出一版把 version 加 0.1（V1.1 → V1.2）；先给人试用时，channel 写「测试版」。
const release = {version:"V1.6", channel:"正式版", date:"2026-12-31"};
const presets = {
  "标准分镜": [
    ["画面描述", 275],
    ["三维分镜", 320, true],
    ["渲染图", 320, true],
    ["备注", 220],
    ["音效", 200],
    ["预估时长", 160]
  ],
  "首尾帧": [["镜头描述", 260], ["首帧", 300, true], ["尾帧", 300, true], ["运动提示词", 270]],
  "极简图板": [["画面候选", 400, true], ["文字备注", 320]]
};
let book, root, assets, selected, uploadCell, queue = Promise.resolve(), dirty = false, revision = 0, timer;
const previews = new Map();

for (const el of document.querySelectorAll(".releaseTag")) {
  el.textContent = release.channel+" "+release.version;
  el.title = "理顺分镜 "+release.channel+" "+release.version+" · "+release.date;
  el.hidden = false;
  el.tabIndex = 0;
  el.setAttribute("role","button");
  el.setAttribute("aria-haspopup","menu");
  el.onclick = () => popover(el,[{info:release.channel+" "+release.version+" · "+release.date},{label:"更新软件…",fn:showUpdateSteps}]);
  el.onkeydown = event => { if (event.key==="Enter") el.click(); };
}
// 软件不联网。更新由新版的「理顺分镜.exe」完成，见 Updater.cs。
function showUpdateSteps() {
  const steps = make("ol","updateSteps");
  for (const text of ["下载新版压缩包，解压到要放软件的文件夹。","双击新版里的「理顺分镜.exe」。","选择以后使用的位置：新版的位置，或原来的位置。旧版自动备份。"]) steps.append(make("li","",text));
  modal("更新软件",make("p","hint","当前版本："+release.channel+" "+release.version),steps,make("p","hint","项目、最近列表和 .lishun 打开方式不受影响。"));
}
/* ---------- 小工具 ---------- */
const make = (tag, cls, txt) => {const e=document.createElement(tag); if(cls)e.className=cls; if(txt!=null)e.textContent=txt; return e;};
const SVG = "http://www.w3.org/2000/svg";
function icon(name) {
  const svg = document.createElementNS(SVG,"svg"), use = document.createElementNS(SVG,"use");
  svg.setAttribute("class","ic");
  use.setAttribute("href","#i-"+name);
  svg.append(use);
  return svg;
}
function button(txt, fn, cls=""){const b=make("button",cls,txt); b.onclick=e=>run(()=>fn(e)); return b;}
function run(fn){return Promise.resolve().then(fn).catch(e=>{if(e.name!=="AbortError") message(e.message || String(e), true);});}
function message(text, error=false) {
  const notice = $("notice");
  // 对话框打开时把提示放进对话框，否则会被遮在后面。
  ($("dialog").open ? $("dialog") : document.body).append(notice);
  notice.textContent = text;
  notice.classList.toggle("fail", error);
  notice.hidden = false;
  clearTimeout(message.t);
  message.t = setTimeout(() => notice.hidden = true, error ? 6000 : 3000);
}
function modal(title, ...items){$("dialogTitle").textContent=title;$("dialogBody").replaceChildren(...items);if(!$("dialog").open)$("dialog").showModal();}
$("close").onclick=()=>$("dialog").close();
function field(label, el){const l=make("label","field",label);l.append(el);return l;}

/* 小菜单：项目菜单和列菜单共用 */
let popAnchor = null;
function closePop() { $("pop").hidden = true; popAnchor = null; }
let popFollowsSelection = false;
function popover(anchor, items, point) {
  if (!point && popAnchor === anchor) { closePop(); return; }
  const pop = $("pop");
  ($("dialog").open ? $("dialog") : document.body).append(pop);
  pop.replaceChildren();
  for (const item of items) {
    if (item.info) { pop.append(make("div","popInfo",item.info)); continue; }
    if (item.line) { pop.append(make("hr","popLine")); continue; }
    const b = make("button","popItem"+(item.danger?" danger":"")+(item.main?" main":""),item.label);
    if (item.key) b.append(make("kbd","",item.key));
    b.setAttribute("role","menuitem");
    b.disabled = !!item.disabled;
    b.onclick = () => { closePop(); run(item.fn); };
    pop.append(b);
  }
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.max(8,Math.min((point?.x ?? r.left)/workspaceZoom,innerWidth/workspaceZoom-pop.offsetWidth-8)) + "px";
  pop.style.top = Math.max(8,Math.min((point?.y ?? r.bottom+4)/workspaceZoom,innerHeight/workspaceZoom-pop.offsetHeight-8)) + "px";
  popAnchor = anchor;
  popFollowsSelection = false;
}
$("dialog").addEventListener("close",closePop);
document.addEventListener("pointerdown", event => {
  if (!popAnchor || event.target.closest("#pop") || (!popFollowsSelection && popAnchor.contains(event.target))) return;
  closePop();
}, true);

/* ---------- 保存 ---------- */
function state(text, error=false) {
  const el = $("saveState");
  if (root instanceof DraftFolder && !error) text="未保存 · Ctrl+S";
  el.textContent = text;
  el.classList.toggle("error", error);
  el.dataset.busy = text === "保存中…" ? "1" : "";
}
async function write(dir,name,data){if(dir instanceof DraftFolder || dir instanceof NativeDirectory)return dir.put(name,data);const h=await dir.getFileHandle(name,{create:true});const w=await h.createWritable();try{await w.write(data);await w.close();}catch(e){await w.abort().catch(()=>{});throw e;}}
const undoSteps = [], redoSteps = [];
const projectTextSelector = "#grid .cellText,#projectScript,#videoView textarea";
let currentSnapshot, lastEditGroup;
let nativeHistoryField = null, nativeRedoCount = 0;
function contentSnapshot() {
  const {modifiedAt, ...content} = book;
  return JSON.stringify(content);
}
function pushHistory(steps, snapshot) {
  steps.push(snapshot);
  if (steps.length > 50) steps.shift();
}
function refreshHistoryButtons() {
  $("undo").disabled = !undoSteps.length;
  $("redo").disabled = !redoSteps.length;
}
function endEditGroup() {
  lastEditGroup = null;
  nativeRedoCount = 0;
}
function recordEdit(group, modifiedAt = Date.now()) {
  // 原生撤销/重做会同步触发 input，等输入框更新完项目再统一移动记录。
  if (nativeHistoryField && group === nativeHistoryField) return;
  const next = contentSnapshot();
  if (next === currentSnapshot) return;
  // 撤销后继续输入，从目前保留的内容开始一组新编辑。
  if (redoSteps.length) {
    endEditGroup();
    redoSteps.length = 0;
  }
  if (root instanceof DraftFolder) root.edited=true;
  book.modifiedAt = modifiedAt;
  if (!group || group !== lastEditGroup) pushHistory(undoSteps, currentSnapshot);
  const returnedToStart = group && group === lastEditGroup && undoSteps.at(-1) === next;
  if (returnedToStart) undoSteps.pop();
  currentSnapshot = next;
  lastEditGroup = returnedToStart ? null : group;
  refreshHistoryButtons();
}
document.addEventListener("focusout", endEditGroup);
function travelTextHistory(redo) {
  const field = document.activeElement;
  const command = redo ? "redo" : "undo";
  if (!field?.matches(projectTextSelector) || field.closest("[hidden]") ||
      (redo ? !nativeRedoCount : lastEditGroup !== field) || !document.queryCommandEnabled(command)) return false;
  nativeHistoryField = field;
  try { document.execCommand(command); }
  finally { nativeHistoryField = null; }
  const next = contentSnapshot();
  // 同一输入框内保留浏览器的光标和细分步骤。重做结果若不一致，改用项目快照。
  if (next === currentSnapshot || (redo && next !== redoSteps.at(-1))) return false;
  if (redo) {
    redoSteps.pop();
    if (lastEditGroup !== field) pushHistory(undoSteps, currentSnapshot);
    lastEditGroup = field;
    nativeRedoCount--;
  } else {
    pushHistory(redoSteps, currentSnapshot);
    if (next === undoSteps.at(-1)) {
      undoSteps.pop();
      lastEditGroup = null;
    }
    nativeRedoCount++;
  }
  if (document.activeElement !== field) endEditGroup();
  currentSnapshot = next;
  book.modifiedAt = Date.now();
  refreshHistoryButtons();
  return true;
}
function travelHistory(redo) {
  const from = redo ? redoSteps : undoSteps;
  if (!from.length || imports || projectBusy || $("imageViewer").open) return;
  const comparing = $("dialog").open && $("dialogBody").querySelector(".compare");
  if ($("dialog").open && !comparing) return;
  if (travelTextHistory(redo)) return;
  const place = selectedPlace();
  const shotId = book.rows[place?.index]?.id;
  const colId = boardColumns(book)[place?.column]?.id;
  pushHistory(redo ? undoSteps : redoSteps, currentSnapshot);
  currentSnapshot = from.pop();
  endEditGroup();
  book = JSON.parse(currentSnapshot);
  book.modifiedAt = Date.now();
  clearBoardSelection();
  loadScriptEditor();
  showProjectName();
  const shot = book.rows.find(row => row.id === shotId);
  selected = shot && boardCells(shot)[boardColumns(book).findIndex(col => col.id === colId)];
  uploadCell = null;
  refreshHistoryButtons();
  scheduleSave();
  draw();
  if (comparing) {
    if (selected?.images.length) compare(selected);
    else $("dialog").close();
  }
  if (!$("videoView").hidden) refreshVideoAfterUndo();
  if (!$("whiteboardView").hidden) paintWhiteboard();
  message(redo ? "已重做上一步" : "已撤销上一步");
}
for (const action of ["undo","redo"]) {
  $(action).onmousedown = event => {
    if (document.activeElement?.matches(projectTextSelector)) event.preventDefault();
  };
  $(action).onclick = () => travelHistory(action === "redo");
}
document.addEventListener("keydown", event => {
  if (!book || event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey) ||
      event.altKey || event.isComposing || event.keyCode === 229) return;
  const target = event.target;
  // 对话框、列名和未提交的镜号仍由输入框处理。
  const field = target.closest?.("input,textarea,[contenteditable=true]");
  if (field && !field.matches(projectTextSelector)) {
    const shot = field.matches("#grid .rowtag input") && book.rows[field.closest("tr").sectionRowIndex];
    if (!shot || field.value !== shot.name || (event.shiftKey && document.queryCommandEnabled("redo"))) return;
  }
  event.preventDefault();
  if (!event.repeat) travelHistory(event.shiftKey);
});
function changed(group) {
  ensureBoardLayout(book);
  paintStarterHints();
  recordEdit(group);
  scheduleSave();
}
function scheduleSave(){dirty=true;revision++;state("保存中…");clearTimeout(timer);timer=setTimeout(()=>save().catch(()=>{}),260);}
function save() {
  clearTimeout(timer);
  queue = queue.catch(()=>{}).then(async () => {
    if (!dirty) return;
    if (root instanceof DraftFolder) { dirty=false; state("未保存"); return; }
    const rev = revision;
    try {
      if (await takeOutside()==="wait") { clearTimeout(timer); timer=setTimeout(()=>save().catch(()=>{}),600); return; }
      const text = JSON.stringify(book,null,2);
      await write(root,bookFile,text); diskText.set(root,text); await syncProjectEntry(root,book);
      if (book.portableVersion === 1) await write(root,previewName,projectPreview(book));
      if (rev === revision) { dirty = false; state("已保存"); }
      queueGuide();
    } catch (error) {
      state("保存失败 · 点击重试",true);
      throw error;
    }
  });
  return queue;
}
$("saveState").onclick=manualSave;
window.addEventListener("beforeunload",e=>{if(dirty||imports||openProjects.some(t=>t.folder instanceof DraftFolder && t.folder.edited)){e.preventDefault();e.returnValue="";}});
document.addEventListener("visibilitychange",()=>{if(document.hidden&&dirty)save().catch(()=>{});});

/* ---------- 项目 ---------- */
const newCell=()=>({text:"",images:[],pick:0,locked:false});
function boardColumns(project) { return [project.shotColumn, ...project.cols]; }
function boardCells(shot) { return [shot.shotCell, ...shot.cells]; }

function ensureBoardLayout(project) {
  let updated = ensureAiIds(project);
  if (!project.shotColumn) {
    let id = "SHOT";
    while (project.cols.some(c => c.id === id)) id += "_";
    project.shotColumn = {id, name:"镜号", width:180};
    updated = true;
  }
  for (const shot of project.rows) {
    if (!shot.shotCell) { shot.shotCell = newCell(); updated = true; }
  }
  return updated;
}

function row(project = book){return {name:"镜"+String(project.rows.length+1).padStart(2,"0"),height:225,cells:project.cols.map(newCell)};}
async function picker(){if(!window.showDirectoryPicker)throw Error("请用桌面版 Edge 或 Chrome 打开本工作台，以允许读写项目文件夹。");return showDirectoryPicker({mode:"readwrite",id:"storyboard"});}
async function acquireProjectLock(id) {
  if (!navigator.locks) return;
  return new Promise((resolve,reject) => {
    navigator.locks.request("lishun-"+id,{ifAvailable:true},lock => {
      if (!lock) { reject(Error("这个项目已在另一个窗口打开。")); return; }
      return new Promise(release => resolve(release));
    }).catch(reject);
  });
}

let projectBusy = false;
async function projectAction(action) {
  if (projectBusy) return;
  if (imports) throw Error("请等素材复制完成后再操作项目。");
  projectBusy = true;
  const panels = [$("projectTabBar"), $("top"), $("welcome"), document.querySelector("main"), $("dialogBody")];
  panels.forEach(panel => panel.inert = true);
  const cancel = event => event.preventDefault();
  $("dialog").addEventListener("cancel",cancel);
  $("close").disabled = true;
  try {
    await action();
  } finally {
    panels.forEach(panel => panel.inert = false);
    $("dialog").removeEventListener("cancel",cancel);
    $("close").disabled = false;
    projectBusy = false;
  }
}
function bindProjectFilePicker(button,input,onFiles) {
  let owner=null;
  button.onclick=()=>{ owner=activeProjectTab; input.click(); };
  input.onchange=()=>{
    const files=Array.from(input.files);
    input.value="";
    const origin=owner;
    owner=null;
    if(!files.length)return;
    if(!origin || origin!==activeProjectTab || projectBusy) {
      message("项目已切换，请在目标项目中重新选择素材。");
      return;
    }
    run(()=>onFiles(files));
  };
}

async function activateProject(folder, project, assetFolder, parent=null, tab=null) {
  tab ||= await findProjectTab(folder);
  if (tab && tab === activeProjectTab) return;
  const fresh = !tab?.project;
  const unlock = fresh ? await acquireProjectLock(project.workingCopyId || project.id) : tab.unlock;
  try { await parkProjectTab(); } catch (error) { if (fresh) unlock?.(); throw error; }
  if (!tab) { tab={folder}; openProjects.push(tab); }
  tab.folder = folder;
  tab.unlock = unlock;
  activeProjectTab = tab;
  root = folder;
  clearBoardSelection();
  book = project;
  assets = assetFolder;
  await restoreMediaSources(project);
  loadScriptEditor();
  loadProjectLocation(parent);
  state("已读取");
  const legacyName = !book.name.trim() || (book.name === "我的分镜" && !book.projectNameConfirmed);
  const folderTitle = [book.originalFolderName,folder.name].find(name=>name?.trim() && name!=="我的分镜");
  const useFolderName = !(folder instanceof DraftFolder) && legacyName && !!folderTitle;
  if (useFolderName) book.name = book.originalFolderName = folderTitle;
  const upgraded = ensureBoardLayout(book);
  undoSteps.length = 0;
  redoSteps.length = 0;
  currentSnapshot = contentSnapshot();
  undoSteps.push(...(tab.undo || []));
  redoSteps.push(...(tab.redo || []));
  endEditGroup();
  selected = null;
  $("undo").hidden = $("redo").hidden = false;
  refreshHistoryButtons();
  if (upgraded || useFolderName) scheduleSave();
  ready();
  if (!(folder instanceof DraftFolder)) {
    try { await syncProjectEntry(folder,project); } catch(error) { message("项目入口创建失败："+error.message,true); }
  }
  currentVideoId = tab.video || null;
  $("videoSearch").value = tab.videoSearch || "";
  await switchView(tab.view || "board");
  if (tab.selected) {
    const ri=book.rows.findIndex(row=>boardCells(row).includes(tab.selected));
    if (ri>=0) select(tab.selected,$("grid").tBodies[0].rows[ri].cells[boardCells(book.rows[ri]).indexOf(tab.selected)]);
  }
  $("boardScroll").scrollTo(tab.left || 0,tab.top || 0);
  $("scriptView").scrollTop = tab.scriptTop || 0;
  try { await storeRecentProject(folder); }
  catch { message("项目已打开。浏览器未能记住文件夹，下次可手动打开。"); }
}
function showProjectName() {
  for (const [tab,label,title] of [["videoTab","videoProjectName","素材"],["whiteboardTab","wbProjectName","白板"]]) {
    const name=book.name+" · "+title;
    $(label).textContent=name;
    $(label).title=name;
    $(tab).title=name;
  }
  if (activeProjectTab) { activeProjectTab.name = book.name; paintProjectTabs(); }
  $("projectTitle").textContent = book.name;
  $("projectMenu").title = "项目：" + book.name + "（点击管理）";
  document.title = book.name + " · 理顺分镜";
  showAddress();
}

function validateProjectName(title) {
  if (!title || /[<>:"/\\|?*\x00-\x1f]/.test(title) || /[. ]$/.test(title)) throw Error("请输入可用作文件夹名称的项目名。");
}

function renameProject() {
  const input = make("input");
  input.value = book.name;
  const original = book.originalFolderName || book.name || root.name;
  const form = make("form");
  const actions = make("div","actions");
  const submit = make("button","primary","保存名称");
  submit.type = "submit";
  actions.append(submit);
  if (original !== input.value) {
    const restore = button("使用原文件夹名",() => { input.value = original; input.focus(); },"quiet");
    restore.type = "button";
    actions.prepend(restore);
  }
  form.append(field("项目名称",input),make("p","hint","原文件夹名：" + original),actions);
  form.onsubmit = event => {
    event.preventDefault();
    run(() => projectAction(async () => {
      const title = input.value.trim();
      validateProjectName(title);
      if (title !== book.name || (title==="我的分镜" && !book.projectNameConfirmed)) {
        book.originalFolderName = original;
        book.name = title;
        if (title==="我的分镜") book.projectNameConfirmed=true;
        changed();
        showProjectName();
      }
      await save();
      await storeRecentProject(root).catch(() => {});
      $("dialog").close();
    }));
  };
  modal("重命名项目",form);
  input.focus();
  input.select();
}


function ready() {
  if ($("dialog").open) $("dialog").close();
  $("welcome").hidden = true;
  document.querySelector("main").hidden = false;
  $("projectBar").hidden = $("export").hidden = false;
  $("top").classList.add("open");
  showProjectName();
  draw();
  if (!(root instanceof DraftFolder)) startInbox();
}
function newProject(saveFirst=false) {
  if (imports) throw Error("请等素材复制完成后新建项目。");
  const name = make("input"), preset = make("select");
  name.placeholder = "输入项目名称";
  Object.keys(presets).forEach(p => preset.add(new Option(p,p)));
  const go = button(saveFirst ? "选择存放位置并保存" : "选择存放位置并创建",() => projectAction(async () => {
    const title = name.value.trim().replace(/\.lishun$/i,"");
    validateProjectName(title);
    const parent = await picker();
    if (book) await save();
    const {dest,saved,assetFolder}=await firstSave(parent,title,blankProject(title,preset.value));
    await activateProject(dest,saved,assetFolder,parent);
  }),"primary");
  go.dataset.firstSave="true";
  const actions=make("div","actions");
  if (!saveFirst) actions.append(button("先编辑，稍后保存",()=>projectAction(async()=>{
    const entered=name.value.trim().replace(/\.lishun$/i,"");
    const title=entered || "我的分镜";
    validateProjectName(title);
    const draft=new DraftFolder(title), project=blankProject(title,preset.value);
    if(!entered) delete project.projectNameConfirmed;
    await activateProject(draft,project,await draft.getDirectoryHandle("assets",{create:true}));
  })));
  actions.append(go);
  modal(saveFirst ? "另存为 .lishun" : "新建分镜项目",field(saveFirst ? "项目文件名" : "项目名称",name),field("分镜预设",preset),
    make("p","hint","保存时会创建同名文件夹和「项目名.lishun」入口。"),actions);
}
function validCell(c) {
  return c && typeof c.text === "string" && Array.isArray(c.images) &&
    Number.isInteger(c.pick) && c.pick >= 0 && c.pick < Math.max(1,c.images.length) &&
    c.images.every(i => typeof i?.name === "string" && /^assets\/[^/\\]+$/.test(i.path) && validClip(i.video));
}
function valid(b) {
  const validColumn = c => c && typeof c.name === "string" && Number.isFinite(c.width);
  return b?.format === "lishun-1" && validVersions(b) && typeof b.id === "string" && typeof b.name === "string" &&
    Array.isArray(b.cols) && b.cols.length && b.cols.every(validColumn) &&
    (b.shotColumn === undefined || (validColumn(b.shotColumn) && typeof b.shotColumn.id === "string")) &&
    Array.isArray(b.rows) && b.rows.every(r => typeof r.name === "string" && Number.isFinite(r.height) &&
      (r.shotCell === undefined || validCell(r.shotCell)) &&
      r.cells?.length === b.cols.length && r.cells.every(validCell));
}
async function loadProjectFolder(folder) {
  const tab = await findProjectTab(folder);
  if (tab && tab === activeProjectTab) return;
  if (tab?.project) return openProjectTab(tab);
  let project;
  try {
    const handle = await folder.getFileHandle(bookFile);
    const file = await handle.getFile();
    const text = await file.text();
    project = JSON.parse(text);
    diskText.set(folder,text);
    if (!Number.isFinite(project.modifiedAt) || !Number.isFinite(new Date(project.modifiedAt).getTime())) {
      project.modifiedAt = file.lastModified;
    }
  } catch { throw Error("请选择包含“分镜项目.json”的项目文件夹。"); }
  if (!valid(project) || !validVideoLibrary(project.videos) || !validMediaSources(project.mediaSources) || !validWhiteboard(project.whiteboard)) throw Error("项目文件格式不完整。");
  const assetFolder = await folder.getDirectoryHandle("assets");
  await activateProject(folder,project,assetFolder,null,tab);
}
const openProject = () => projectAction(async () => loadProjectFolder(await picker()));
$("create").onclick = () => run(newProject);
function showOpenOptions() {
  popover($("open"), [
    {label:"打开项目文件夹",fn:openProject},
    {label:"打开 .lishun 项目文件",fn:() => projectAction(openEntryFile)}
  ]);
}
$("open").onclick = showOpenOptions;
$("projectMenu").onclick = () => popover($("projectMenu"), [
  {info:projectLocation.label},
  {label:"复制文件夹路径", disabled:!projectLocation.path, fn:async()=>{await navigator.clipboard.writeText(projectLocation.path);message("已复制项目文件夹路径");}},
  {label:projectLocation.path ? "更新文件夹路径…" : "读取完整路径…", fn:locateProjectFolder, disabled:root instanceof DraftFolder},
  {label:"重命名项目…", fn:renameProject},
  {label:"打包当前项目…", fn:packProject},
  {label:"新建项目", fn:newProject},
  {label:"打开 .lishun 项目文件…",fn:()=>projectAction(openEntryFile)},
  {label:"打开其他项目文件夹", fn:openProject}
]);

/* ---------- 图片 ---------- */
async function fileFor(i){return readMedia(i.path);}
async function url(i) {
  const {path}=i;
  if(!previews.has(path)) {
    const loading=fileFor(i).then(f=>URL.createObjectURL(f)).catch(e=>{
      if(previews.get(path)===loading)previews.delete(path);
      throw e;
    });
    previews.set(path,loading);
  }
  return previews.get(path);
}
function showImg(image) {
  const img = make("img");
  img.alt = image.name;
  img.draggable = false;
  img.onload = () => {
    const ratio=img.naturalWidth / img.naturalHeight;
    img.style.setProperty("--picture-ratio",ratio);
    img.closest(".pic,.candidateTile")?.style.setProperty("--picture-ratio",ratio);
  };
  url(image).then(src => img.src = src).catch(() => img.alt = "缺少项目副本 · "+image.name);
  img.oncontextmenu = event => {
    event.preventDefault();
    popover(img,pictureMenuItems(image),{x:event.clientX,y:event.clientY});
  };
  return img;
}
let imports=0;
// 文件、整格里的采用图和复制的候选图共用同一条规则。只有明确选中的单图才能被替换。
function insertCellPictures(cell, images, replace) {
  if (cell.locked) throw Error("这一格已定稿，先解锁再修改图片。");
  if (replace) {
    if (!cell.images.includes(replace)) throw Error("目标图片已更改，请重新选中后粘贴。");
    // 保留对象身份，连续粘贴时选中框、评分和标签仍然跟着这张图。
    replace.name=images[0].name;
    replace.path=images[0].path;
    if (images[0].video) replace.video=images[0].video; else delete replace.video;
  }
  const start=replace ? 1 : 0;
  for (let i=start;i<images.length;i++) cell.images.push(images[i]);
  const clips=images.some(image=>image.video);
  const added=images.length>start ? "已加入 "+(images.length-start)+(clips ? " 个素材" : " 张候选图") : "";
  return replace ? "已替换"+(images[0].video ? "视频" : "图片")+(added ? "，"+added : "") : added;
}

async function addImages(c, list, info=null, replace=null) {
  if (c.locked) throw Error("这一格已定稿，先解锁再修改图片。");
  const files=[...list].filter(f=>f.type.startsWith("image/") || isClipFile(f));
  if (!files.length) throw Error("请选择图片或视频文件。");
  imports++;
  const newFiles = [], clipFiles = [], records = [];
  try {
    const incoming = [];
    for (const [index,file] of files.entries()) {
      if (isClipFile(file)) {
        message("正在复制视频 "+(index+1)+"/"+files.length+" · "+file.name);
        const {image,added}=await storeClip(file,clipFiles);
        incoming.push(image);
        if (added) records.push(added);
        continue;
      }
      incoming.push(clipFromInfo(info,await storePicture(file,index === 0 ? info : null,newFiles)));
    }
    const result=insertCellPictures(c,incoming,replace);
    newFiles.length = clipFiles.length = 0;
    if (records.length) (book.videos ??= []).push(...records);
    changed();
    refreshCellPictures(c);
    if ($("dialog").open && selected === c && $("dialogBody").querySelector(".compare")) compare(c);
    await save();
    message(result);
  } catch (error) {
    // Only discard files staged for a paste/import that never reached the cell.
    for (const name of newFiles) await assets.removeEntry(name).catch(()=>{});
    for (const [dir,name] of clipFiles) await dir.removeEntry(name).catch(()=>{});
    throw error;
  } finally {imports--;}
}
function upload(c){uploadCell=c;$("files").value="";$("files").click();}
$("files").onchange=()=>run(()=>addImages(uploadCell,$("files").files));
function download(blob,name){const u=URL.createObjectURL(blob);const a=make("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);}

// 只改数据，返回删掉的张数。采用的那张被删时，由相邻的一张接替。
function removeCellImages(cell, removed) {
  const picked=cell.images[cell.pick];
  const keep=cell.images.filter(image=>!removed.has(image));
  const count=cell.images.length-keep.length;
  if(!count)return 0;
  const before=cell.images.slice(0,cell.pick).filter(image=>!removed.has(image)).length;
  cell.images=keep;
  cell.pick=keep.includes(picked)?keep.indexOf(picked):Math.max(0,Math.min(before,keep.length-1));
  return count;
}
function deleteCellImages(cell, images) {
  if (!cell || cell.locked || !images.length) return false;
  if (imports) { message("请等素材复制完成后再删除。"); return false; }
  if(!removeCellImages(cell,new Set(images)))return false;
  if(images.includes(activeClip?.image))stopClip();
  clearCandidateSelection();
  changed();
  draw();
  return true;
}

function maximizeImage(image, version) {
  if (image.video) return enlargeClip(image);
  const viewer = $("imageViewer"), picture = $("viewerImage"), pane = $("viewerPane");
  const zoom = $("viewerZoom");
  $("viewerTitle").textContent = "V" + version + " · " + image.name;
  let scale = 1;
  const fit = () => {
    if (!picture.naturalWidth) return;
    const ratio = Math.min(pane.clientWidth / picture.naturalWidth, pane.clientHeight / picture.naturalHeight);
    picture.style.width = picture.naturalWidth * ratio * scale + "px";
  };
  const resize = new ResizeObserver(fit);
  picture.onload = fit;
  picture.alt = image.name;
  picture.removeAttribute("src");
  zoom.textContent = "放大 2 倍";
  zoom.onclick = () => {
    scale = scale === 1 ? 2 : 1;
    zoom.textContent = scale === 1 ? "放大 2 倍" : "适合窗口";
    fit();
  };
  $("viewerClose").onclick = () => viewer.close();
  viewer.showModal();
  pane.scrollTo(0,0);
  resize.observe(pane);
  viewer.addEventListener("close", () => { resize.disconnect(); picture.removeAttribute("src"); }, {once:true});
  url(image).then(src => { if (viewer.open && picture.alt === image.name) picture.src = src; })
    .catch(() => { picture.alt = "缺少项目副本 · " + image.name; });
}

function compare(cell) {
  const previousFocus = document.activeElement?.closest(".compare img")?.dataset.imageIndex;
  const strip = make("div","compare");
  if (activeClip && !$("dialog").contains(activeClip.layer)) stopClip();
  cell.images.forEach((image,n) => {
    const fig = make("figure", cell.pick === n ? "picked" : "");
    const preview = showImg(image);
    preview.tabIndex = 0;
    preview.dataset.imageIndex = n;
    preview.title = "Ctrl+C 复制，Ctrl+V 替换，双击最大化";
    preview.onpaste = event => pastePictures(event,cell,image);
    const enlarge = () => run(() => maximizeImage(image,n+1));
    preview.ondblclick = enlarge;
    preview.oncopy = event => {
      event.preventDefault();
      run(() => copyPicture(image));
    };
    let shown = preview;
    if (image.video) { shown = make("div","clipStage"); shown.append(preview,clipLayer(image)); }
    fig.append(shown, make("figcaption","","V"+(n+1)+" · "+originalName(image)), imageMarks(image));
    const use = button(cell.pick === n ? "当前选用" : "选用这版", () => {
      cell.pick = n; changed(); draw(); compare(cell);
    }, cell.pick === n ? "" : "primary");
    use.disabled = cell.locked || cell.pick === n;
    const remove = button(image.video ? "删除视频" : "删除图片", () => {
      if (!deleteCellImages(cell,[image])) return;
      if (cell.images.length) compare(cell); else $("dialog").close();
    }, "quiet danger");
    remove.disabled = cell.locked;
    const tools = make("div","actions");
    tools.append(button("最大化",enlarge),use);
    if (!cell.locked) tools.append(button("评分与标签",()=>editImageMarks(cell,image,true)));
    tools.append(remove);
    fig.append(tools);
    strip.append(fig);
  });
  const items = [strip];
  if (cell.locked) items.unshift(make("p","hint","这一格已定稿，解锁后才能更换或移除。"));
  modal("比较候选图",...items);
  if (previousFocus !== undefined) strip.querySelector('img[data-image-index="'+previousFocus+'"]')?.focus({preventScroll:true});
}

/* ---------- 选中格与浮动工具条 ---------- */
let candidateSelection=null;
let refreshHelp=()=>{}; // quick-guide.js 接管：右侧说明跟着选中的东西变
function cellAt(td) {
  return boardCells(book.rows[td.parentElement.sectionRowIndex])[td.cellIndex];
}
function boardPictures() {
  // 按分镜行、列、候选版本排列，重复使用同一个文件的两张图也各自独立。
  return Array.from($("grid").querySelectorAll("tbody .pic,tbody .candidateTile"),frame=>{
    const td=frame.closest("td"), cell=cellAt(td);
    return {td,cell,frame,image:cell.images[Number(frame.dataset.imageIndex)]};
  });
}
function markPicture(frame,picked) {
  frame.classList.toggle("pickedCandidate",picked);
  if(frame.matches("button"))frame.setAttribute("aria-pressed",String(picked));
}
function clearCandidateSelection() {
  if(!candidateSelection)return;
  candidateSelection=null;
  for(const frame of $("grid").querySelectorAll(".pickedCandidate"))markPicture(frame,false);
}
function selectedPictures(cell,fallback=cell?.images[cell.pick]) {
  if(!cell)return [];
  if(candidateSelection?.cell===cell) {
    if(candidateSelection.cross)return [...candidateSelection.images];
    const group=cell.images.filter(i=>candidateSelection.images.has(i));
    if(group.length)return group;
  }
  return fallback?[fallback]:[];
}
function pickCandidate(frame,cell,image) {
  clearCandidateSelection();
  candidateSelection={cell,images:new Set([image]),anchor:image};
  markPicture(frame,true);
  if(!cell.locked && cell.images[cell.pick]!==image) {
    cell.pick=cell.images.indexOf(image);changed();
  }
}

// 多选只记录图片本身，不改变各格的采用版本。
function selectPictures(entries,active=entries.at(-1),anchor=active?.image) {
  clearCandidateSelection();
  clearPickedCells();
  getSelection().removeAllRanges();
  if(!active) {
    const td=selectedPlace()?.td;
    if(td)focusWholeCell(td);
    return;
  }
  const {cell,td,frame}=active;
  select(cell,td);
  candidateSelection={cell,anchor,images:new Set(entries.map(e=>e.image)),cross:entries.some(e=>e.cell!==cell)};
  for(const entry of entries)markPicture(entry.frame,true);
  frame.focus({preventScroll:true});
  refreshCellTools(td);
}
function togglePicture(frame,event) {
  const entries=boardPictures(), hit=entries.find(e=>e.frame===frame);
  if(!hit)return;
  const current=candidateSelection, add=event.ctrlKey || event.metaKey;
  const chosen=new Set(add ? current?.images : []);
  const anchor=entries.find(e=>e.image===(current?.anchor || hit.cell.images[hit.cell.pick])) || hit;
  if(event.shiftKey) {
    if(anchor.cell===hit.cell) {
      const a=entries.indexOf(anchor), b=entries.indexOf(hit);
      for(const e of entries.slice(Math.min(a,b),Math.max(a,b)+1))chosen.add(e.image);
    } else {
      const r=td=>td.parentElement.sectionRowIndex, c=td=>td.cellIndex;
      const between=(v,a,b)=>v>=Math.min(a,b) && v<=Math.max(a,b);
      for(const entry of entries) {
        if(!between(r(entry.td),r(anchor.td),r(hit.td)) || !between(c(entry.td),c(anchor.td),c(hit.td)))continue;
        const image=entry.cell===anchor.cell ? anchor.image : entry.cell===hit.cell ? hit.image : entry.cell.images[entry.cell.pick];
        if(entry.image===image)chosen.add(image);
      }
    }
  } else if(chosen.has(hit.image))chosen.delete(hit.image);
  else chosen.add(hit.image);
  const result=entries.filter(e=>chosen.has(e.image));
  const active=chosen.has(hit.image) ? hit : result.at(-1);
  selectPictures(result,active,event.shiftKey ? anchor.image : active?.image);
}

// Extra selections are transient and belong to the currently rendered grid.
const pickedCells = new Map();
let rangeAnchor=null;
function clearPickedCells() {
  for (const td of pickedCells.values()) td.classList.remove("pickedCell");
  pickedCells.clear();
  rangeAnchor=null;
}
function togglePickedCell(cell,td,range=false,add=false) {
  const prior=selectedPlace()?.td;
  const previous=prior && (pickedCells.size || prior.dataset.mode==="cell") ? prior : null;
  const anchor=previous && rangeAnchor?.isConnected ? rangeAnchor : previous || td;
  let last;
  if(range){
    if(!add)clearPickedCells();
    const a=anchor.parentElement.sectionRowIndex,b=td.parentElement.sectionRowIndex;
    const left=Math.min(anchor.cellIndex,td.cellIndex),right=Math.max(anchor.cellIndex,td.cellIndex);
    for(let r=Math.min(a,b);r<=Math.max(a,b);r++){
      const row=td.parentElement.parentElement.rows[r],cells=boardCells(book.rows[r]);
      if(row.classList.contains("foldedRow"))continue;
      for(let c=left;c<=right;c++){
        if(!row.cells[c].classList.contains("foldedColumn"))pickedCells.set(cells[c],row.cells[c]);
      }
    }
    last=[cell,td];
  }else{
    if (!pickedCells.size && previous) pickedCells.set(selected,previous);
    if (pickedCells.has(cell)) {
    pickedCells.delete(cell);
    td.classList.remove("pickedCell");
    } else pickedCells.set(cell,td);
    last=[...pickedCells.entries()].at(-1);
  }
  finishCellSelection(last,range?anchor:last?.[1]);
}
function finishCellSelection(last,anchor) {
  if (pickedCells.size<2) clearPickedCells();
  for (const item of pickedCells.values()) item.classList.add("pickedCell");
  rangeAnchor=anchor || null;
  clearCandidateSelection();
  getSelection().removeAllRanges();
  select(last?.[0] || null,last?.[1] || null,true);
  if (last) last[1].focus({preventScroll:true});
  else if (document.activeElement.closest("#grid td")) document.activeElement.blur();
  refreshCellTools();
}
function select(cell, td, keepGroup=false) {
  const leavingGroup = !keepGroup && pickedCells.size>0;
  if (leavingGroup) clearPickedCells();
  if (!keepGroup) rangeAnchor=td;
  if (cell === selected && td?.classList.contains("selected")) {
    if (leavingGroup) refreshCellTools(td);
    return;
  }
  clearCandidateSelection();
  $("grid").querySelector(".selected")?.classList.remove("selected");
  selected = cell;
  td?.classList.add("selected");
  refreshCellTools(td);
}

function selectedPlace() {
  const td = $("grid").querySelector("td.selected");
  return td && {td, index:td.parentElement.sectionRowIndex, column:td.cellIndex};
}

function focusWholeCell(td) {
  clearCandidateSelection();
  td.focus({preventScroll:true});
  refreshCellTools();
  getSelection().removeAllRanges();
}

// 现在选中的是整格、文字还是图片：Ctrl+C 复制的就是它（判断顺序和复制事件一致）。
// 结果写在格子的 data-mode 上（样式据此画框），同时写在工具条最前面。
function selectionMode(td) {
  if (pickedCells.size>1) return {kind:"cells"};
  if (candidateSelection?.images.size>1) return {kind:"pictures"};
  const active = document.activeElement, sel = getSelection();
  const text = td.querySelector(".cellText");
  if (sel.rangeCount && !sel.isCollapsed && text?.contains(sel.getRangeAt(0).commonAncestorContainer)) return {kind:"text",label:"已选文字"};
  if (td.contains(active) && active.matches(".cellText,input")) {
    const editable = active.isContentEditable || active.matches("input:not([readonly])");
    return {kind:"typing",label:editable ? "输入文字" : "文字 · 只读"};
  }
  const picture = td.contains(active) && active.closest(".candidateTile,.pic");
  if (picture) {
    const index = Number(picture.dataset.imageIndex);
    return {kind:"picture",label:(selected.images[index]?.video ? "视频" : "图片")+(selected.images.length>1 ? " V"+(index+1) : "")};
  }
  return {kind:"cell",label:"整格"};
}
function refreshSelectionMode() {
  const grid = $("grid"), td = grid.querySelector("td.selected");
  // 焦点暂时在工具条、菜单或对话框里时，选中的东西没有变。
  if (td && document.activeElement?.closest("#cellBar,.scriptTools,#pop,dialog")) return;
  for (const old of grid.querySelectorAll("td[data-mode]")) if (old!==td) delete old.dataset.mode;
  if (!td || !selected) { refreshHelp(); return; }
  const mode = selectionMode(td);
  if (td.dataset.mode!==mode.kind) td.dataset.mode = mode.kind;
  refreshHelp();
  const chip = $("cellMode"), bar = $("cellBar");
  if (chip.textContent===(mode.label || "") && bar.dataset.kind===mode.kind) return;
  chip.textContent = mode.label || "";
  bar.dataset.kind = mode.kind;
  if (!bar.hidden) placeBar(); // 工具条宽度变了，重新摆位
}
document.addEventListener("selectionchange",refreshSelectionMode);
document.addEventListener("focusin",refreshSelectionMode);
// 点工具条不抢走焦点：图片或文字仍然保持选中，Ctrl+C 复制的还是它。
$("cellBar").addEventListener("mousedown",event=>event.preventDefault());

function refreshCellTools(td = $("grid").querySelector("td.selected")) {
  const bar = $("cellBar");
  refreshSelectionMode();
  refreshHelp();
  if (!selected || !td) { bar.hidden = true; return; }
  const cells=pickedCells.size>1, pictures=candidateSelection?.images.size>1;
  bar.classList.toggle("multiCellBar",cells || !!candidateSelection?.cross);
  $("copySelection").hidden=!(cells || pictures);
  if(cells || pictures) {
    $("copySelectionLabel").textContent=!cells ? "分别复制" : cellCopyForm()==="text" ? "复制文字" : "复制成一张图";
    $("cellSelectionCount").textContent=cells ? "已选 "+pickedCells.size+" 格" : "已选 "+pictureCount([...candidateSelection.images]);
  }
  if (cells || candidateSelection?.cross) {
    $("cellMode").hidden=true;
    $("cellSelectionCount").hidden=false;
    placeBar();
    return;
  }
  const count = selected.images.length, shotCell = td.cellIndex === 0;
  const index = td.parentElement.sectionRowIndex;
  const group=selectedPictures(selected), multi=group.length>1;
  $("cellSelectionCount").hidden=!multi;
  $("cellMode").hidden=multi;
  $("cellImage").hidden = selected.locked;
  $("cellMarks").hidden = !count || selected.locked || multi;
  $("cellExpand").hidden = count < 2;
  $("cellExpand").textContent = selected.galleryExpanded ? "收起" : "展开";
  $("cellExpand").setAttribute("aria-expanded", String(!!selected.galleryExpanded));
  $("cellCompare").hidden = $("cellDownload").hidden = $("cellDelete").hidden = !count;
  $("cellDelete").disabled = selected.locked;
  const kind = group.some(image=>image.video) ? group.every(image=>image.video) ? "视频" : "素材" : "图片";
  $("cellDelete").textContent = "删除"+kind;
  $("cellDelete").title = selected.locked ? "解锁后可删除"+kind : "从当前格删除选中的"+kind;
  $("cellLockIcon").setAttribute("href", selected.locked ? "#i-unlock" : "#i-lock");
  $("cellLockText").textContent = selected.locked ? "解锁" : "定稿";
  $("cellLock").title = selected.locked ? "解除定稿，恢复编辑" : "锁定为定稿，防止误改";
  $("cellLock").disabled = multi || !selected.locked && !selected.text.trim() && !count && !shotCell;
  $("rowOps").hidden = !shotCell;
  $("rowUp").disabled = index === 0;
  $("rowDown").disabled = index === book.rows.length-1;
  placeBar();
}

// 工具条贴在选中格上沿，格子滚出去一半时停在列头位置。
function placeBar() {
  cancelAnimationFrame(placeBar.frame);
  placeBar.frame = requestAnimationFrame(() => {
    const bar = $("cellBar"), td = $("grid").querySelector("td.selected");
    if (!selected || !td || $("boardView").hidden) { bar.hidden = true; return; }
    bar.hidden = false;
    const view = $("boardScroll").getBoundingClientRect(), cell = td.getBoundingClientRect();
    const top = view.top + $("grid").tHead.getBoundingClientRect().height;
    const out = cell.bottom < top + 12 || cell.top > view.bottom - 12 || cell.right < view.left + 12 || cell.left > view.right - 12;
    bar.style.visibility = out ? "hidden" : "";
    if (out) return;
    const {height:h,width:w} = bar.getBoundingClientRect();
    // 第一行上方没有空位时压在列头上，不去挡下一行的画面。
    const above = cell.top - h - 6, onHeader = view.top + (top - view.top - h) / 2;
    const y = Math.max(onHeader, above);
    // 压在列头上时靠右，让出左边的列名。
    const wanted = above < onHeader ? cell.right - w - 3 : cell.left;
    const x = Math.max(view.left + 6, Math.min(wanted, view.right - w - 6));
    bar.style.transform = "translate(" + Math.round(x/workspaceZoom) + "px," + Math.round(y/workspaceZoom) + "px)";
    if (typeof placeScriptTools === "function") placeScriptTools();
  });
}
$("boardScroll").addEventListener("scroll", () => { closePop(); placeBar(); }, {passive:true});
window.addEventListener("resize", () => { closePop(); placeBar(); });
$("boardScroll").addEventListener("pointerdown", event => {
  if (!event.target.closest("td,th,button")) select(null,null);
});

$("copySelection").onclick=()=>{ if(!document.execCommand("copy"))message("请按 Ctrl+C 复制选区"); };
$("cellImage").onclick = () => { if (selected && !selected.locked) upload(selected); };
$("cellDelete").onclick = () => deleteCellImages(selected,selectedPictures(selected));
$("cellCompare").onclick = () => { if (selected?.images.length) compare(selected); };
$("cellLock").onclick = () => run(() => {
  if (!selected) return;
  if (imports) throw Error("请等素材复制完成。");
  selected.locked = !selected.locked;
  changed();
  draw();
});
$("cellMarks").onclick = () => { if (selected) editImageMarks(selected,selectedPictures(selected)[0]); };
$("cellExpand").onclick = () => {
  const td = selectedPlace()?.td;
  if (!td || selected.images.length < 2) return;
  const gallery = td.querySelector(".candidateGallery");
  const scroller = $("boardScroll");
  const top = scroller.getBoundingClientRect().top + $("grid").tHead.getBoundingClientRect().height;
  const anchor = [...gallery.children].find(tile => tile.getBoundingClientRect().bottom > top);
  const oldTop = anchor?.getBoundingClientRect().top;
  selected.galleryExpanded = !selected.galleryExpanded;
  gallery.classList.toggle("expanded", selected.galleryExpanded);
  if (anchor) scroller.scrollTop += (anchor.getBoundingClientRect().top - oldTop)/workspaceZoom;
  changed();
  refreshCellTools(td);
};
$("cellDownload").onclick = () => run(async () => {
  const group=selectedPictures(selected);
  if(group.length===1) download(await originalOf(group[0]),originalName(group[0]));
  else if(group.length>1) {
    const entries=await Promise.all(group.map(async(image,i)=>[(i+1)+"_"+safe(originalName(image)),await originalOf(image)]));
    download(await zip(entries),group.some(image=>image.video) ? "候选素材.zip" : "候选图片.zip");
  }
});

/* 镜头（行）操作：只在选中镜号格时出现 */
function moveRow(step) {
  const place = selectedPlace();
  if (!place) return;
  const to = place.index + step;
  if (to < 0 || to >= book.rows.length) return;
  const [shot] = book.rows.splice(place.index,1);
  book.rows.splice(to,0,shot);
  changed();
  draw();
  $("grid").querySelector("td.selected")?.scrollIntoView({block:"nearest"});
}
$("rowUp").onclick = () => moveRow(-1);
$("rowDown").onclick = () => moveRow(1);
$("rowDelete").onclick = () => run(() => {
  const place = selectedPlace();
  if (!place) return;
  if (imports) throw Error("请等素材复制完成。");
  book.rows.splice(place.index,1);
  clearBoardSelection();
  selected = null;
  changed();
  draw();
});

/* 列操作：表头快捷插入和末尾添加共用列与单元格的创建逻辑。 */
function insertBoardColumn(index, title) {
  if (imports) throw Error("请等素材复制完成。");
  const column = {name:title, width:265};
  book.cols.splice(index,0,column);
  for (const shot of book.rows) shot.cells.splice(index,0,newCell());
  clearBoardSelection();
  select(null,null);
  changed(column);
  draw();
  return column;
}
function quickInsertColumn(index) {
  const names = new Set(book.cols.map(c=>c.name));
  let title = "新列";
  for (let n=2; names.has(title); n++) title="新列 "+n;
  const column = insertBoardColumn(index,title);
  const headers = $("grid").tHead.rows[0].cells, th = headers[index+1];
  // 镜号列始终固定在左侧。只在新列被遮挡时横向滚动。
  const scroller = $("boardScroll"), rect = th.getBoundingClientRect();
  const left = headers[0].getBoundingClientRect().right;
  const right = scroller.getBoundingClientRect().left+scroller.clientWidth*workspaceZoom;
  scroller.scrollLeft += Math.min(rect.left-left,Math.max(0,rect.right-right))/workspaceZoom;
  renameColumn(column,th);
}
function renameColumn(column, th) {
  const label = th.querySelector(".colName"), input = make("input","colRename");
  input.value = column.name;
  input.setAttribute("aria-label","列名");
  label.replaceWith(input);
  input.focus({preventScroll:true});
  input.select();
  let done = false;
  const finish = commit => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    // 紧接插入的第一次命名与插列共享一次撤销。
    if (commit && name && name !== column.name) { column.name = name; changed(column); }
    draw();
  };
  input.onblur = () => finish(true);
  input.onpointerdown = event => event.stopPropagation();
  input.onkeydown = event => {
    if (event.isComposing || event.keyCode===229) return;
    if (event.key === "Enter") { event.preventDefault(); finish(true); }
    if (event.key === "Escape") { event.stopPropagation(); finish(false); }
  };
}
function deleteColumn(column) {
  const at = book.cols.indexOf(column);
  if (at < 0) return;
  if (book.cols.length < 2) throw Error("至少保留一列。");
  if (imports) throw Error("请等素材复制完成。");
  const cells = book.rows.map(shot => shot.cells[at]);
  book.cols.splice(at,1);
  clearBoardSelection();
  for (const shot of book.rows) shot.cells.splice(at,1);
  if (cells.includes(selected)) selected = null;
  changed();
  draw();
}

function clipboardFileImages(data) {
  // Read file objects synchronously while the browser still exposes the paste data.
  const files = Array.from(data.files).filter(file => file.type.startsWith("image/"));
  if (files.length) return files;
  for (const item of data.items) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file?.type.startsWith("image/")) files.push(file);
  }
  return files;
}
function clipboardImages(data) {
  const files=clipboardFileImages(data);
  if (files.length || !data.types.includes("text/html")) return files;

  // Some editors supply an embedded screenshot in HTML instead of a file.
  const template = document.createElement("template");
  template.innerHTML = data.getData("text/html");
  for (const img of template.content.querySelectorAll("img[src]")) {
    const file=embeddedClipboardImage(img.getAttribute("src"),files.length+1);
    if (file) files.push(file);
  }
  return files;
}

function embeddedClipboardImage(src,index) {
  const match = /^data:(image\/(?:png|jpeg|webp|gif|bmp|avif));base64,([\s\S]+)$/i.exec(src);
  if (!match) return null;
  try {
    const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
    const ext = match[1].split("/")[1].toLowerCase().replace("jpeg","jpg");
    return new File([bytes],"截图-"+index+"."+ext,{type:match[1].toLowerCase()});
  } catch { return null; }
}

const cellClipboardType = "application/x-lishun-cell+json";

function shortcutCell(target) {
  if (!book || projectBusy || $("dialog").open || $("imageViewer").open || !$("pop").hidden || $("boardView").hidden) return null;
  if (target.closest?.(".foldedRow,.foldedColumn,.rowFold")) return null;
  const td = target.closest?.("#grid tbody td");
  if (td) return boardCells(book.rows[td.parentElement.sectionRowIndex])[td.cellIndex];
  if (target === document.body || target.closest?.("#cellBar")) return selected;
  return null;
}

function editingText(target) {
  return target.closest?.("input, [contenteditable=true]") ||
    (target.matches?.("textarea") && (target.dataset.editing || target.selectionStart !== target.selectionEnd));
}

async function pngForClipboard(image,sourceFile) {
  const file = sourceFile || await fileFor(image);
  if (file.type === "image/png") return file;
  const src = URL.createObjectURL(file);
  try {
    const bitmap = new Image();
    bitmap.src = src;
    await bitmap.decode();
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.naturalWidth;
    canvas.height = bitmap.naturalHeight;
    canvas.getContext("2d").drawImage(bitmap,0,0);
    const png = await new Promise(resolve => canvas.toBlob(resolve,"image/png"));
    if (!png) throw Error("无法转换图片："+image.name);
    return png;
  } finally { URL.revokeObjectURL(src); }
}

async function writePictureClipboard(image,cellSnapshot) {
  if (!navigator.clipboard?.write || !window.ClipboardItem) throw Error("当前浏览器无法复制图片，请用桌面版 Edge 或 Chrome 打开。");
  const png=pngForClipboard(image);
  const metadata={...pictureInfo(image),project:book.workingCopyId || book.id,path:image.path,video:image.video};
  await navigator.clipboard.write([new ClipboardItem({"image/png":png,"text/html":pictureHtml(png,metadata,cellSnapshot)})]);
}

async function copyPicture(image) {
  if (image.video) return copyClip(image);
  // 从右键菜单复制单张时，也要让还没完成的上一次复制作废。
  copyGeneration++;
  await writePictureClipboard(image);
  message("已复制图片");
}

async function revealMediaFile(media, action = "show") {
  const video = action !== "show";
  if (!validMediaPath(media.path) || !media.path.startsWith(video ? "videos/" : "assets/")) throw Error("素材路径无效。");
  const folder = mediaRoot(media.path);
  if (folder instanceof DraftFolder) return message("先按 Ctrl+S 保存项目，即可定位素材。");
  let projectId=book.id;
  if(folder!==root){
    try {
      const manifest=await folder.getFileHandle(bookFile);
      projectId=JSON.parse(await (await manifest.getFile()).text()).id;
    } catch {
      modal("素材位置",make("p","",sourceLabel(sourceByMedia.get(media.path))+" / "+media.path));
      return;
    }
    if(await folder.requestPermission({mode:"readwrite"})!=="granted")throw Error("定位需要在素材目录写入定位请求。");
  }
  if(folder instanceof NativeDirectory) {
    const result=await (await folder.request("show",media.path,undefined,video ? media.sourceFileName || media.name : "")).json();
    message(video && result.copy ? "已定位到项目内的视频副本" : "已定位到 "+result.name);
    return;
  }
  await mediaFileIn(folder,media.path);
  const key = await digest(new TextEncoder().encode(projectId));
  const token = crypto.randomUUID();
  const ticket = {key,token,name:media.path.split("/")[1]};
  if (video) ticket.originalName = media.sourceFileName || media.name;
  const request = video ? ".lishun-video-"+token+".json" : ".lishun-reveal.json";
  await write(folder,request,JSON.stringify(ticket));
  const link = document.createElement("a");
  const folderHint = video && (sourceByMedia.get(media.path)?.folder || (folder === root && projectLocation.path));
  link.href = (video ? "lishun-video-locate://" : "lishun-frame-reveal://")+action+"/"+key+"/"+token+(folderHint ? "?folder="+encodeURIComponent(folderHint) : "");
  if (video) {
    message("正在定位视频…");
    link.textContent="重试";
    link.style.color="inherit";
    link.hidden=true;
    $("notice").append(" ",link);
    link.click();
    await videoRevealResult(folder,token,request,link);
    return;
  }
  message("正在请求打开资源管理器。");
  const notice = $("notice");
  link.textContent = "再次打开";
  link.style.color = "inherit";
  notice.append(" ",link);
  clearTimeout(message.t);
  message.t = setTimeout(() => { notice.hidden = true; },15000);
  if (navigator.userActivation?.isActive !== false) link.click();
  else notice.firstChild.textContent = "点击链接打开资源管理器。 ";

}

async function videoRevealResult(folder,token,request,link) {
  const result = ".lishun-video-"+token+".result.json";
  const start = Date.now();
  const deadline = start+90000;
  let prompted=false;
  try {
    while (Date.now()<deadline) {
      await new Promise(resolve=>setTimeout(resolve,350));
      if(!prompted && link.isConnected && Date.now()-start>4500){
        prompted=true;
        const notice=$("notice");
        clearTimeout(message.t);
        notice.hidden=false;
        link.hidden=false;
        notice.firstChild.textContent="等待 Windows 响应。如 Chrome 提示，请允许打开视频定位。 ";
      }
      let handle;
      try { handle=await folder.getFileHandle(result); }
      catch(e) { if(e.name==="NotFoundError") continue; throw e; }
      const reply=JSON.parse(await (await handle.getFile()).text());
      if(reply.token!==token) continue;
      if(link.isConnected) {
        if(reply.error) message("定位失败："+reply.error,true);
        else message((reply.copy ? "已定位到项目副本：" : "已定位到原视频：")+reply.name);
      }
      return;
    }
    if(link.isConnected) message("未收到 Windows 定位结果。请打开软件目录里的「理顺分镜.exe」，再点「定位原视频」并允许 Chrome 打开组件。",true);
  } finally {
    await folder.removeEntry(request).catch(()=>{});
    await folder.removeEntry(result).catch(()=>{});
  }
}

const multiCopyKey="lishun-multi-image-copy-v1";
let multiCopyMemory=null, copyGeneration=0;
async function localCopyEndpoint() {
  await new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.onload=()=>{script.remove();resolve();};
    script.onerror=()=>{script.remove();reject(Error("复制功能未启动"));};
    script.src="clipboard-session.js?t="+Date.now();document.head.append(script);
  });
  const ep=globalThis.lishunClipboardBridge;
  if(!ep || !Number.isInteger(ep.port) || ep.port<1 || ep.port>65535 || !/^[0-9a-f]{64}$/.test(ep.token))throw Error("复制功能未启动");
  return ep;
}
async function copyCellFiles(images,group,gen,{sources,success}={}) {
  const mixed=images.some(image=>image.video);
  message("正在准备 "+images.length+(mixed ? " 个文件…" : " 张独立图片…"));
  images=images.map(image=>({...image}));
  const parts=[],info=[];let total=0;
  sources ??= images.map(image=>mediaRoot(originalPath(image)));
  // 有视频时要新版组件才能贴出原片，否则用封面，软件内粘贴不受影响。
  const clips=mixed && await clipHelper()==="ready", cap=clips ? clipCopyCap : 128*1024*1024;
  if(mixed && !clips)sources=images.map(image=>mediaRoot(image.path));
  for(const [i,image] of images.entries()){
    if(gen!==copyGeneration)return;
    if(clips && image.video){
      const b=await mediaFileIn(sources[i],image.video.path);
      total+=b.size;
      if(total>cap)throw Error("所选视频超过 1 GB，请用「定位原视频」在文件夹里复制。");
      parts.push(b);info.push({name:image.video.name,size:b.size});
      continue;
    }
    let b=await mediaFileIn(sources[i],image.path);
    const sig=new Uint8Array(await b.slice(0,8).arrayBuffer());
    if(!(sig[0]===137&&sig[1]===80&&sig[2]===78&&sig[3]===71) && !(sig[0]===255&&sig[1]===216&&sig[2]===255))b=await pngForClipboard(image,b);
    total+=b.size;
    if(total>cap || images.length>512)throw Error("所选图片过大，请分批复制。");
    parts.push(b);info.push({name:image.name,size:b.size});
  }
  return publishClipboardFiles(parts,info,group,gen,success || (mixed ? "已复制 "+images.length+" 个文件"+(clips ? "" : "，视频为画面截图")
    : "已复制 "+images.length+" 张独立图片，可直接粘贴到 Codex"),clips);
}
const clipCopyCap=1024*1024*1024;
async function publishClipboardFiles(parts,info,group,gen,success,clips=false){
  const total=parts.reduce((n,p)=>n+p.size,0);
  const hdr=new TextEncoder().encode(JSON.stringify({group,images:info})), prefix=new DataView(new ArrayBuffer(4));
  prefix.setUint32(0,hdr.length,true);
  if(hdr.length>4194304 || total+hdr.length+4>(clips ? clipCopyCap+8388608 : 128*1024*1024))throw Error("所选内容过大，请分批复制。");
  let res;
  try{
    const ep=await localCopyEndpoint();
    if(gen!==copyGeneration)return;
    res=await fetch("http://127.0.0.1:"+ep.port+(clips ? "/videos" : "/images"),{method:"POST",credentials:"omit",redirect:"error",
      headers:{Authorization:"Bearer "+ep.token,"Content-Type":"application/octet-stream"},body:new Blob([prefix,hdr,...parts])});
  }catch(e){
    if(gen!==copyGeneration)return;
    message("复制没有完成。点「启动复制功能」，或双击软件目录的「理顺分镜.exe」，再按 Ctrl+C。",true);
    const a=make("a","","启动复制功能");a.href="lishun-copy-images://start";a.style.color="inherit";$("notice").append(" ",a);
    clearTimeout(message.t);return;
  }
  if(!res.ok)throw Error(await res.text() || "复制失败，请重试。");
  const {names}=await res.json();
  if(gen!==copyGeneration)return;
  // 视频保留原来的文件名，所以连大小一起记，免得把文件夹里的同名文件认错。
  multiCopyMemory={names,group,...(clips && {sizes:info.map(item=>item.size)})};try{localStorage.setItem(multiCopyKey,JSON.stringify(multiCopyMemory));}catch{}
  message(success);
}
// Render just the selected DOM cells. Preserve their measured sizes even when
// the original table is scrolled, or its sticky shot-number column overlaps it.
async function selectedGridPng(entries) {
  const frame=document.createElement("iframe");
  frame.style.cssText="position:fixed;left:-12000px;top:0;width:1000px;height:600px;pointer-events:none;border:0";
  frame.tabIndex=-1;frame.setAttribute("aria-hidden","true");
  document.body.append(frame);
  try {
    const doc=frame.contentDocument, page=doc.createElement("div"), css=doc.createElement("link");
    css.rel="stylesheet";css.href=new URL("style.css",document.baseURI).href;
    const styles=new Promise((ok,fail)=>{css.onload=ok;css.onerror=()=>fail(Error("无法加载分镜表样式"));});
    doc.head.append(css);doc.documentElement.className="pictureOut";doc.documentElement.style.fontSize=getComputedStyle(document.documentElement).fontSize;
    doc.body.append(page);page.style.cssText="position:relative;background:white;overflow:hidden";
    const widths=new Map(),heights=new Map(),cells=[];
    for(const [cell,td] of entries){
      const r=td.parentElement.sectionRowIndex,k=td.cellIndex,rect=td.getBoundingClientRect();
      widths.set(k,rect.width/workspaceZoom);heights.set(r,rect.height/workspaceZoom);
      const copy=doc.createElement("td");copy.className=[...td.classList].filter(c=>["locked","rowtag"].includes(c)).join(" ");
      const inside=td.querySelector(".inside").cloneNode(true);
      inside.querySelectorAll(".clip").forEach(e=>e.remove());
      inside.querySelectorAll(".pickedCandidate").forEach(e=>e.classList.remove("pickedCandidate"));
      copy.append(inside);page.append(copy);
      copy.style.cssText="position:absolute;display:block;overflow:hidden;z-index:auto;background:"+(td.classList.contains("rowtag")?"var(--surface-soft)":"white");
      copy.style.setProperty("--shot-height",getComputedStyle(td).getPropertyValue("--shot-height"));
      const loads=[...inside.querySelectorAll("img")].map(async(img,i)=>{
        const file=await fileFor(cell.images[i]), reader=new FileReader();
        img.src=await new Promise((ok,fail)=>{reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(reader.error);reader.readAsDataURL(file);});
        await img.decode();img.style.setProperty("--picture-ratio",img.naturalWidth/img.naturalHeight);
      });
      cells.push({r,k,copy,loads});
    }
    function offsets(sizes){const pos=new Map();let total=0;for(const k of [...sizes.keys()].sort((a,b)=>a-b)){pos.set(k,total);total+=sizes.get(k);}return [pos,Math.ceil(total)];}
    const [x,w]=offsets(widths),[y,h]=offsets(heights);
    page.style.width=w+"px";page.style.height=h+"px";
    for(const {r,k,copy} of cells)Object.assign(copy.style,{left:x.get(k)+"px",top:y.get(r)+"px",width:widths.get(k)+"px",height:heights.get(r)+"px"});
    await Promise.all([styles,...cells.flatMap(c=>c.loads)]);await doc.fonts.ready;
    const scale=Math.min(2,16000/w,16000/h,Math.sqrt(24000000/(w*h)));
    const canvas=await html2canvas(page,{width:w,height:h,scale,logging:false,backgroundColor:"#fff"});
    try{return await exportPng(canvas,true);}finally{canvas.width=canvas.height=1;}
  } finally {frame.remove();}
}
function pastedFileGroup(data){
  if(!data.files.length)return "";
  let records=[multiCopyMemory];try{records.push(JSON.parse(localStorage.getItem(multiCopyKey)));}catch{}
  const names=Array.from(data.files,f=>f.name).sort(), sized=Array.from(data.files,f=>f.name+"\n"+f.size).sort();
  for(const rec of records) {
    if(!rec || !Array.isArray(rec.names) || rec.names.length!==names.length)continue;
    const mine=Array.isArray(rec.sizes) ? rec.names.map((name,i)=>name+"\n"+rec.sizes[i]) : [...rec.names];
    if(mine.sort().every((s,i)=>s===(rec.sizes ? sized : names)[i]))return rec.group;
  }
  return "";
}
document.addEventListener("copy", event => {
  const gen=++copyGeneration;
  const form=takeCopyForm();
  if (event.clipboardData && shortcutCell(event.target) && copyMultiSelection(event,form,gen)) return;
  const sel = getSelection();
  if (event.clipboardData && sel.rangeCount && !sel.isCollapsed) {
    const range = sel.getRangeAt(0), common = range.commonAncestorContainer;
    const element = common.nodeType === 1 ? common : common.parentElement;
    const editor = element?.closest(".cellText,#projectScript");
    if (editor && (editor.contains(event.target) || event.target.contains(editor))) {
      let fragment = range.cloneContents();
      // A range entirely inside a styled span has only a text node in its clone.
      for (let ancestor = element; ancestor !== editor; ancestor = ancestor.parentElement) {
        const wrapper = ancestor.cloneNode(false);
        wrapper.append(fragment);
        fragment = wrapper;
      }
      const rich = document.createElement("div");
      rich.append(fragment);
      if (!rich.querySelector("img")) {
        // A selection can end just after a real BR, making it look like an editor placeholder.
        const explicitBreaks = new Set(), breaks = rich.querySelectorAll("br");
        if (breaks.length) {
          const originals = [...editor.querySelectorAll("br")].filter(br => range.intersectsNode(br));
          originals.forEach((br,i) => { if (hasContentAfterBreak(br,editor)) explicitBreaks.add(breaks[i]); });
        }
        if (editor.id === "projectScript") prepareScriptCopy(rich,explicitBreaks);
        const runs = readCellText(rich,{clipboard:true,explicitBreaks});
        const plain = runs.map(run => run.text).join("");
        if (editor.matches(".cellText")) {
          const inline = document.createElement("span");
          inline.style.whiteSpace = "pre-wrap";
          renderCellText(inline,runs);
          rich.replaceChildren(inline);
        }
        event.clipboardData.setData("text/plain",plain);
        event.clipboardData.setData("text/html",rich.innerHTML);
        event.preventDefault();
        return;
      }
    }
  }
  const cell = shortcutCell(event.target);
  if (!cell || editingText(event.target) || !event.clipboardData) return;
  if (!sel.isCollapsed && sel.rangeCount && selectedPlace()?.td.querySelector(".cellText")?.contains(sel.getRangeAt(0).commonAncestorContainer)) return;
  const picture = document.activeElement?.closest("#grid td.selected .candidateTile, #grid td.selected .pic");
  if (picture) {
    event.preventDefault();
    const image=selectedPictures(cell,cell.images[Number(picture.dataset.imageIndex)])[0];
    // 视频文件要等一会儿才进剪贴板。先记下是哪条，软件内马上就能粘贴，不会粘出上一次的内容。
    if(image.video)event.clipboardData.setData("text/html",clipboardMarker("lishunCandidates",{project:projectKey(),images:[image]}).outerHTML);
    run(()=>copyPicture(image));
    return;
  }
  const snapshot = JSON.stringify({project:projectKey(),text:cell.text,textRuns:cell.textRuns,images:cell.images,pick:cell.pick});
  const marker = make("span","",cell.text);
  marker.dataset.lishunCell = snapshot;
  event.clipboardData.setData("text/plain",cell.text);
  event.clipboardData.setData("text/html",marker.outerHTML);
  event.clipboardData.setData(cellClipboardType,snapshot);
  event.preventDefault();
  const adopted=cell.images[cell.pick];
  if (!adopted) { message("已复制单元格"); return; }
  if (adopted.video) {
    run(()=>copyClip(adopted,{group:JSON.stringify(cellGroup([{cell,r:0,k:0}])),snapshot}));
    return;
  }
  // The synchronous cell copy also works if image loading or clipboard permission fails.
  writePictureClipboard(adopted,snapshot).then(
    () => message("已复制单元格，可直接在 Codex 粘贴当前采用图"),
    () => message("已复制单元格，图片未写入剪贴板。请检查原图和 Chrome 剪贴板权限。",true)
  );
});

function copiedCellPayload(data) {
  const payload = data.getData(cellClipboardType);
  if (payload) return payload;
  const html = data.getData("text/html");
  if (!html.includes("data-lishun-cell=")) return "";
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content.querySelector("[data-lishun-cell]")?.dataset.lishunCell || "";
}

function pasteTargetPicture(cell) {
  if (cell!==selected || pickedCells.size>1) return null;
  const td=selectedPlace()?.td;
  if (td?.dataset.mode!=="picture") return null;
  const frame=document.activeElement?.closest(".candidateTile,.pic");
  if (!frame || !td.contains(frame)) return null;
  const image=cell.images[Number(frame.dataset.imageIndex)];
  if (candidateSelection?.cell===cell &&
      (candidateSelection.images.size!==1 || !candidateSelection.images.has(image))) return null;
  return image || null;
}

function pasteCellContent(cell,content,replace=null) {
  // 整格复制同时携带图片和单元格快照。仅空白目标接收完整快照。
  const adopted=content.images[content.pick];
  if (adopted && (cell.images.length || cell.text)) {
    return insertCellPictures(cell,[adopted],replace);
  }
  if (!cell.images.length) {
    cell.images = content.images;
    cell.pick = content.pick;
  }
  cell.text = content.text;
  if (content.textRuns) cell.textRuns = cellTextRuns(content);
  else delete cell.textRuns;
}

function updateCellContent(cell, content, replace) {
  if (cell.locked) { message("请先解锁这一格。"); return; }
  if (imports) { message("请等素材复制完成。"); return; }
  const result=content ? pasteCellContent(cell,content,replace) : null;
  if (!content) {
    Object.assign(cell,newCell());
    delete cell.textRuns;
  }
  changed();
  if (result) {
    refreshCellPictures(cell);
    message(result);
    return;
  }
  draw();
  selectedPlace()?.td.focus({preventScroll:true});
}

function pastePictures(event,cell,replace) {
  const data = event.clipboardData;
  const images = clipboardMedia(data);
  if (!images.length) return false;
  event.preventDefault();
  const info = readPictureInfo(data.getData("text/html"));
  run(() => addImages(cell,images,info,replace));
  return true;
}

document.addEventListener("paste", event => {
  const cell = shortcutCell(event.target);
  if (!cell || !event.clipboardData) return;
  const data = event.clipboardData;
  const html=data.getData("text/html");
  if((pickedCells.size>1 || candidateSelection?.cross) && !editingText(event.target)) {
    event.preventDefault();message("请先单击粘贴的起始格");return;
  }
  const replace=pasteTargetPicture(cell);
  const fileGroup=!editingText(event.target) && pastedFileGroup(data);
  let copied;
  if(fileGroup) {
    try { copied=JSON.parse(fileGroup); } catch { /* 元数据失效时仍可粘贴图片文件 */ }
  }
  if(!editingText(event.target) && (copied?.cells || html.includes("data-lishun-cells="))) {
    const template=document.createElement("template");template.innerHTML=html;
    const marker=template.content.querySelector("[data-lishun-cells]");
    if(marker || copied?.cells) {
      event.preventDefault();
      if(imports)return message("请等待素材复制完成");
      const start=selectedPlace();
      if(!start)return;
      let group;
      try {group=copied || JSON.parse(marker.dataset.lishunCells);} catch {return;}
      if(!Array.isArray(group?.cells) || !group.cells.length)return;
      const targets=[];
      for(const c of group.cells) {
        if(!validCell(c) || !Number.isSafeInteger(c.r) || !Number.isSafeInteger(c.k) || c.r<0 || c.k<0)return;
        const row=book.rows[start.index+c.r], dest=row && boardCells(row)[start.column+c.k];
        if(!dest || dest.locked)return message("目标区域超出表格或含有定稿格，请更换起始格");
        if(c.images.length && group.project!==(book.workingCopyId || book.id)){
          if(group.cells.length===1 && pastePictures(event,cell,replace))return;
          return message("含图片的单元格请粘贴到同一项目内");
        }
        targets.push([dest,c]);
      }
      for(const [dest,c] of targets) pasteCellContent(dest,c,dest===cell ? replace : null);
      changed();draw();selectedPlace()?.td.focus({preventScroll:true});
      return;
    }
  }
  if(!editingText(event.target) && (copied?.images || html.includes("data-lishun-candidates="))) {
    const template=document.createElement("template");template.innerHTML=html;
    const marker=template.content.querySelector("[data-lishun-candidates]");
    if(marker || copied?.images) {
      event.preventDefault();
      if(cell.locked || imports)return message("请先解锁并等待导入完成。");
      try {
        const {project,images}=copied || JSON.parse(marker.dataset.lishunCandidates);
        if(project!==(book.workingCopyId || book.id)) {
          if(!pastePictures(event,cell,replace))message("多张候选图请粘贴到同一项目内。");
          return;
        }
        if(!Array.isArray(images) || !images.length || !validCell({...newCell(),images}))return;
        const result=insertCellPictures(cell,images,replace);
        changed();refreshCellPictures(cell);message(result);
      } catch {message("无法读取复制的候选图。");}
      return;
    }
  }
  const payload = copiedCellPayload(data);
  if (payload) {
    if (editingText(event.target)) {
      if (event.target.closest(".cellText")) {
        event.preventDefault();
        let text=data.getData("text/plain");
        if (!text) { try { text=JSON.parse(payload)?.text; } catch {} }
        if (typeof text==="string") document.execCommand("insertText",false,text);
      }
      return;
    }
    event.preventDefault();
    let snapshot;
    try { snapshot = JSON.parse(payload); } catch { return; }
    if (!validCell(snapshot)) { message("剪贴板中的单元格数据不完整。"); return; }
    if (snapshot.project !== projectKey() && snapshot.images.length) {
      if (pastePictures(event,cell,replace)) return;
      message("含图片的整格复制请在同一项目内使用。");
      return;
    }
    updateCellContent(cell,snapshot,replace);
    return;
  }
  if (pastePictures(event,cell,replace)) return;
  if (event.target.closest?.(".cellText[contenteditable=true]")) {
    event.preventDefault();
    const html = data.getData("text/html");
    if (html) {
      const template = document.createElement("template"), clean = document.createElement("div");
      template.innerHTML = html;
      renderCellText(clean,readCellText(template.content,{clipboard:true}));
      if (clean.querySelector("span")) {
        document.execCommand("insertHTML",false,clean.innerHTML);
        return;
      }
    }
    document.execCommand("insertText",false,data.getData("text/plain"));
    return;
  }
  if (!event.target.matches?.("input,textarea") && data.types.includes("text/plain")) {
    // A focused cell or thumbnail has no native text insertion point.
    if (cell.locked) return;
    event.preventDefault();
    if (selectedPlace()?.td.querySelector(".inside.imageOnly")) return message("右键单元格，选择「添加文字」后再粘贴。");
    cell.text = data.getData("text/plain");
    delete cell.textRuns;
    changed();
    draw();
    selectedPlace()?.td.focus({preventScroll:true});
  }
});

document.addEventListener("keydown", event => {
  if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const target = event.target;
  const cell = shortcutCell(target);
  if (!cell || editingText(target)) return;
  if (event.key==="Delete" && (pickedCells.size>1 || candidateSelection?.images.size>1)) {
    event.preventDefault();
    if (!event.repeat) run(pickedCells.size>1 ? clearSelectedCells : deleteSelectedPictures);
    return;
  }
  if(candidateSelection?.cross && ["Enter","F2"].includes(event.key)){
    event.preventDefault();
    message("要写字，请先单击一格。");
    return;
  }
  const td = target.closest?.("#grid tbody td") || (target === document.body && selectedPlace()?.td);
  if (!td) return;
  if (event.key === "Enter" || event.key === "F2") {
    if (target.closest("button") && event.key === "Enter") return;
    event.preventDefault();
    const text = td.querySelector(".cellText");
    if (text.hidden) {
      if (!cell.locked) message("右键单元格，选择「添加文字」。");
      return;
    }
    text.focus({preventScroll:true});
    return;
  }
  if (event.key !== "Delete") return;
  event.preventDefault();
  if (event.repeat) return;
  if (cell.locked) { message("请先解锁这一格。"); return; }
  const tile = target.closest(".candidateTile, .pic");
  if (tile) {
    const index = tile.classList.contains("pic") ? 0 : Array.from(tile.parentElement.children).indexOf(tile);
    if (deleteCellImages(cell,selectedPictures(cell,cell.images[index]))) {
      const remaining = selectedPlace()?.td.querySelectorAll(".candidateTile, .pic");
      remaining?.[Math.min(index,remaining.length-1)]?.focus({preventScroll:true});
    }
  } else {
    updateCellContent(cell,null);
  }
});

document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (popAnchor) { event.preventDefault(); closePop(); return; }
  if ($("dialog").open) return;
  if ($("boardView").hidden || !selected) return;
  // 第一次 Esc 退出输入，第二次取消选中。
  if (document.activeElement?.matches("#grid .cellText, #grid input, #grid .candidateTile, #grid .pic")) {
    focusWholeCell(document.activeElement.closest("td"));
  }
  else select(null,null);
});

function resized(handle, axis, start, min, apply) {
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const coord = axis === "x" ? "clientX" : "clientY";
    const origin = event[coord], base = start();
    const displayScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 * workspaceZoom;
    const gesture = {};
    handle.setPointerCapture(event.pointerId);
    handle.classList.add("dragging");
    handle.onpointermove = move => {
      apply(Math.round(Math.max(min, Math.min(1600, base + (move[coord] - origin) / displayScale))));
      changed(gesture);
      placeBar();
    };
    handle.onlostpointercapture = () => {
      handle.onpointermove = null;
      handle.classList.remove("dragging");
    };
  };
}
function bindImageDrop(td, cell, row, column) {
  td.ondragenter = td.ondragover = event => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = cell.locked ? "none" : "copy";
    td.dataset.dropHint = cell.locked ? "已定稿" : "松手加入 " + row.name + " · " + column.name;
  };
  td.ondragleave = event => {
    if (!td.contains(event.relatedTarget)) delete td.dataset.dropHint;
  };
  td.ondrop = event => {
    delete td.dataset.dropHint;
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (cell.locked) return;
    // Capture files during the drop event, before its data store is protected.
    const files = Array.from(event.dataTransfer.files);
    select(cell, td);
    run(() => addImages(cell, files));
  };
}

// Keep a missed file drop in the workbench instead of opening it over the project.
for (const type of ["dragover", "drop"]) {
  document.addEventListener(type, event => {
    if (event.defaultPrevented || !event.dataTransfer.types.includes("Files")) return;
    if (event.target.closest('input[type="file"]')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "none";
  });
}

/* ---------- 分镜表 ---------- */
function updateCandidateLabels(gallery, cell) {
  Array.from(gallery.children).forEach((tile,index) => {
    tile.dataset.imageIndex = String(index);
    const current = index === cell.pick;
    const image = cell.images[index];
    const labels = ["V"+(index+1)];
    if (current) labels.push(cell.locked ? "定稿" : "采用");
    const label = labels.join(" · ");
    tile.lastElementChild.textContent = (current ? "✓ " : "") + label;
    markPicture(tile,!!candidateSelection?.images.has(image));
    tile.classList.toggle("currentCandidate",current);
    tile.setAttribute("aria-label", [label,originalName(image),imageRating(image)+" 星",...imageTags(image).map(t=>t.text)].join(" · "));
  });
}

// 缩略图灰色留白属于单元格，图片和版本标记属于候选图。
function focusPicture(event, frame, td) {
  if (event.detail && event.target === frame) {
    td.focus({preventScroll:true});
    return false;
  }
  frame.focus({preventScroll:true});
  return true;
}

function bindCandidateSort(gallery,cell) {
  let source, target;
  function markTarget(tile) {
    if (tile === target) return;
    target?.classList.remove("sortTarget");
    target = tile;
    target?.classList.add("sortTarget");
  }
  function finish() {
    markTarget(null);
    source?.classList.remove("sorting");
    source = null;
  }
  gallery.ondragstart = event => {
    const tile = event.target.closest(".candidateTile");
    if (!tile || cell.locked || !event.target.closest(".candidateLabel")) { event.preventDefault(); return; }
    source = tile;
    source.classList.add("sorting");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-lishun-candidate",tile.dataset.imageIndex);
    event.dataTransfer.setDragImage(tile,12,tile.offsetHeight-12);
  };
  gallery.ondragover = event => {
    if (!source || cell.locked) return;
    const tile = event.target.closest(".candidateTile");
    markTarget(tile === source ? null : tile);
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  gallery.ondragleave = event => {
    if (!target?.contains(event.relatedTarget)) markTarget(null);
  };
  gallery.ondragend = finish;
  gallery.ondrop = event => {
    if (!source || cell.locked) return;
    event.preventDefault();
    const tile = event.target.closest(".candidateTile");
    const moved = source;
    finish();
    if (!tile || tile === moved) return;
    const from = Number(moved.dataset.imageIndex), to = Number(tile.dataset.imageIndex);
    const picked = cell.images[cell.pick];
    const moving=candidateSelection?.cell===cell && candidateSelection.images.has(cell.images[from]) ? candidateSelection.images : new Set([cell.images[from]]);
    if(moving.has(cell.images[to]))return;
    const tiles=[...gallery.children];
    const group=tiles.filter((el,i)=>moving.has(cell.images[i]));
    const order=tiles.filter(el=>!group.includes(el));
    order.splice(order.indexOf(tile)+(from<to?1:0),0,...group);
    cell.images=order.map(el=>cell.images[Number(el.dataset.imageIndex)]);
    cell.pick=cell.images.indexOf(picked);
    gallery.append(...order);
    updateCandidateLabels(gallery,cell);
    changed();
    moved.focus({preventScroll:true});
    refreshCellTools();
  };
}

// 在同样的格子里比较各个列数能完整显示的画面总面积，保持候选图的顺序。
function fitCandidateGallery(gallery) {
  const box=gallery.parentElement;
  if (!gallery.isConnected || !box?.classList.contains("imageOnly") || gallery.classList.contains("expanded")) return;
  const width=gallery.clientWidth, height=gallery.clientHeight;
  if (!width || !height) return;
  const gap=parseFloat(getComputedStyle(gallery).columnGap);
  const ratios=Array.from(gallery.querySelectorAll("img"),img=>img.naturalWidth/img.naturalHeight || 16/9);
  const count=ratios.length, rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
  // 多图时给缩略图保留可辨认的最小尺寸。仅由宽度和张数决定，避免行高反复变化。
  if (count>2) {
    const across=Math.max(1,Math.floor((width+gap)/(7.5*rem+gap)));
    const bands=Math.ceil(count/across);
    const floor=bands*4.5*rem+(bands-1)*gap+rem*.75;
    box.parentElement.style.setProperty("--gallery-min",floor+"px");
  }
  let best=1, area=0;
  const limit=Math.min(count,Math.max(2,Math.floor((width+gap)/(4*rem+gap))));
  for (let cols=1;cols<=limit;cols++) {
    const rows=Math.ceil(count/cols);
    const w=(width-(cols-1)*gap)/cols, h=(height-(rows-1)*gap)/rows;
    if (w<=0) break;
    if (h<=0) continue;
    const visible=ratios.reduce((sum,r)=>sum+Math.min(w*w/r,h*h*r),0);
    if (visible>area) {best=cols;area=visible;}
  }
  gallery.style.setProperty("--fit-columns",best);
}
// 同一帧内的图片加载和尺寸变化合并处理，避免在尺寸回调中直接修改行高。
const pendingGalleries=new Set();
function scheduleGalleryFit(gallery) {
  if (!pendingGalleries.size) requestAnimationFrame(()=>{
    for (const target of pendingGalleries) fitCandidateGallery(target);
    pendingGalleries.clear();
  });
  pendingGalleries.add(gallery);
}
const gallerySizes=new ResizeObserver(entries=>{
  for (const entry of entries) scheduleGalleryFit(entry.target);
});

function candidateGallery(cell, td) {
  const gallery = make("div","candidateGallery");
  gallery.setAttribute("role","group");
  gallery.setAttribute("aria-label","候选图片");
  gallery.classList.toggle("expanded", !!cell.galleryExpanded);
  gallery.addEventListener("load",()=>scheduleGalleryFit(gallery),true);
  gallerySizes.observe(gallery);
  if (!cell.locked) bindCandidateSort(gallery,cell);
  cell.images.forEach(image => {
    const tile = make("button","candidateTile");
    tile.title = originalName(image)+" · 拖动框选图片，Ctrl 加选，Shift 连选，双击比较";
    const label=make("span","candidateLabel");
    label.draggable=!cell.locked;
    label.title=cell.locked ? "已定稿" : "拖动版本标签调整图片顺序";
    tile.append(showImg(image), ...(image.video ? [clipLayer(image)] : []), imageMarks(image), label);
    tile.onclick = event => {
      if (!focusPicture(event,tile,td)) {clearCandidateSelection();refreshCellTools(td);return;}
      pickCandidate(tile,cell,image);
      updateCandidateLabels(gallery,cell);
      refreshCellTools(td);
    };
    tile.ondblclick = event => { if (!event.shiftKey && !event.ctrlKey && !event.metaKey && event.target !== tile) compare(cell); };
    gallery.append(tile);
  });
  updateCandidateLabels(gallery,cell);
  return gallery;
}

// 是否显示空备注只属于当前编辑状态，打开输入框不会写入项目或产生撤销记录。
function setImageOnly(box,only) {
  box.classList.toggle("imageOnly",only);
  box.querySelector(".cellText").hidden=only;
}
function renderCellPictures(cell, td, box) {
  const text = box.querySelector(".cellText");
  text.dataset.placeholder = cell.images.length ? "画面说明" : (td.cellIndex === 0 ? "备注" : "双击输入文字");
  const old = box.querySelector(".pic,.candidateGallery");
  if (old) gallerySizes.unobserve(old);
  td.style.removeProperty("--gallery-min");
  const focusedTile = document.activeElement?.closest("[data-image-index]");
  const focusIndex = old?.contains(focusedTile) ? focusedTile.dataset.imageIndex : null;
  let media;
  box.classList.toggle("withGallery",cell.images.length > 1);
  if (cell.images.length > 1) {
    media = candidateGallery(cell,td);
  } else if (cell.images.length) {
    const pic = make("div","pic");
    pic.tabIndex = 0;
    pic.dataset.imageIndex = String(cell.pick);
    pic.setAttribute("aria-label", (cell.images[cell.pick].video ? "视频：" : "图片：")+originalName(cell.images[cell.pick]));
    pic.setAttribute("role","group");
    pic.title = "拖动框选图片，Ctrl 加选，Shift 连选，双击比较";
    pic.onclick = event => {
      if (focusPicture(event,pic,td))pickCandidate(pic,cell,cell.images[cell.pick]);
      else clearCandidateSelection();
      refreshCellTools(td);
    };
    markPicture(pic,!!candidateSelection?.images.has(cell.images[cell.pick]));
    pic.ondblclick = event => { if (event.target !== pic) compare(cell); };
    const image = cell.images[cell.pick];
    pic.append(showImg(image), ...(image.video ? [clipLayer(image)] : []), imageMarks(image));
    media = pic;
  }
  if (old && media) old.replaceWith(media);
  else if (media) box.insertBefore(media,text);
  else old?.remove();
  setImageOnly(box,!!media && !cell.text.trim());
  if (text.hidden && document.activeElement===text) focusWholeCell(td);
  if (focusIndex != null) box.querySelector('[data-image-index="'+focusIndex+'"]')?.focus({preventScroll:true});
}

function refreshCellPictures(cell) {
  for (const [row,shot] of book.rows.entries()) {
    const col = boardCells(shot).indexOf(cell);
    if (col < 0) continue;
    const td = $("grid").tBodies[0].rows[row].cells[col];
    const box = td.querySelector(".inside");
    if (!box) return;
    renderCellPictures(cell,td,box);
    refreshCellTools();
    paintStarterHints();
    return;
  }
}

function cellView(cell, column, shot, td) {
  td.tabIndex = 0;
  td.classList.toggle("selected", selected === cell);
  td.classList.toggle("locked", cell.locked);
  let shiftPicked=false;
  td.onpointerdown = event => {
    shiftPicked=false;
    if (event.button===2 && multiSelectionAt(event.target)) return;
    if (pickedRows.size || pickedColumns.size) { clearBoardSelection(); paintBoardSelection(); }
    const picture=event.target.closest(".pic,.candidateTile");
    const toggle=event.ctrlKey || event.metaKey;
    if (event.button===0 && (event.shiftKey || toggle) &&
        !(event.target.closest("button") && !picture) && !event.target.closest(".rowHandle,.colHandle")) {
      event.preventDefault();
      shiftPicked=true;
      if(picture && event.target!==picture)togglePicture(picture,event);
      else togglePickedCell(cell,td,event.shiftKey,toggle);
      return;
    }
    select(cell, td);
  };
  td.addEventListener("click",event=>{
    if(shiftPicked){event.preventDefault();event.stopImmediatePropagation();shiftPicked=false;}
  },true);
  td.addEventListener("focusin", e => {
    if(e.target.closest(".insertShot,.pickRow,.rowFold"))return;
    select(cell,td,e.target===td && cell===selected);
    const tile=e.target.closest(".candidateTile,.pic");
    if(candidateSelection && (!tile || !candidateSelection.images.has(cell.images[Number(tile.dataset.imageIndex)]))) {
      clearCandidateSelection();refreshCellTools(td);
    }
  });
  bindImageDrop(td, cell, shot, column);

  const box = make("div", "inside");
  const text = make("div","cellText");
  text.tabIndex = -1;
  text.setAttribute("aria-label", shot.name+" "+column.name);
  text.setAttribute("role","textbox");
  text.setAttribute("aria-multiline","true");
  text.setAttribute("aria-readonly",String(cell.locked));
  text.contentEditable = String(!cell.locked);
  renderCellText(text,cellTextRuns(cell));
  text.title = (cell.locked ? "已定稿 · 双击选择文字" : "拖动框选单元格，双击编辑文字")+" · Shift 连选，Ctrl 加选或取消";
  text.ondrop = event => { if (!event.dataTransfer.types.includes("Files")) event.preventDefault(); };
  td.addEventListener("contextmenu",event=>{
    if (!text.hidden || cell.locked || event.target.closest("input,.rowFold,.insertShot,.pickRow,.rowHandle,.colHandle")) return;
    event.preventDefault();
    event.stopPropagation();
    const image=pictureAt(event.target)?.image;
    const addText=()=>{
      if (!td.isConnected || cell.locked || !text.hidden) return;
      select(cell,td);
      clearCandidateSelection();
      setImageOnly(box,false);
      text.replaceChildren();
      text.focus({preventScroll:true});
      text.scrollIntoView({block:"nearest",inline:"nearest"});
    };
    popover(td,[{label:"添加文字",fn:addText},...(image ? pictureMenuItems(image) : [])],
      {x:event.clientX,y:event.clientY});
  },true);
  function collapseEmptyNote() {
    if (!cell.images.length || cell.text.trim() || text.hidden) return;
    setImageOnly(box,true);
    if (document.activeElement===text) focusWholeCell(td);
  }
  text.onblur=collapseEmptyNote;
  td.addEventListener("mousedown", event => {
    if (shiftPicked || event.button !== 0) return;
    const field = event.target.closest(".cellText, .rowtag input");
    if (!field && event.target !== td && event.target !== box && !event.target.matches(".candidateGallery")) return;
    if(field===text && (document.activeElement===text || event.detail===2) && startCellTextDrag(event,text))return;
    if (field && document.activeElement === field) return;
    if (event.detail === 2 && (field || !text.hidden)) {
      // Focus before the browser selects the word under the second press.
      (field || text).focus({preventScroll:true});
      if (!field) event.preventDefault();
      return;
    }
    event.preventDefault();
    focusWholeCell(td);
  });
  text.oninput = event => {
    if (cell.locked) return;
    const hadText=!!cell.text.trim();
    storeCellText(cell,text);
    if (selected === cell) $("cellLock").disabled = !cell.text.trim() && !cell.images.length && cell !== shot.shotCell;
    changed(event.inputType?.startsWith("format") ? undefined : text);
    if (!event.isComposing && (hadText || event.inputType?.startsWith("delete"))) collapseEmptyNote();
  };
  box.append(text);
  renderCellPictures(cell,td,box);
  td.append(box);
}
function draw() {
  gallerySizes.disconnect();
  clearPickedCells();
  showVersionNames();
  if (ensureBoardLayout(book)) changed();
  closePop();
  const grid = $("grid"), columns = boardColumns(book);
  const scroller = $("boardScroll"), keep = [scroller.scrollLeft, scroller.scrollTop];
  clearCandidateSelection();
  grid.replaceChildren();
  const sizes = make("colgroup");
  for (const column of columns) {
    const col = make("col");
    col.style.width = boardLength(visibleColumnWidth(column));
    sizes.append(col);
  }
  grid.append(sizes);
  const sizeTable = () => { grid.style.width = boardLength(columns.reduce((sum,c) => sum+visibleColumnWidth(c),0)); };
  sizeTable();

  function attachEdge(container, index, side) {
    const column = columns[index];
    if (column.collapsed) return;
    const handle = make("span", "colHandle " + side);
    handle.title = "拖动调整「" + column.name + "」列宽";
    container.append(handle);
    resized(handle, "x", () => column.width, 100, width => {
      column.width = width;
      sizes.children[index].style.width = boardLength(width);
      sizeTable();
    });
  }
  function addEdges(container, index) {
    if (index > 0) attachEdge(container,index-1,"left");
    attachEdge(container,index,"right");
  }

  const header = grid.createTHead().insertRow();
  columns.forEach((column,index) => {
    const th = make("th");
    header.append(th);
    th.append(boardFoldButton(column,"column"));
    if (index < columns.length-1) {
      // 表头比 book.cols 多一列固定镜号，当前表头的下标即右侧的插入位置。
      const insert = make("button","insertColumn");
      insert.append(icon("plus"));
      insert.title = "在「"+column.name+"」与「"+columns[index+1].name+"」之间插入一列";
      insert.setAttribute("aria-label",insert.title);
      insert.onmousedown = event => event.preventDefault();
      insert.onclick = () => run(()=>{
        grid.querySelector(".colRename")?.blur();
        quickInsertColumn(index);
      });
      th.append(insert);
    }
    if (column.collapsed) {
      th.className = "foldedColumn";
      return;
    }
    const name = make("span","colName",column.name);
    bindColumnHeader(th, name, column);
    name.ondblclick = () => renameColumn(column,th);
    const more = make("button","colMenu quiet iconOnly");
    more.setAttribute("aria-label",column.name + " 列菜单");
    more.append(icon("more"));
    more.onclick = () => {
      const items = [{label:"改名", fn:() => renameColumn(column,th)}];
      items.push({label:"收起本列", fn:() => toggleBoardFold(column,"column")});
      items.push({label:"导出本列素材", fn:() => exportColumnAssets([column])});
      if (index > 0) items.push({label:"删除这一列", danger:true, disabled:book.cols.length < 2, fn:() => deleteColumn(column)});
      popover(more,items);
    };
    th.append(name,more);
    // 表体边缘留给整格点击和框选，表头的分隔线用于调列宽。
    addEdges(th,index);
  });
  const body = grid.createTBody();
  let locked = 0;
  for (const shot of book.rows) {
    const tr = body.insertRow();
    tr.style.setProperty("--shot-height",boardLength(shot.height));
    if (shot.collapsed) {
      tr.className = "foldedRow";
      tr.onclick = () => toggleBoardFold(shot,"row");
    } else tr.style.height = "var(--shot-height)";
    boardCells(shot).forEach((cell,index) => {
      const td = tr.insertCell();
      if (cell.locked) locked++;
      if (index === 0) td.append(boardFoldButton(shot,"row"));
      if (columns[index].collapsed) td.classList.add("foldedColumn");
      if (shot.collapsed) return;
      if (columns[index].collapsed) {
        td.title = "展开列 · "+columns[index].name;
        td.onclick = () => toggleBoardFold(columns[index],"column");
        return;
      }
      cellView(cell,columns[index],shot,td);
      if (index === 0) {
        td.classList.add("rowtag");
        addShotControls(td, shot);
        const name = make("input");
        name.title = "单击选中镜号格，双击选择镜号文字";
        name.value = shot.name;
        name.readOnly = cell.locked;
        name.setAttribute("aria-label","镜号");
        name.onchange = () => {
          shot.name = name.value.trim() || shot.name;
          name.value = shot.name;
          const fold = td.querySelector(".rowFold");
          fold.title = "收起行 · "+shot.name;
          fold.setAttribute("aria-label",fold.title);
          changed();
        };
        td.querySelector(".inside").prepend(name);
        const heightHandle = make("span","rowHandle");
        heightHandle.title = "拖动调整行高";
        td.append(heightHandle);
        resized(heightHandle,"y",() => shot.height,120,height => {
          shot.height = height;
          tr.style.setProperty("--shot-height",boardLength(height));
        });
      }
    });
  }
  for (const col of pickedColumns) if (!columns.includes(col)) pickedColumns.delete(col);
  for (const shot of pickedRows) if (!book.rows.includes(shot)) pickedRows.delete(shot);
  paintBoardSelection();
  paintStarterHints();
  scroller.scrollTo(keep[0],keep[1]);
  refreshCellTools();
  $("stats").textContent = book.rows.length + " 个镜头" + (locked ? " · " + locked + " 格定稿" : "");
}
$("boardSizes").onclick = openBoardSizes;
$("addRow").onclick = () => insertBoardShot(book.rows.length);
$("addCol").onclick = () => {
  const name = make("input");
  const add = button("添加", () => {
    const title = name.value.trim();
    if (!title) { name.focus(); throw Error("请输入列名。"); }
    insertBoardColumn(book.cols.length,title);
    $("dialog").close();
    $("boardScroll").scrollLeft = $("boardScroll").scrollWidth;
  }, "primary");
  name.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      add.click();
    }
  };
  modal("添加一列", field("列名",name), add);
  name.focus();
};

/* ---------- 导出 ---------- */
const safe=s=>s.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").slice(0,100)||"未命名";
function exportName(label, extension, {wholeProject=false}={}) {
  const modified = new Date(book.modifiedAt);
  const month = String(modified.getMonth()+1).padStart(2,"0");
  const day = String(modified.getDate()).padStart(2,"0");
  const parts=[safe(book.name)];
  if (!wholeProject) parts.push(safe(activeItem(versionList(book,"board")).name));
  return [...parts,label,month+"."+day].join("_")+"."+extension;
}
function flatColumnImageName(row,shot,index,image) {
  const suffix = /\.[a-z0-9]{1,8}$/i;
  const fullName = originalName(image);
  const originalExt = fullName.match(suffix)?.[0] || "";
  const ext = originalExt || originalPath(image).match(suffix)?.[0] || "";
  const stem = originalExt ? fullName.slice(0,-originalExt.length) : fullName;
  const number = String(row+1).padStart(Math.max(2,String(book.rows.length).length),"0");
  const version = String(index+1).padStart(2,"0");
  const description = number+"_V"+version+"_"+safe(shot.name)+"_"+safe(stem);
  const encoder = new TextEncoder();
  let name="", bytes=ext.length;
  for (const ch of description) {
    bytes+=encoder.encode(ch).length;
    if(bytes>255) break;
    name+=ch;
  }
  return name.replace(/[. ]+$/,"")+ext;
}

async function boardAssetEntries(scope) {
  const flat = scope.length === 1;
  const columns = boardColumns(book), entries = [];
  for (const [row,shot] of book.rows.entries()) {
    const shotFolder = (row+1)+"_"+safe(shot.name).replace(/[. ]+$/,"");
    for (const [col,cell] of boardCells(shot).entries()) {
      const column = columns[col];
      if (!scope.includes(column)) continue;
      const folder = shotFolder+"/"+col+"_"+safe(column.name).replace(/[. ]+$/,"");
      if (!flat && cell.text.trim()) entries.push([folder+"/说明.txt",new Blob(["\uFEFF",cell.text],{type:"text/plain;charset=utf-8"})]);
      for (const [index,image] of cell.images.entries()) {
        const fullName = originalName(image), ext = fullName.match(/\.[a-z0-9]{1,8}$/i)?.[0] || "";
        const stem = ext ? fullName.slice(0,-ext.length) : fullName;
        const filename = "V"+(index+1)+"_"+(ext ? safe(stem)+ext : safe(stem).replace(/[. ]+$/,""));
        const path = flat ? flatColumnImageName(row,shot,index,image) : folder+"/"+filename;
        try { entries.push([path,await originalOf(image)]); }
        catch (error) { throw Error("读取「"+shot.name+" · "+column.name+" · "+image.name+"」失败。"+error.message); }
      }
    }
  }
  return entries;
}
function exportColumnAssets(columns) {
  const indexes = columns.map(column => boardColumns(book).indexOf(column));
  const hasAssets = book.rows.some(shot => {
    const cells = boardCells(shot);
    return indexes.some(i => cells[i]?.images.length || (columns.length>1 && cells[i]?.text.trim()));
  });
  if (!hasAssets) return message(columns.length===1 ? "本列还没有图片。" : "所选列还没有图片或文字。");
  const label = columns.length === 1 ? safe(columns[0].name).slice(0,32)+"_列素材" : "所选"+columns.length+"列素材";
  return exportZipArchive("导出所选列素材",exportName(label,"zip"),null,
    () => boardAssetEntries(columns),"已导出所选列的素材。");
}
function groups(items,size,limit){const result=[];let group=[],sum=0;for(const item of items){const n=size(item);if(sum+n>limit&&group.length){result.push(group);group=[];sum=0;}group.push(item);sum+=n;}if(group.length)result.push(group);return result;}
function lines(ctx,text,width){const out=[];for(const para of text.split("\n")){let line="";for(const char of para){if(line&&ctx.measureText(line+char).width>width){out.push(line);line="";}line+=char;}out.push(line);}return out;}
const exportGap = 6;
const exportRowLimit = 4000;

function screenshotCell(ctx, cell, width) {
  const blocks = [];
  const perBand = cell.galleryExpanded ? 1 : Math.max(1,Math.min(cell.images.length,
    Math.floor((width + exportGap) / (132 + exportGap))));
  const tileWidth = (width - (perBand-1)*exportGap) / perBand;
  const photoHeight = Math.max(48,Math.min(225,Math.round(tileWidth*0.625)));
  for (let first=0; first<cell.images.length; first+=perBand) {
    const tiles = cell.images.slice(first,first+perBand).map((image,j) => {
      const index = first+j, picked = index===cell.pick;
      const caption = "V"+(index+1)+(picked ? (cell.locked ? " · 定稿" : " · 当前") : "");
      return {image,caption,picked,marks:layoutImageMarks(ctx,image,tileWidth)};
    });
    const height = photoHeight+24+Math.max(...tiles.map(t=>t.marks.height))+exportGap;
    blocks.push({tiles,tileWidth,photoHeight,height});
  }
  if (cell.text) {
    for (const line of wrapCellText(ctx,cell,width)) blocks.push(line);
  }
  if (cell.locked && !cell.images.length) blocks.push({text:"✓ 已定稿",locked:true,height:23});
  return blocks;
}

function screenshotRows(ctx, columns, shots) {
  const rows = [];
  for (const shot of shots) {
    // Split unusually tall galleries between bands, and repeat the shot number on each continuation.
    const headingHeight = 24;
    const capacity = exportRowLimit-24-headingHeight;
    const pieces = columns.map(({column,index}) => {
      const cell = index===-1 ? shot.shotCell : shot.cells[index];
      return groups(screenshotCell(ctx,cell,column.width-24),block=>block.height,capacity);
    });
    const count = Math.max(1,...pieces.map(p=>p.length));
    for (let i=0;i<count;i++) {
      const cells = pieces.map(p=>p[i] || []);
      const heights = cells.map((blocks,j)=>blocks.reduce((h,b)=>h+b.height,j===0 ? headingHeight : 0));
      rows.push({shotName:shot.name+(i ? "（续）" : ""),cells,
        height:Math.max(i ? 0 : shot.height,24+Math.max(...heights))});
    }
  }
  return rows;
}

async function paintScreenshotBand(ctx, band, left, top) {
  const {tileWidth,photoHeight} = band;
  for (const [i,tile] of band.tiles.entries()) {
    const x = left+i*(tileWidth+exportGap);
    const img = new Image();
    try {
      img.src = await url(tile.image);
      await img.decode();
    } catch { throw Error("无法导出 "+tile.caption+"「"+tile.image.name+"」，请检查素材是否可读取。"); }
    const scale = Math.min(tileWidth/img.naturalWidth,photoHeight/img.naturalHeight);
    const w=img.naturalWidth*scale, h=img.naturalHeight*scale;
    ctx.fillStyle="#f3f3f1";
    ctx.fillRect(x,top,tileWidth,photoHeight);
    ctx.drawImage(img,x+(tileWidth-w)/2,top+(photoHeight-h)/2,w,h);
    if (tile.picked) {
      ctx.strokeStyle="#333331";
      ctx.strokeRect(x+0.5,top+0.5,tileWidth-1,photoHeight-1);
    }
    ctx.font=(tile.picked ? "bold " : "")+"13px Microsoft YaHei, sans-serif";
    ctx.fillStyle=tile.picked ? "#21211f" : "#565652";
    ctx.fillText(tile.caption,x,top+photoHeight+16,tileWidth);
    paintImageMarks(ctx,tile.marks,x,top+photoHeight+24);
  }
}

async function paintScreenshotPage(canvas, columns, rows, long) {
  const width=columns.reduce((sum,c)=>sum+c.column.width,0), height=98+rows.reduce((sum,r)=>sum+r.height,0);
  const scale=exportScale(width,height,long);
  canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
  const ctx=canvas.getContext("2d");
  ctx.scale(scale,scale);
  ctx.fillStyle="white"; ctx.fillRect(0,0,width,height);
  ctx.fillStyle="#111111"; ctx.font="bold 24px Microsoft YaHei, sans-serif";
  ctx.fillText(book.name+" · "+activeItem(versionList(book,"board")).name,14,37,width-28);
  ctx.fillStyle="#f1f1ef"; ctx.fillRect(0,56,width,42);
  ctx.fillStyle="#444441"; ctx.font="bold 16px Microsoft YaHei, sans-serif";
  let x=0;
  for (const {column} of columns) {
    ctx.fillText(column.name,x+12,83,column.width-24);
    x+=column.width;
  }
  let y=98;
  for (const row of rows) {
    x=0;
    for (const [j,blocks] of row.cells.entries()) {
      const width=columns[j].column.width;
      ctx.strokeStyle="#dcdcd8"; ctx.strokeRect(x,y,width,row.height);
      let top=y+12;
      if (j===0) {
        ctx.fillStyle="#21211f"; ctx.font="bold 16px Microsoft YaHei, sans-serif";
        ctx.fillText(row.shotName,x+12,top+16,width-24);
        top+=24;
      }
      for (const block of blocks) {
        if (block.tiles) await paintScreenshotBand(ctx,block,x+12,top);
        else if (block.parts) paintCellText(ctx,block.parts,x+12,top+16);
        else {
          ctx.fillStyle=block.locked ? "#1f7a4d" : "#2b2b29";
          ctx.font="16px Microsoft YaHei, sans-serif";
          ctx.fillText(block.text,x+12,top+16,width-24);
        }
        top+=block.height;
      }
      x+=width;
    }
    y+=row.height;
  }
  return exportPng(canvas,long);
}

async function screenshots(long=false, skipCollapsed=false) {
  if (!book.rows.length) throw Error("当前分镜表还没有镜头。");
  const shots = skipCollapsed ? book.rows.filter(shot => !shot.collapsed) : book.rows;
  if (!shots.length) throw Error("全部镜头都已折叠。请展开镜头或取消勾选「跳过已折叠镜头」。");
  const out=[], canvas=document.createElement("canvas");
  const columns=book.cols.map((column,index)=>({column,index}));
  for (const group of groups(columns,c=>c.column.width,long ? Infinity : 3200)) {
    const pageColumns=[{column:book.shotColumn,index:-1},...group];
    const ctx=canvas.getContext("2d");
    ctx.font="16px Microsoft YaHei, sans-serif";
    for (const rows of groups(screenshotRows(ctx,pageColumns,shots),r=>r.height,long ? Infinity : exportRowLimit)) {
      const blob=await paintScreenshotPage(canvas,pageColumns,rows,long);
      out.push([exportName("分镜_"+(out.length+1),"png"),blob]);
    }
  }
  if (out.length===1) download(out[0][1],exportName("分镜","png"));
  else download(await zip(out),exportName("分镜图","zip"));
}
