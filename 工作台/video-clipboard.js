"use strict";

// 「视频」页的 Ctrl+C 和 Ctrl+V。
// 粘贴：在文件夹、微信等软件里复制音视频文件，切回来直接粘贴，结果和拖入一样。
// 复制：放进剪贴板的是原片文件，能粘到文件夹、其他软件，也能粘进分镜表的格子。
// 另带一份只有本软件认识的记录，复制功能没启动、或大文件还没准备好时，软件内仍能粘贴。

const libraryClipboardType = "application/x-lishun-videos+json";
const isLibraryFile = file => /^(audio|video)\//.test(file.type) || !!audioTypeFromName(file.name) || isClipFile(file);
const inLibrary = () => !!book && !projectBusy && !$("videoView").hidden && !$("dialog").open && !$("imageViewer").open;
let menuVideos = null;

// 复制出去的文件名要带后缀，否则别的软件不认。
function libraryFileName(record) {
  const name = record.sourceFileName || record.name;
  return /\.[a-z0-9]{1,8}$/i.test(name) ? name : name+(record.path.match(/\.[a-z0-9]{1,8}$/i)?.[0] || "");
}
// 勾选了就复制勾选的，否则复制正在看的这条。
function videosToCopy() {
  if (menuVideos && !$("pop").hidden && popAnchor?.matches(".videoEntry")) return menuVideos;
  const picked = selectedVideoRecords(), current = currentVideo();
  return picked.length ? picked : current ? [current] : [];
}
function videoCopyItem(record) {
  const picked = selectedVideoRecords();
  const list = picked.length>1 && picked.includes(record) ? picked : [record];
  menuVideos = list;
  return {label:list.length>1 ? "复制选中的 "+list.length+" 个文件" : recordAudioType(record) ? "复制音频" : "复制视频",key:"Ctrl + C",fn:() => {
    menuVideos = list;
    copyingFromMenu = true;
    try { if (!document.execCommand("copy")) message("请按 Ctrl+C 复制。"); }
    finally { copyingFromMenu = false; menuVideos = null; }
  }};
}
let copyingFromMenu = false;

async function copyLibraryFiles(records,gen) {
  const items = records.map(record => ({name:libraryFileName(record),path:record.path,video:{name:libraryFileName(record),path:record.path}}));
  const sources = records.map(record => mediaRoot(record.path));
  const label = items.length>1 ? items.length+" 个文件" : "「"+items[0].name+"」";
  message("正在复制"+(items.length>1 ? " " : "")+label+"…");
  const helper = await clipHelper();
  if (gen!==copyGeneration) return;
  if (helper==="ready") {
    return copyCellFiles(items,JSON.stringify({project:projectKey(),videos:items.map(item => item.path)}),gen,
      {sources,success:"已复制"+(items.length>1 ? " " : "")+label+"，可粘贴到文件夹和其他软件"});
  }
  message("复制功能未启动，目前只能粘贴到分镜表。",true);
  const start = make("a","","启动复制功能");
  start.href = "lishun-copy-images://start";
  start.style.color = "inherit";
  $("notice").append(" ",start);
  clearTimeout(message.t);
}

document.addEventListener("copy",event => {
  if (!inLibrary() || !event.clipboardData) return;
  if (!copyingFromMenu) {
    // 选中了文字时照常复制文字。
    const field = event.target;
    if (!getSelection().isCollapsed || (field.matches?.("input,textarea") && field.selectionStart!==field.selectionEnd)) return;
  }
  const records = copyingFromMenu ? menuVideos : videosToCopy();
  if (!records.length) return;
  event.preventDefault();
  if (!$("pop").hidden) closePop();
  menuVideos = null;
  const gen = copyGeneration;
  event.clipboardData.setData(libraryClipboardType,JSON.stringify({project:projectKey(),
    videos:records.map(record => ({name:libraryFileName(record),path:record.path}))}));
  run(() => copyLibraryFiles(records,gen));
});

async function pasteVideos(files) {
  if (copyingVideos) return message("正在复制上一批视频");
  const fresh = [], known = [];
  message("正在读取 "+files.length+" 个文件…");
  // 列表里已有的不重复存，直接选中它。
  for (const file of files) {
    const record = await sameStoredClip(file);
    if (record) known.push(record);
    else fresh.push(file);
  }
  if (fresh.length) {
    await importVideos(fresh);
    if (known.length) message("已导入 "+fresh.length+" 个文件，另外 "+known.length+" 个已在列表里");
    return;
  }
  await showVideo(known[0].id);
  message(known.length>1 ? "这 "+known.length+" 个文件已在列表里" : "「"+videoDisplayName(known[0])+"」已在列表里");
}

function copiedLibraryVideos(data) {
  try {
    const info = JSON.parse(data.getData(libraryClipboardType));
    const mine = collectProjectMedia(book);
    return info.project===projectKey() && Array.isArray(info.videos)
      ? info.videos.filter(video => typeof video?.name==="string" && mine.has(video.path)) : [];
  } catch { return []; }
}

document.addEventListener("paste",event => {
  const data = event.clipboardData;
  if (!data || !book) return;
  const files = Array.from(data.files);
  if (inLibrary()) {
    const media = files.filter(isLibraryFile);
    if (media.length) {
      // 导入后光标停在备注框里，这时继续粘贴文件也要能导入。
      event.preventDefault();
      if (!$("pop").hidden) closePop();
      return run(() => pasteVideos(media));
    }
    if (event.target.closest?.("input,textarea,select,[contenteditable=true]")) return;
    event.preventDefault();
    // 从格子里复制来的同一条视频：复制功能没启动时剪贴板里是画面，不是原片。
    const info = readPictureInfo(data.getData("text/html"));
    if (info?.video && info.project===projectKey() && validClip(info.video) && collectProjectMedia(book).has(info.video.path)) return run(() => openClipInLibrary({video:info.video}));
    if (copiedLibraryVideos(data).length) return message("复制的视频已在列表里");
    return message("剪贴板里没有视频或音频文件");
  }
  if ($("boardView").hidden || $("dialog").open || editingText(event.target)) return;
  const cell = shortcutCell(event.target);
  if (!cell) {
    if (files.some(isClipFile) && !event.defaultPrevented) { event.preventDefault(); message("先选中一个格子，再按 Ctrl+V"); }
    return;
  }
  if (files.length || pickedCells.size>1) return;
  const videos = copiedLibraryVideos(data);
  if (!videos.length) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const replace = pasteTargetPicture(cell);
  run(async() => {
    const picked = [];
    for (const video of videos) {
      const file = await readMedia(video.path);
      const clip = new File([file],video.name,{type:file.type});
      if (isClipFile(clip)) picked.push(clip);
    }
    if (!picked.length) return message("格子里只能放图片和视频");
    await addImages(cell,picked,null,replace);
  });
},true);
