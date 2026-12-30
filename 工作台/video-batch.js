"use strict";

// 勾选跟随项目标签，不写入项目，也不随播放器切换或备注编辑而重置。
function videoPicks() {
  return activeProjectTab.videoPicks ??= {ids:new Set(),anchor:null};
}

function selectedVideoRecords() {
  const {ids}=videoPicks();
  return videoRecords().filter(record=>ids.has(record.id));
}

function downloadSelectedVideos() {
  const records=selectedVideoRecords();
  if (!records.length) return message("请先勾选要打包的素材。");
  return exportVideoArchive(records,"所选素材_"+records.length+"条",false);
}

function visibleVideoPicks() {
  return [...$("videoList").querySelectorAll(".videoPick")];
}

function syncVideoBatch() {
  const picks=videoPicks(), {ids}=picks;
  const valid=new Set(videoRecords().map(record=>record.id));
  for (const id of ids) if (!valid.has(id)) ids.delete(id);
  if (!valid.has(picks.anchor)) picks.anchor=null;
  $("videoBatch").hidden=!valid.size;
  const boxes=visibleVideoPicks(), all=$("allVideoPicks");
  let checked=0;
  for (const box of boxes) {
    box.checked=ids.has(box.value);
    if (box.checked) checked++;
  }
  all.disabled=!boxes.length;
  all.checked=checked>0 && checked===boxes.length;
  all.indeterminate=checked>0 && checked<boxes.length;
  $("clearVideoPicks").hidden=!ids.size;
  const download=$("downloadVideos");
  download.disabled=!ids.size;
  download.textContent=ids.size ? "打包下载 ("+ids.size+")" : "打包下载";
  const hint=$("videoPickHint");
  hint.hidden=ids.size===checked;
  hint.textContent=hint.hidden ? "" : "含搜索结果外的 "+(ids.size-checked)+" 条素材";
}

function toggleVideoPick(event,id) {
  const picks=videoPicks(), {ids}=picks;
  if (event.shiftKey) {
    const visible=visibleVideoPicks().map(box=>box.value);
    const from=visible.indexOf(picks.anchor ?? currentVideoId), to=visible.indexOf(id);
    if (from>=0 && to>=0) {
      // 搜索中只调整可见项。Ctrl+Shift 在原有勾选上追加一段。
      if (!event.ctrlKey && !event.metaKey) for (const key of visible) ids.delete(key);
      for (const key of visible.slice(Math.min(from,to),Math.max(from,to)+1)) ids.add(key);
      return syncVideoBatch();
    }
  }
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  picks.anchor=id;
  syncVideoBatch();
}

function clickVideoEntry(event,record) {
  if (!videoRecords().includes(record)) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey) return toggleVideoPick(event,record.id);
  videoPicks().anchor=record.id;
  return showVideo(record.id);
}

function videoBatchRow(record,entry) {
  const row=make("div","videoBatchRow"), box=make("input","videoPick");
  box.type="checkbox";
  box.value=record.id;
  box.setAttribute("aria-label","选择素材 "+videoDisplayName(record));
  box.title="勾选素材打包下载，Ctrl 逐条选，Shift 连选";
  box.onclick=event=>toggleVideoPick(event,record.id);
  row.append(box,entry);
  return row;
}

$("allVideoPicks").onchange=event=>{
  const picks=videoPicks();
  for (const box of visibleVideoPicks()) {
    if (event.target.checked) picks.ids.add(box.value);
    else picks.ids.delete(box.value);
  }
  picks.anchor=null;
  syncVideoBatch();
};
$("clearVideoPicks").onclick=()=>{
  const picks=videoPicks();
  picks.ids.clear();
  picks.anchor=null;
  syncVideoBatch();
};
$("downloadVideos").onclick=()=>run(downloadSelectedVideos);
