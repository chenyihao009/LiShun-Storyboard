"use strict";

// 多选以后能做的事：右键菜单、两种复制、一起评分、一起删除。
// 规则只有一条：选中了什么，操作就对着什么。
// 选的是图片，Ctrl+C 分别复制；选的是格子，Ctrl+C 复制成一张图。Ctrl+Shift+C 换成另一种。
// 唯一的例外：竖着选一列纯文字，Ctrl+C 仍然复制文字，可以直接粘进表格和聊天框。

/* ---------- 现在选中了什么 ---------- */
// 分镜表里某个元素对应的那张图。点在图片框的留白上算点格子，返回 undefined。
function pictureAt(target) {
  const frame=target.closest?.("#grid tbody .candidateTile,#grid tbody .pic");
  if(!frame || frame===target)return;
  return boardPictures().find(entry=>entry.frame===frame);
}
function multiSelectionAt(target) {
  const td=target.closest?.("#grid tbody td");
  if(!td)return null;
  if(pickedCells.size>1)return pickedCells.has(cellAt(td)) ? "cells" : null;
  if(candidateSelection?.images.size>1)return candidateSelection.images.has(pictureAt(target)?.image) ? "pictures" : null;
  return null;
}
// 都按分镜表从上到下、从左到右的顺序返回。
function chosenPictures() {
  const images=candidateSelection?.images;
  return images ? boardPictures().filter(entry=>images.has(entry.image)) : [];
}
function chosenCells() {
  return [...pickedCells].map(([cell,td])=>({cell,td,r:td.parentElement.sectionRowIndex,k:td.cellIndex}))
    .sort((a,b)=>a.r-b.r || a.k-b.k);
}
const adoptedPictures=cells=>cells.map(({cell})=>cell.images[cell.pick]).filter(Boolean);

// 多选格子时 Ctrl+C 得到什么。工具条、菜单、说明面板都问它，写法才不会对不上。
function cellCopyForm(cells=chosenCells()) {
  return cells.every(({cell,k})=>k===cells[0].k && !cell.images.length) ? "text" : "composite";
}

// 改完内容会重画表格，画好后把刚才的多选接回来。
function reselectPictures(images) {
  const keep=new Set(images), entries=boardPictures().filter(entry=>keep.has(entry.image));
  if(entries.length)selectPictures(entries);
}
function reselectCells(cells) {
  const keep=new Set(cells);
  for(const td of $("grid").querySelectorAll("tbody td")) {
    const cell=cellAt(td);
    if(keep.has(cell))pickedCells.set(cell,td);
  }
  const last=[...pickedCells].at(-1);
  if(last)finishCellSelection(last,last[1]);
}

/* ---------- 右键菜单 ---------- */
function pictureGroupMenu(images) {
  const n=images.length, free=chosenPictures().filter(entry=>!entry.cell.locked).length;
  const clips=images.some(({image})=>image.video), unit=clips ? " 个" : " 张";
  return [
    {info:"已选 "+pictureCount(images.map(({image})=>image))},
    {label:"分别复制 "+n+unit,key:"Ctrl + C",main:true,fn:()=>copySelectionAs("separate")},
    {label:"拼成一张图复制",key:"Ctrl + Shift + C",fn:()=>copySelectionAs("composite")},
    {line:true},
    {label:"导出这 "+n+(clips ? " 个原文件" : " 张原图"),fn:exportChosen},
    {label:"评分与标签…",fn:markSelectedPictures,disabled:!free},
    {line:true},
    {label:"删除 "+n+unit,key:"Delete",danger:true,fn:deleteSelectedPictures,disabled:!free}
  ];
}
function cellGroupMenu(cells) {
  const pictures=adoptedPictures(cells).length, unlock=cells.every(({cell})=>cell.locked);
  const usual="Ctrl + C", other="Ctrl + Shift + C", textFirst=cellCopyForm(cells)==="text";
  const text={label:textFirst ? "复制文字" : "只复制文字",fn:()=>copySelectionAs("text"),disabled:!cells.some(({cell})=>cell.text.trim())};
  const onePicture={label:"复制成一张图",fn:()=>copySelectionAs("composite")};
  const copies=textFirst ? [{...text,key:usual,main:true},{...onePicture,key:other}] : [
    {...onePicture,key:usual,main:true},
    {label:"分别复制里面的图片",key:other,fn:()=>copySelectionAs("separate"),disabled:!pictures},text];
  return [
    {info:"已选 "+cells.length+" 格"},
    ...copies,
    {line:true},
    {label:"导出这些格的原图",fn:exportChosen,disabled:!pictures},
    {label:"这 "+cells.length+" 格都"+(unlock ? "解锁" : "定稿"),fn:()=>lockSelectedCells(!unlock)},
    {line:true},
    {label:"清空内容",key:"Delete",danger:true,fn:clearSelectedCells,disabled:unlock}
  ];
}
$("grid").addEventListener("contextmenu",event=>{
  const kind=multiSelectionAt(event.target), hit=!kind && pictureAt(event.target);
  if(hit) {
    // 右键点在没选中的图上：先只选中它，「采用」哪一张不变。之后走原来的单张菜单。
    if(candidateSelection?.images.size!==1 || !candidateSelection.images.has(hit.image))selectPictures([hit]);
    return;
  }
  if(!kind)return;
  event.preventDefault();
  event.stopPropagation();
  const items=kind==="cells" ? cellGroupMenu(chosenCells()) : pictureGroupMenu(chosenPictures());
  popover(event.target.closest("td"),items,{x:event.clientX,y:event.clientY});
  // 菜单写着「删除 2 张」，就只能对着这 2 张。点别处改了选区，菜单马上收起。
  popFollowsSelection=true;
},true);
// 右键按下时不移动焦点，否则多选会散掉。
$("grid").addEventListener("mousedown",event=>{
  if(event.button===2 && multiSelectionAt(event.target))event.preventDefault();
},true);

