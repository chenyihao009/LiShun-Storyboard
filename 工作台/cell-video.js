"use strict";

// 分镜表格子里的视频。
// 它仍是格子里的一张候选图：path 指向 assets 里的封面，video 记着 videos 里的原片。
// 所以采用、评分、排序、定稿、撤销都沿用图片那一套，旧版软件打开时看到的是封面。
// 原片同时登记在「视频」页，磁盘上只有一份。

const clipExtensions = /\.(?:mp4|mov|m4v|webm|mkv|avi|mpg|mpeg|ogv|wmv|flv|mts|m2ts|3gp|3g2|mxf|vob|m2v)$/i;
const isClipFile = file => file.type.startsWith("video/") || clipExtensions.test(file.name);
const validClip = clip => clip===undefined ||
  (!!clip && typeof clip.name==="string" && validMediaPath(clip.path) && clip.path.startsWith("videos/") &&
    (clip.seconds===undefined || Number.isFinite(clip.seconds)));

/* ---------- 图片和视频共用的几句 ---------- */
// 导出、下载、复制文件时，视频给原片，图片给原图。
const originalName = image => image.video?.name || image.name;
const originalPath = image => image.video?.path || image.path;
const originalOf = image => readMedia(originalPath(image));
const pictureCount = (images,n=images.length) => n+(images.some(image => image.video) ? " 个素材" : " 张图片");
function clipTime(seconds) {
  const s = Math.max(0,Math.floor(seconds || 0));
  return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
}

/* ---------- 放进格子 ---------- */
// 粘贴时文件夹里复制来的视频在 files 里；没有视频就完全走原来的图片规则。
function clipboardMedia(data) {
  const files = Array.from(data.files);
  if (!files.some(isClipFile)) return clipboardImages(data);
  return files.filter(file => isClipFile(file) || file.type.startsWith("image/"));
}

function once(target,done,failed,ms) {
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => finish(reject,Error("timeout")),ms);
    const good = () => finish(resolve), bad = () => finish(reject,Error("media"));
    function finish(fn,value) {
      clearTimeout(timer);
      target.removeEventListener(done,good);
      target.removeEventListener(failed,bad);
      fn(value);
    }
    target.addEventListener(done,good);
    target.addEventListener(failed,bad);
  });
}
const canvasJpeg = canvas => new Promise((resolve,reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("无法生成视频封面。")),"image/jpeg",.9));

// 抽开头的一帧当封面。浏览器解不开的格式也能放进来，封面写文件名。
async function clipPoster(file) {
  const video = make("video"), src = URL.createObjectURL(file), canvas = make("canvas");
  let seconds;
  try {
    video.muted = true;
    video.preload = "auto";
    const ready = once(video,"loadeddata","error",15000);
    video.src = src;
    await ready;
    if (Number.isFinite(video.duration)) seconds = video.duration;
    if (!video.videoWidth) throw Error("no picture");
    const moved = once(video,"seeked","error",15000);
    video.currentTime = Math.min(.1,(seconds || 0)/2);
    await moved;
    const scale = Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
    canvas.width = Math.max(1,Math.round(video.videoWidth*scale));
    canvas.height = Math.max(1,Math.round(video.videoHeight*scale));
    canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);
  } catch {
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#eeeeea"; ctx.fillRect(0,0,1280,720);
    ctx.fillStyle = "#696863"; ctx.textAlign = "center";
    ctx.font = "44px 'Microsoft YaHei',sans-serif";
    ctx.fillText(file.name.length>40 ? file.name.slice(0,38)+"…" : file.name,640,560,1180);
  } finally {
    video.removeAttribute("src"); video.load();
    URL.revokeObjectURL(src);
  }
  return {blob:await canvasJpeg(canvas),seconds};
}