/* ---------- 复制 ---------- */
let copyForm=null;
function takeCopyForm(){const form=copyForm;copyForm=null;return form;}
function copySelectionAs(form) {
  copyForm=form;
  const sent=document.execCommand("copy");
  copyForm=null;
  if(!sent)message("请按 Ctrl+C 复制选区");
}
// 菜单还开着时直接按它写的快捷键，也照样有效。
document.addEventListener("keydown",event=>{
  if(!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || event.key.toLowerCase()!=="c")return;
  const multi=pickedCells.size>1 || candidateSelection?.images.size>1;
  if($("dialog").open)return;
  if(multi && popAnchor)closePop();
  if(!event.shiftKey || !shortcutCell(event.target) || editingText(event.target))return;
  event.preventDefault();
  // 只选了一项时没有第二种复制法，和 Ctrl+C 一样；不接住的话 Chrome 会弹出开发者工具。
  if(!event.repeat)copySelectionAs(!multi ? null : pickedCells.size>1 && cellCopyForm()==="composite" ? "separate" : "composite");
},true);

const projectKey=()=>book.workingCopyId || book.id;
function clipboardMarker(name,value,text="") {
  const marker=make("span","",text);
  marker.dataset[name]=JSON.stringify(value);
  return marker;
}
// 由 copy 事件调用。处理了多选就返回 true。
function copyMultiSelection(event,form,gen) {
  if(pickedCells.size>1) {
    event.preventDefault();
    const cells=chosenCells();
    form ||= cellCopyForm(cells);
    if(form==="text")copyCellsText(event.clipboardData,cells);
    else if(form==="separate")copySeparately(event.clipboardData,adoptedPictures(cells),gen);
    else copyCellsAsOne(cells,gen);
    return true;
  }
  if(candidateSelection?.images.size>1) {
    event.preventDefault();
    const images=chosenPictures().map(entry=>entry.image);
    if(form==="composite")copyPicturesAsOne(images,gen);
    else copySeparately(event.clipboardData,images,gen);
    return true;
  }
  return false;
}
// 复制的格子带着各自的相对位置，贴回分镜表时还是一格对一格。
function cellGroup(cells,withPictures=true) {
  const top=cells[0].r, left=Math.min(...cells.map(c=>c.k));
  return {project:projectKey(),cells:cells.map(({cell,r,k})=>({r:r-top,k:k-left,text:cell.text,textRuns:cell.textRuns,
    images:withPictures ? cell.images : [],pick:withPictures ? cell.pick : 0}))};
}
function copyCellsText(data,cells) {
  const group=cellGroup(cells,false), rows=[];
  for(const c of group.cells)(rows[c.r] ||= [])[c.k]=c.text;
  const plain=Array.from(rows,row=>Array.from(row || [],text=>text ?? "").join("\t")).join("\n");
  data.setData("text/plain",plain);
  data.setData("text/html",clipboardMarker("lishunCells",group,plain).outerHTML);
  message("已复制 "+cells.length+" 个单元格");
}
function copySeparately(data,images,gen) {
  if(!images.length)return message("选中的格子没有图片。");
  if(images.length===1)return run(()=>copyPicture(images[0]));
  const marker=clipboardMarker("lishunCandidates",{project:projectKey(),images},images.map(i=>i.name).join("\n"));
  data.setData("text/html",marker.outerHTML);
  data.setData("text/plain",marker.textContent);
  run(()=>copyCellFiles(images,marker.dataset.lishunCandidates,gen));
}
function copyCellsAsOne(cells,gen) {
  const entries=cells.map(({cell,td})=>[cell,td]);
  const marker=clipboardMarker("lishunCells",cellGroup(cells));
  writeOnePicture(()=>selectedGridPng(entries),{name:"分镜选区截图.png",group:marker.dataset.lishunCells,marker},gen,
    "已把 "+cells.length+" 格复制成一张图");
}
function copyPicturesAsOne(images,gen) {
  writeOnePicture(()=>joinedPicturePng(images),{name:"分镜拼图.png",group:"{}"},gen,"已把 "+images.length+" 张拼成一张图复制");
}
// 组件在运行时以文件形式写入剪贴板，资源管理器、聊天软件和 Codex 都能粘贴；这是首选，不要换掉。
// 组件没启动时才由浏览器写一张位图，大多数能粘贴图片的软件仍然可用。
async function copyHelperRunning() {
  try {
    const ep=await localCopyEndpoint();
    // 空请求会被组件以 413 拒绝，不碰剪贴板，只用来确认它还活着。
    const answer=await fetch("http://127.0.0.1:"+ep.port+"/images",{method:"POST",credentials:"omit",redirect:"error",
      headers:{Authorization:"Bearer "+ep.token,"Content-Type":"application/octet-stream"},signal:AbortSignal.timeout(1200)});
    return answer.status===413;
  } catch {return false;}
}
function writeOnePicture(paint,{name,group,marker},gen,success) {
  run(async()=>{
    message("正在合成一张图…");
    // 按下的这一刻就量好位置、认好文件。等组件回应的工夫，用户可能已经改了表格或切换了项目。
    const painting=paint();
    painting.catch(()=>{});
    if(await copyHelperRunning()) {
      const png=await painting;
      if(gen===copyGeneration)await publishClipboardFiles([png],[{name,size:png.size}],group,gen,success);
      return;
    }
    if(gen!==copyGeneration)return;
    if(!navigator.clipboard?.write || !window.ClipboardItem)throw Error("当前浏览器无法复制图片，请用桌面版 Edge 或 Chrome 打开。");
    let failure;
    const png=painting.then(blob=>{
      if(gen!==copyGeneration)throw Error("已有新的复制");
      return blob;
    }).catch(error=>{failure=error;throw error;});
    const html=png.then(blob=>pictureHtmlWith(blob,marker));
    html.catch(()=>{});
    try {
      await navigator.clipboard.write([new ClipboardItem({"image/png":png,"text/html":html})]);
    } catch {
      if(gen!==copyGeneration)return;
      if(failure)throw failure;
      throw Error(document.hasFocus() ? "图片没有写入剪贴板，请检查浏览器的剪贴板权限。" : "没有复制成功。复制时请留在这个窗口，再按一次。");
    }
    if(gen===copyGeneration)message(success);
  });
}
function pictureHtmlWith(blob,marker) {
  return new Promise((ok,fail)=>{
    const reader=new FileReader();
    reader.onerror=()=>fail(reader.error);
    reader.onload=()=>{
      const img=make("img"), box=marker || make("span");
      img.src=reader.result;
      box.append(img);
      ok(new Blob([box.outerHTML],{type:"text/html"}));
    };
    reader.readAsDataURL(blob);
  });
}
// 每一行等高、左右对齐，原图不裁切；最后一行不够时沿用上一行的高度。
function joinedLayout(ratios) {
  const n=ratios.length, across=n<=3 ? n : n===4 ? 2 : Math.min(4,Math.ceil(Math.sqrt(n)));
  const width=across*1280, gap=16, places=[];
  let y=0, last=0;
  for(let first=0;first<n;first+=across) {
    const row=ratios.slice(first,first+across), room=width-gap*(row.length-1);
    let height=room/row.reduce((sum,ratio)=>sum+ratio,0);
    if(row.length<across && last)height=Math.min(height,last);
    let x=0;
    for(const ratio of row){places.push({x,y,w:ratio*height,h:height});x+=ratio*height+gap;}
    y+=height+gap;last=height;
  }
  return {width,height:y-gap,places};
}
async function joinedPicturePng(images) {
  const sources=[], canvas=document.createElement("canvas");
  // 先记住每张图是哪个项目的哪个文件，之后替换图片或切换标签也不会读错。
  images=images.map(image=>({...image}));
  const roots=images.map(image=>mediaRoot(image.path));
  try {
    // 逐张解码，出错时能说清是哪一张。
    for(const [i,image] of images.entries()) {
      const src=URL.createObjectURL(await mediaFileIn(roots[i],image.path)), img=new Image();
      sources.push({src,img});
      img.src=src;
      try {await img.decode();} catch {throw Error("无法读取「"+image.name+"」，请检查项目素材。");}
    }
    const {width,height,places}=joinedLayout(sources.map(({img})=>img.naturalWidth/img.naturalHeight));
    const scale=exportScale(width,height,true), ctx=canvas.getContext("2d");
    canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality="high";
    ctx.scale(scale,scale);
    sources.forEach(({img},i)=>{const {x,y,w,h}=places[i];ctx.drawImage(img,x,y,w,h);});
    return await exportPng(canvas,true);
  } finally {
    canvas.width=canvas.height=1;
    for(const {src} of sources)URL.revokeObjectURL(src);
  }
}