// 同名同大小时再比内容，同一条视频不重复存。
async function sameStoredClip(file) {
  let hash;
  for (const record of videoRecords()) {
    if (record.name!==file.name && record.sourceFileName!==file.name) continue;
    try {
      const stored = await readMedia(record.path);
      if (stored.size!==file.size) continue;
      hash ??= await videoFingerprint(file);
      if (await videoFingerprint(stored)===hash) return record;
    } catch { /* 副本读不到，就重新存一份 */ }
  }
}

// 返回格子用的记录，和「视频」页要不要新登记。写到一半失败时由 addImages 按 staged 清理。
async function storeClip(file,staged) {
  const {blob,seconds} = await clipPoster(file);
  const poster = crypto.randomUUID()+".jpg";
  staged.push([assets,poster]);
  await write(assets,poster,blob);
  let record = await sameStoredClip(file), added;
  if (!record) {
    const dir = await root.getDirectoryHandle("videos",{create:true}), id = crypto.randomUUID();
    const name = id+(file.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] || ".mp4");
    staged.push([dir,name]);
    await write(dir,name,file);
    record = added = {id,name:file.name,path:"videos/"+name,memo:"",marks:[]};
  }
  const video = {path:record.path,name:file.name};
  if (seconds) video.seconds = Math.round(seconds*100)/100;
  return {added,image:{name:file.name.replace(/\.[a-z0-9]{1,8}$/i,"")+".jpg",path:"assets/"+poster,video}};
}

// 从剪贴板认出「同一项目里复制的视频」时，直接接回原片。
function clipFromInfo(info,image) {
  if (!info?.video || image.path!==info.path || !validClip(info.video)) return image;
  if (!collectProjectMedia(book).has(info.video.path)) return image;
  return {...image,video:{...info.video}};
}

/* ---------- 在格子里播放 ---------- */
// 同一时间只播一条。表格重画时，正在播的那条接回新的格子，不会断。
let activeClip = null, clipMuted = false;

function stopClip() {
  const clip = activeClip;
  if (!clip) return;
  activeClip = null;
  clip.video.pause();
  clip.video.removeAttribute("src");
  clip.video.load();
  clip.video.remove();
  if (clip.url) URL.revokeObjectURL(clip.url);
  paintClip(clip.layer,null);
}

function paintClip(layer,video=activeClip?.layer===layer ? activeClip.video : null) {
  const playing = !!video && !video.paused && !video.ended;
  layer.classList.toggle("open",!!video);
  layer.classList.toggle("playing",playing);
  if (!video) return;
  const total = Number.isFinite(video.duration) ? video.duration : 0, now = video.currentTime;
  layer.querySelector(".clipLine").style.setProperty("--played",total ? now/total*100+"%" : "0%");
  layer.querySelector(".clipNow").textContent = clipTime(now);
  layer.querySelector(".clipTotal").textContent = " / "+clipTime(total);
  const toggle = layer.querySelector(".clipToggle"), sound = layer.querySelector(".clipSound");
  if (toggle.dataset.icon!==(playing ? "pause" : "play")) setClipIcon(toggle,playing ? "pause" : "play",playing ? "暂停" : "播放");
  if (sound.dataset.icon!==(video.muted ? "mute" : "sound")) setClipIcon(sound,video.muted ? "mute" : "sound",video.muted ? "打开声音" : "静音");
}
function setClipIcon(el,name,label) {
  el.dataset.icon = name;
  el.title = label;
  el.setAttribute("aria-label",label);
  el.replaceChildren(icon(name));
}

async function playClip(image,layer) {
  if (activeClip?.layer===layer) return toggleClip();
  stopClip();
  const video = make("video"), clip = {image,layer,video,url:"",wanted:true};
  activeClip = clip;
  video.playsInline = true;
  video.muted = clipMuted;
  const paint = () => {
    if (activeClip!==clip) return;
    // 切到别的工作区、收起这一行或关掉窗口以后不再出声。
    if (clip.layer.isConnected && !clip.layer.checkVisibility()) return stopClip();
    paintClip(clip.layer);
  };
  for (const type of ["timeupdate","play","pause","loadedmetadata","durationchange","volumechange"]) video.addEventListener(type,paint);
  video.addEventListener("pause",() => { if (activeClip===clip && !clip.layer.isConnected) stopClip(); });
  video.addEventListener("ended",() => { clip.wanted = false; });
  const failed = () => {
    if (activeClip!==clip) return;
    stopClip();
    message("浏览器无法播放「"+image.video.name+"」。右键可定位原视频。",true);
  };
  video.addEventListener("error",failed);
  // 有的 HEVC 视频只解得出声音，画面是空的，也算放不了。
  video.addEventListener("loadeddata",() => { if (!video.videoWidth) failed(); });
  layer.prepend(video);
  paintClip(layer);
  let file;
  try { file = await originalOf(image); }
  catch (error) {
    if (activeClip!==clip) return;
    stopClip();
    throw Error(error.name==="NotFoundError" ? "找不到「"+image.video.name+"」，请检查项目的 videos 文件夹。" : error.message);
  }
  if (activeClip!==clip) return;
  clip.url = URL.createObjectURL(file);
  video.src = clip.url;
  startClip(clip);
}
function startClip(clip) {
  clip.wanted = true;
  // 播放被重画打断时会抛 AbortError，接回去以后会重新播，不用提示。
  clip.video.play().catch(() => {});
}
function toggleClip() {
  const clip = activeClip;
  if (!clip) return;
  if (clip.video.paused) startClip(clip);
  else { clip.wanted = false; clip.video.pause(); }
}
function remountClip(image,layer) {
  const clip = activeClip;
  if (!clip || clip.image!==image || clip.layer.isConnected || !layer.isConnected) return;
  clip.layer = layer;
  layer.prepend(clip.video);
  paintClip(layer);
  if (clip.wanted) startClip(clip);
}

// 盖在封面上的一层：中间播放键，角上时长，播放时出现控制条。
// 空白处不接鼠标，点画面仍然是点图片：选中、采用、框选、双击比较都不变。
function clipLayer(image) {
  const layer = make("span","clip"), bar = make("span","clipBar clipTools");
  const act = (el,fn) => {
    el.setAttribute("role","button");
    el.onclick = event => { event.stopPropagation(); event.preventDefault(); closePop(); run(fn); };
    return el;
  };
  const big = act(make("span","clipPlay clipTools"),() => playClip(image,layer));
  setClipIcon(big,"play","播放");
  const line = make("span","clipLine"), time = make("span","clipClock");
  time.append(make("span","clipNow","0:00"),make("span","clipTotal"));
  bar.append(act(make("span","clipToggle"),toggleClip),line,time,
    act(make("span","clipSound"),() => { clipMuted = !clipMuted; if (activeClip) activeClip.video.muted = clipMuted; }),
    act(make("span","clipLarge"),() => enlargeClip(image)));
  setClipIcon(bar.querySelector(".clipLarge"),"compare","放大播放");
  line.onpointerdown = event => {
    if (event.button || activeClip?.layer!==layer) return;
    const {video} = activeClip, box = line.getBoundingClientRect();
    const seek = e => { if (Number.isFinite(video.duration)) video.currentTime = Math.max(0,Math.min(1,(e.clientX-box.left)/box.width))*video.duration; };
    line.setPointerCapture(event.pointerId);
    seek(event);
    line.onpointermove = seek;
    line.onlostpointercapture = () => { line.onpointermove = null; };
  };
  for (const tools of [big,bar]) {
    for (const type of ["pointerdown","click","dblclick"]) tools.addEventListener(type,event => event.stopPropagation());
    tools.addEventListener("mousedown",event => {
      if (event.button) return;
      event.stopPropagation();
      event.preventDefault(); // 不抢焦点，选中的格子不变
    });
    tools.addEventListener("contextmenu",event => {
      event.preventDefault();
      popover(layer,pictureMenuItems(image),{x:event.clientX,y:event.clientY});
    });
  }
  layer.append(big);
  if (image.video.seconds) layer.append(make("span","clipLength",clipTime(image.video.seconds)));
  layer.append(bar);
  // 重画是同步完成的，等这一轮结束再看原来的格子还在不在。
  queueMicrotask(() => remountClip(image,layer));
  return layer;
}