/* ---------- 一起改 ---------- */
const lockedNote=count=>count ? "，"+count+" 格已定稿，没有改动" : "";
function requireIdle() { if(imports)throw Error("请等素材复制完成。"); }

function deleteSelectedPictures() {
  requireIdle();
  const byCell=Map.groupBy(chosenPictures(),entry=>entry.cell);
  let count=0, locked=0;
  const [only]=byCell.keys(), at=only.images.findIndex(image=>candidateSelection.images.has(image));
  for(const [cell,entries] of byCell) {
    if(cell.locked)locked++;
    else count+=removeCellImages(cell,new Set(entries.map(entry=>entry.image)));
  }
  if(!count)throw Error("选中的图片都已定稿，先解锁再删除。");
  changed();draw();
  // 连按两次 Delete 不能把整格清掉：同一格里删，焦点落到剩下的图上；跨格删，就不再选中任何东西。
  if(byCell.size===1) {
    const rest=selectedPlace()?.td.querySelectorAll(".candidateTile, .pic");
    rest?.[Math.min(at,rest.length-1)]?.focus({preventScroll:true});
  } else select(null,null);
  message("已删除 "+count+" 张图片，按 Ctrl+Z 撤销"+lockedNote(locked));
}
function clearSelectedCells() {
  requireIdle();
  const cells=chosenCells().map(entry=>entry.cell), filled=cells.filter(cell=>cell.images.length || cell.text);
  const open=filled.filter(cell=>!cell.locked);
  if(!filled.length)return message("选中的格子没有内容。");
  if(!open.length)throw Error("选中的格子都已定稿，先解锁再清空。");
  for(const cell of open) {
    Object.assign(cell,newCell());
    delete cell.textRuns;
  }
  changed();draw();reselectCells(cells);
  message("已清空 "+open.length+" 格，按 Ctrl+Z 撤销"+lockedNote(filled.length-open.length));
}
function lockSelectedCells(lock) {
  requireIdle();
  const picked=chosenCells(), cells=picked.map(entry=>entry.cell);
  // 空格子没有可定的内容，和单格的「定稿」按钮规则一致；镜号格可以。
  const targets=picked.filter(({cell,k})=>cell.locked!==lock && (!lock || k===0 || cell.text.trim() || cell.images.length));
  if(!targets.length)return message(lock ? "选中的格子没有可定稿的内容。" : "选中的格子没有定稿。");
  for(const {cell} of targets)cell.locked=lock;
  changed();draw();reselectCells(cells);
  message((lock ? "已定稿 " : "已解锁 ")+targets.length+" 格");
}
function markSelectedPictures() {
  const entries=chosenPictures(), images=entries.map(entry=>entry.image);
  const open=entries.filter(entry=>!entry.cell.locked);
  const notes=["共 "+open.length+" 张。未修改的项目保持不变。"];
  if(open.length<entries.length)notes.push("另外 "+(entries.length-open.length)+" 张已定稿，不修改。");
  editManyMarks(open.map(entry=>entry.image),notes.join(""),()=>{
    changed();draw();reselectPictures(images);
  });
}

/* ---------- 空表格里的提示 ---------- */
const boardIsEmpty=()=>book.rows.every(shot=>boardCells(shot).every(cell=>!cell.images.length && !cell.text.trim()));
function paintStarterHints() {
  const grid=$("grid"), old=grid.querySelectorAll(".starterHint");
  if(!book?.rows.length || !boardIsEmpty()){old.forEach(hint=>hint.remove());return;}
  const tr=grid.tBodies[0]?.rows[0];
  if(old.length || !tr || tr.classList.contains("foldedRow"))return;
  let wantsText=true;
  book.cols.forEach((column,i)=>{
    const td=tr.cells[i+1];
    if(!td || column.collapsed || !(column.visual || wantsText))return;
    if(!column.visual)wantsText=false;
    const hint=make("div","starterHint");
    hint.append(icon(column.visual ? "plus" : "pencil"),
      make("span","",column.visual ? "拖入或粘贴图片、视频" : "双击输入文字"));
    td.append(hint);
  });
}