// 放大播放：接着格子里的进度，关掉以后停。
function enlargeClip(image) {
  const from = activeClip?.image===image ? activeClip.video.currentTime : 0;
  stopClip();
  const viewer = $("imageViewer"), pane = $("viewerPane"), video = make("video","viewerVideo");
  $("viewerTitle").textContent = image.video.name;
  $("viewerImage").hidden = $("viewerZoom").hidden = true;
  $("viewerClose").textContent = $("dialog").open ? "返回比较" : "关闭";
  $("viewerClose").onclick = () => viewer.close();
  video.controls = true;
  video.playsInline = true;
  video.muted = clipMuted;
  video.setAttribute("controlslist","nodownload");
  pane.append(video);
  let src = "";
  viewer.addEventListener("close",() => {
    clipMuted = video.muted;
    video.pause(); video.removeAttribute("src"); video.load(); video.remove();
    if (src) URL.revokeObjectURL(src);
    $("viewerImage").hidden = $("viewerZoom").hidden = false;
    $("viewerClose").textContent = "返回比较";
  },{once:true});
  viewer.showModal();
  video.focus();
  return originalOf(image).then(file => {
    if (!video.isConnected) return;
    src = URL.createObjectURL(file);
    const failed = () => { video.pause(); $("viewerTitle").textContent = "浏览器无法播放 · "+image.video.name; };
    video.onloadedmetadata = () => { video.currentTime = from; video.play().catch(() => {}); };
    video.onloadeddata = () => { if (!video.videoWidth) failed(); };
    video.onerror = failed;
    video.src = src;
  },error => { viewer.close(); throw error; });
}
$("dialog").addEventListener("close",() => { if (activeClip && $("dialog").contains(activeClip.layer)) stopClip(); });

// 空格：选中视频时播放或暂停。没选中图片、也没在打字时，控制正在播的那条。
document.addEventListener("keydown",event => {
  if (event.key!==" " || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return;
  if (!shortcutCell(event.target) || editingText(event.target) || event.target.closest?.("#cellBar")) return;
  const frame = event.target.closest?.(".candidateTile,.pic");
  const layer = frame ? frame.querySelector(".clip") : activeClip?.layer;
  if (!layer) return;
  event.preventDefault();
  if (event.repeat) return;
  run(() => layer.closest("dialog") ? toggleClip() : playClip(frame ? pictureAt(layer).image : activeClip.image,layer));
});

/* ---------- 右键：定位、视频页、下载 ---------- */
const clipRecord = image => videoRecords().find(record => record.path===image.video.path);
function openClipInLibrary(image) {
  let record = clipRecord(image);
  if (!record) {
    // 从「视频」页删掉过的，重新登记，文件一直都在。
    record = {id:crypto.randomUUID(),name:image.video.name,path:image.video.path,memo:"",marks:[]};
    (book.videos ??= []).push(record);
    changed();
  }
  stopClip();
  currentVideoId = record.id;
  $("videoSearch").value = "";
  return switchView("video");
}
// 图片和视频用同一份菜单，顺序一致；视频只多出播放的几项。
function pictureMenuItems(image) {
  const clip = image.video, td = $("grid").querySelector("td.selected"), cell = selected;
  const mine = !!cell && cell.images.includes(image), locked = !mine || cell.locked;
  const play = () => {
    const tile = td?.isConnected && [...td.querySelectorAll(".candidateTile,.pic")].find(el => cell.images[Number(el.dataset.imageIndex)]===image);
    return tile ? playClip(image,tile.querySelector(".clip")) : enlargeClip(image);
  };
  const files = [
    {label:clip ? "复制视频" : "复制图片",key:"Ctrl + C",fn:() => copyPicture(image)},
    clip ? {label:"定位原视频",fn:() => revealVideoFile(clipRecord(image) || {id:"",name:clip.name,path:clip.path})}
      : {label:"在文件夹中显示",fn:() => revealMediaFile(image)},
    {label:clip ? "下载原文件" : "下载原图",fn:async () => download(await originalOf(image),originalName(image))}
  ];
  // 比较窗口里只放不会改动表格的几项，选用和删除在图下面的按钮上。
  if ($("dialog").open) return clip ? [...files,{line:true},{label:"放大播放",fn:() => enlargeClip(image)}] : files;
  return [
    ...files,
    {line:true},
    ...(clip ? [
      {label:"播放",key:"空格",fn:play},
      {label:"放大播放",fn:() => enlargeClip(image)},
      {label:"在视频页打开",fn:() => openClipInLibrary(image)}
    ] : []),
    {label:"放大、对比",key:"双击",disabled:!mine,fn:() => compare(cell)},
    {line:true},
    {label:"评分与标签…",disabled:locked,fn:() => editImageMarks(cell,image)},
    {label:clip ? "删除视频" : "删除图片",key:"Delete",danger:true,disabled:locked,fn:() => deleteCellImages(cell,[image])}
  ];
}
// 表格里的播放键不接鼠标，点到的仍是画面，所以选中、加选、框选、双击和图片完全一样；
// 只有单击落在播放键的圆里时，顺带开始播放。
$("grid").addEventListener("click",event => {
  if (event.detail!==1 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const frame = event.target.closest(".candidateTile,.pic"), layer = frame?.querySelector(".clip:not(.open)");
  const box = layer?.querySelector(".clipPlay").getBoundingClientRect();
  if (!box || event.target===frame || Math.hypot(event.clientX-(box.left+box.right)/2,event.clientY-(box.top+box.bottom)/2)>box.width/2) return;
  // 小格子里控制条会盖住正中，双击的第二下要留给画面。
  layer.classList.add("fresh");
  setTimeout(() => layer.classList.remove("fresh"),400);
  run(() => playClip(pictureAt(event.target).image,layer));
});

/* ---------- 复制视频文件 ---------- */
// 「理顺分镜.exe」的复制服务会在 clipboard-session.js 里写 video:true，能把视频作为文件放进剪贴板。
// 旧版组件只认图片：软件内粘贴仍是视频，粘到别的软件是封面。
async function clipHelper() {
  try {
    const ep = await localCopyEndpoint();
    return ep.video===true && await copyHelperRunning() ? "ready" : ep.video===true ? "closed" : "old";
  } catch { return "closed"; }
}
async function copyClip(image,{group,snapshot}={}) {
  const gen = ++copyGeneration, name = snapshot ? "单元格" : "视频";
  group ??= JSON.stringify({project:projectKey(),images:[image]});
  // 先认好文件，等组件回应的工夫可能已经切了项目。
  const source = mediaRoot(image.video.path), clip = {...image,video:{...image.video}};
  const helper = await clipHelper();
  if (gen!==copyGeneration) return;
  if (helper==="ready") return copyCellFiles([clip],group,gen,{sources:[source],success:"已复制"+name+"，可粘贴到文件夹和其他软件"});
  await writePictureClipboard(image,snapshot);
  if (gen!==copyGeneration) return;
  message("已复制"+name+"。"+(helper==="old" ? "复制功能是旧版" : "复制功能未启动")+"，粘贴到其他软件时为画面截图。");
  if (helper==="closed") {
    const start = make("a","","启动复制功能");
    start.href = "lishun-copy-images://start";
    start.style.color = "inherit";
    $("notice").append(" ",start);
  }
}
