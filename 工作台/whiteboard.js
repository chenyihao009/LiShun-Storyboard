"use strict";

function pictureInfo(image) {
  const info={name:image.name,rating:imageRating(image),tags:imageTags(image).map(({text,color})=>({text,color}))};
  if (validWhiteboardGeometry(image)) Object.assign(info,{w:image.w,h:image.h,angle:image.angle});
  return info;
}

function readPictureInfo(html) {
  if (!html.includes("data-lishun-picture")) return null;
  const template=document.createElement("template");
  template.innerHTML=html;
  try {
    const info=JSON.parse(template.content.querySelector("[data-lishun-picture]").dataset.lishunPicture);
    if (typeof info.name!=="string" || !info.name.trim()) return null;
    return {...info,rating:imageRating(info),tags:imageTags(info).filter(t=>[...tagCharacters.segment(t.text)].length<=10).map(({text,color})=>({text,color}))};
  } catch { return null; }
}

function pictureHtml(png,metadata,cellSnapshot) {
  return png.then(blob=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{
      const img=document.createElement("img");
      img.src=reader.result;img.alt=metadata.name;
      img.dataset.lishunPicture=JSON.stringify(metadata);
      if (cellSnapshot) img.dataset.lishunCell=cellSnapshot;
      resolve(new Blob([img.outerHTML],{type:"text/html"}));
    };
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  }));
}

async function storePicture(file,info,newFiles) {
  const meta=info?{name:info.name,rating:info.rating,tags:structuredClone(info.tags)}:{name:file.name};
  if (info?.project===(book.workingCopyId || book.id) && validMediaPath(info.path) && info.path.startsWith("assets/") && collectProjectMedia(book).has(info.path)) {
    try {await fileFor({path:info.path});return {...meta,path:info.path};} catch { /* 用剪贴板里的图像重建副本。 */ }
  }
  const ext=file.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] || (file.type==="image/png"?".png":"");
  const name=crypto.randomUUID()+ext;
  newFiles?.push(name);
  await write(assets,name,file);
  return {...meta,path:"assets/"+name};
}

function validWhiteboardGeometry(item) {
  return item && [item.w,item.h,item.angle].every(Number.isFinite) && item.w>0 && item.h>0;
}
function validWhiteboard(items) {
  return items===undefined || (Array.isArray(items) && new Set(items.map(i=>i?.id)).size===items.length &&
    items.every(i=>i && typeof i.id==="string" && typeof i.name==="string" && validMediaPath(i.path) && i.path.startsWith("assets/") &&
      validWhiteboardGeometry(i) && Number.isFinite(i.x) && Number.isFinite(i.y)));
}

const wbView=$("whiteboardView"), wbScroll=$("wbScroll"), wbCanvas=$("wbCanvas");
let wbId=null, wbDrag=null, wbOwner=null;
const wbSelected=()=>(book?.whiteboard || []).find(i=>i.id===wbId);
function wbTarget(event) {
  return book && !wbView.hidden && !projectBusy && !$("dialog").open && !$("imageViewer").open &&
    !event.target.closest?.("input,textarea,[contenteditable=true]");
}
// 画布坐标独立于视口；平移和缩放只改变投影，不修改图片。
let wbCamera={x:0,y:0,zoom:1}, wbPan=null, wbSpace=false;
const wbMinZoom=.05, wbMaxZoom=8;
function wbLocal(e) {
  const r=wbScroll.getBoundingClientRect();
  return {x:(e.clientX-r.left)*wbScroll.clientWidth/r.width,y:(e.clientY-r.top)*wbScroll.clientHeight/r.height};
}
function wbWorld(p) {
  return {x:(p.x-wbCamera.x)/wbCamera.zoom,y:(p.y-wbCamera.y)/wbCamera.zoom};
}
function wbPosition(e) { return wbWorld(wbLocal(e)); }
function wbViewCenter() { return {x:wbScroll.clientWidth/2,y:wbScroll.clientHeight/2}; }
function wbCenter() { return wbWorld(wbViewCenter()); }
function drawWbCamera() {
  const {x,y,zoom}=wbCamera;
  wbCanvas.style.transform="translate("+x+"px,"+y+"px) scale("+zoom+")";
  let grid=18*zoom;
  while(grid<12) grid*=2;
  while(grid>32) grid/=2;
  wbScroll.style.backgroundSize=grid+"px "+grid+"px";
  wbScroll.style.backgroundPosition=(x%grid)+"px "+(y%grid)+"px";
  wbCanvas.style.setProperty("--wb-inv",String(1/zoom));
  $("wbScale").textContent=Math.round(zoom*100)+"%";
  $("wbLess").disabled=zoom<=wbMinZoom;
  $("wbMore").disabled=zoom>=wbMaxZoom;
  queueWbTools();
}
function rememberWbCamera() {
  if (activeProjectTab && wbOwner===root) {
    activeProjectTab.camera={...wbCamera};
    rememberProjectTabs();
  }
}
function zoomWb(value,at=wbViewCenter()) {
  const point=wbWorld(at),zoom=Math.min(wbMaxZoom,Math.max(wbMinZoom,value));
  wbCamera={x:at.x-point.x*zoom,y:at.y-point.y*zoom,zoom};
  drawWbCamera();rememberWbCamera();
}
function fitWb() {
  const items=book?.whiteboard || [];
  if (!items.length) wbCamera={x:0,y:0,zoom:1};
  else {
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for (const item of items) {
      const angle=item.angle*Math.PI/180,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
      const w=(item.w*c+item.h*s)/2,h=(item.w*s+item.h*c)/2;
      left=Math.min(left,item.x-w);right=Math.max(right,item.x+w);
      top=Math.min(top,item.y-h);bottom=Math.max(bottom,item.y+h);
    }
    const center=wbViewCenter();
    const zoom=Math.max(wbMinZoom,Math.min(wbMaxZoom,(wbScroll.clientWidth-64)/(right-left),(wbScroll.clientHeight-80)/(bottom-top)));
    wbCamera={x:center.x-(right+left)*zoom/2,y:center.y-(top+bottom)*zoom/2,zoom};
  }
  drawWbCamera();rememberWbCamera();
}
const wbTools=$("wbTools");
let wbToolsFrame=0;
function queueWbTools() {
  if(!wbToolsFrame) wbToolsFrame=requestAnimationFrame(positionWbTools);
}
// 工具条紧贴所选图片：先放下沿（原来图名的位置），放不下换到上沿，
// 图片比画布还大时停在画布下沿。左右始终留在画布里，并让开旋转、缩放手柄。
let wbToolsSide="below";
function positionWbTools() {
  wbToolsFrame=0;
  const tile=wbCanvas.querySelector(".wbItem.chosen");
  if(!tile || wbView.hidden) {wbTools.hidden=true;return;}
  const view=wbScroll.getBoundingClientRect(), image=tile.getBoundingClientRect();
  if(image.right<=view.left || image.left>=view.right || image.bottom<=view.top || image.top>=view.bottom) {
    wbTools.hidden=true;return;
  }
  wbTools.hidden=false;
  const bar=wbTools.getBoundingClientRect(), gap=7, edge=8;
  const clamp=(value,min,max)=>Math.max(min,Math.min(value,max));
  const x=clamp(image.left,view.left+edge,view.right-bar.width-edge);
  const handles=[...tile.querySelectorAll(".wbHandle")].map(part=>part.getBoundingClientRect())
    .filter(r=>r.right>x-gap && r.left<x+bar.width+gap);
  // 与工具条左右重叠的手柄，要整个让开。
  const below=Math.max(image.bottom,...handles.filter(r=>r.bottom>image.bottom-2).map(r=>r.bottom))+gap;
  const above=Math.min(image.top,...handles.filter(r=>r.top<image.top+2).map(r=>r.top))-gap-bar.height;
  const fitsBelow=below+bar.height<=view.bottom-edge, fitsAbove=above>=view.top+edge;
  // 贴边拖动时不来回跳：已经在上沿的，等下沿多出一截空位再换回去。
  if(wbToolsSide==="above" && fitsAbove && below+bar.height>view.bottom-edge-24) wbToolsSide="above";
  else wbToolsSide=fitsBelow ? "below" : fitsAbove ? "above" : "inside";
  const y=wbToolsSide==="below" ? below : wbToolsSide==="above" ? above : view.bottom-edge-bar.height;
  wbTools.dataset.side=wbToolsSide;
  wbTools.style.left=Math.round((x-view.left)/workspaceZoom)+"px";
  wbTools.style.top=Math.round((y-view.top)/workspaceZoom)+"px";
}
new ResizeObserver(queueWbTools).observe(wbScroll);

function wbSelect(id) {
  wbId=id;
  if (activeProjectTab && wbOwner===root && activeProjectTab.wbSelection!==id) {
    activeProjectTab.wbSelection=id;
    rememberProjectTabs();
  }
  for (const el of wbCanvas.querySelectorAll(".wbItem")) {
    const active=el.dataset.id===id;el.classList.toggle("chosen",active);
    el.setAttribute("aria-pressed",String(active));
  }
  $("wbRenameName").textContent=wbSelected()?.name || "";
  if(!id) wbTools.hidden=true;
  queueWbTools();
}
function fitItem(el,item) {
  Object.assign(el.style,{left:item.x+"px",top:item.y+"px",width:item.w+"px",height:item.h+"px",transform:"translate(-50%,-50%) rotate("+item.angle+"deg)"});
}
function paintWhiteboard() {
  if (!book || wbView.hidden) return;
  if (wbOwner!==root) {
    wbOwner=root;
    wbId=activeProjectTab?.wbSelection || null;
    wbSpace=false;
    setWbHand(activeProjectTab?.wbHand===true);
    wbToolsSide="below";
    const cam=activeProjectTab?.camera;
    wbCamera=cam && [cam.x,cam.y,cam.zoom].every(Number.isFinite) && cam.zoom>=wbMinZoom && cam.zoom<=wbMaxZoom ? {...cam} : {x:0,y:0,zoom:1};
    drawWbCamera();
  }
  wbCanvas.replaceChildren();
  const items=book.whiteboard || [];
  $("wbEmpty").hidden=!!items.length;
  for (const item of items) {
    const el=make("div","wbItem");el.tabIndex=0;el.dataset.id=item.id;el.setAttribute("role","button");el.setAttribute("aria-label",item.name);
    const img=showImg(item);
    img.oncontextmenu=null;
    const title=make("span","wbName",item.name);title.title=item.name;
    el.append(img,imageMarks(item),title);
    for (const [mode,label] of [["resize","拖动缩放"],["rotate","拖动旋转"]]) {
      const handle=make("button","wbHandle "+mode,mode==="resize"?"↘":"↻");
      handle.dataset.mode=mode;handle.title=label;handle.setAttribute("aria-label",label);el.append(handle);
    }
    el.onfocusin=()=>wbSelect(item.id);
    el.onfocus=()=>wbSelect(item.id);
    el.onpointerdown=e=>startWbDrag(e,el,item);
    el.oncontextmenu=e=>{e.preventDefault();wbSelect(item.id);popover(el,[
      {label:"复制图片",fn:()=>copyPicture(item)},{label:"重命名",fn:wbRename},{label:"评分与标签",fn:wbMarks}
    ],{x:e.clientX,y:e.clientY});};
    el.ondblclick=e=>{if(e.target===title) wbRename();};
    fitItem(el,item);wbCanvas.append(el);
  }
  wbSelect(wbSelected()?.id || null);
}

function startWbDrag(e,el,item) {
  if(e.button!==0 || wbDrag || projectBusy) return;
  e.preventDefault();el.focus({preventScroll:true});wbSelect(item.id);
  const start=wbPosition(e), mode=e.target.dataset.mode || "move";
  const initial={x:item.x,y:item.y,w:item.w,h:item.h,angle:item.angle};
  const a=initial.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const dx=initial.w*c-initial.h*s,dy=initial.w*s+initial.h*c;
  const turn=Math.atan2(start.y-item.y,start.x-item.x);
  let draft={...initial};
  const move=event=>{
    if(event.pointerId!==e.pointerId)return;
    const p=wbPosition(event),mx=p.x-start.x,my=p.y-start.y;
    draft={...initial};
    if(mode==="resize"){
      const minScale=Math.min(1,32/Math.max(initial.w,initial.h));
      const scale=Math.max(minScale,Math.min(8192/Math.max(initial.w,initial.h),1+(mx*dx+my*dy)/(dx*dx+dy*dy)));
      draft.w*=scale;draft.h*=scale;draft.x+=dx*(scale-1)/2;draft.y+=dy*(scale-1)/2;
    } else if(mode==="rotate"){
      const change=(Math.atan2(p.y-item.y,p.x-item.x)-turn)*180/Math.PI;
      draft.angle=Math.round((initial.angle+change)*10)/10;
      if(event.shiftKey) draft.angle=Math.round(draft.angle/15)*15;
    } else {draft.x+=mx;draft.y+=my;}
    fitItem(el,draft);queueWbTools();
  };
  const finish=event=>{
    if(event.pointerId!==e.pointerId)return;
    el.removeEventListener("pointermove",move);el.removeEventListener("pointerup",finish);
    el.removeEventListener("pointercancel",finish);el.removeEventListener("lostpointercapture",finish);wbDrag=null;
    if(event.type==="pointerup" && Object.keys(initial).some(k=>draft[k]!==initial[k])) {
      Object.assign(item,draft);changed();
    } else fitItem(el,item);
    queueWbTools();
  };
  wbDrag=el;el.setPointerCapture(e.pointerId);
  el.addEventListener("pointermove",move);el.addEventListener("pointerup",finish);
  el.addEventListener("pointercancel",finish);el.addEventListener("lostpointercapture",finish);
}
function wbRename() {
  const item=wbSelected();if (!item) return;
  const input=make("input"),form=make("form"),submit=make("button","primary","保存");
  input.value=item.name;submit.type="submit";form.append(field("图片名称",input),submit);
  form.onsubmit=e=>{e.preventDefault();if(!input.value.trim())return input.focus();item.name=input.value.trim();changed();$("dialog").close();paintWhiteboard();};
  modal("重命名图片",form);input.focus();input.select();
}
function wbMarks() {
  const item=wbSelected();
  if(item) editImageMarks({images:book.whiteboard},item,false,paintWhiteboard);
}
function wbRemove() {
  const item=wbSelected();if(!item)return;
  book.whiteboard.splice(book.whiteboard.indexOf(item),1);wbId=null;changed();paintWhiteboard();
}
async function addBoardPictures(files,info,point) {
  if(!files.length)throw Error("剪贴板里没有可粘贴的图片。");
  await projectAction(async()=>{
    const added=[];
    for (const file of files) {
      const src=URL.createObjectURL(file),bitmap=new Image();
      try {bitmap.src=src;await bitmap.decode();} finally {URL.revokeObjectURL(src);}
      const meta=added.length?null:info;
      const scale=Math.min(1,340/bitmap.naturalWidth,280/bitmap.naturalHeight);
      const item={...await storePicture(file,meta),id:crypto.randomUUID(),x:point.x+24*added.length,y:point.y+24*added.length,
        w:bitmap.naturalWidth*scale,h:bitmap.naturalHeight*scale,angle:0};
      if(validWhiteboardGeometry(meta) && Math.max(meta.w,meta.h)<=8192) Object.assign(item,{w:meta.w,h:meta.h,angle:meta.angle});
      added.push(item);
    }
    (book.whiteboard??=[]).push(...added);wbId=added.at(-1).id;changed();paintWhiteboard();await save();
  });
}
function wbPastePoint() {
  const item=wbSelected();
  const start=wbWorld({x:0,y:0}),end=wbWorld({x:wbScroll.clientWidth,y:wbScroll.clientHeight});
  if(item && item.x>=start.x && item.x<=end.x && item.y>=start.y && item.y<=end.y)
    return {x:item.x+32,y:item.y+32};
  return wbCenter();
}
document.addEventListener("paste",e=>{
  if(!wbTarget(e) || !e.clipboardData) return;
  const files=clipboardImages(e.clipboardData),info=readPictureInfo(e.clipboardData.getData("text/html"));
  if(files.length){e.preventDefault();run(()=>addBoardPictures(files,info,wbPastePoint()));}
});
document.addEventListener("copy",e=>{
  if(!wbTarget(e) || !wbSelected())return;
  e.preventDefault();run(()=>copyPicture(wbSelected()));
});
document.addEventListener("keydown",e=>{
  if(!wbTarget(e) || !wbSelected() || wbDrag)return;
  if(e.key==="F2"){e.preventDefault();wbRename();}
  if(e.key==="Delete"){e.preventDefault();wbRemove();}
});
function wbHandMode() { return $("wbHand").getAttribute("aria-pressed")==="true"; }
function setWbHand(on) {
  $("wbHand").setAttribute("aria-pressed",String(on));
  wbScroll.classList.toggle("isHand",on || wbSpace);
}
$("wbHand").onclick=()=>{
  setWbHand(!wbHandMode());
  if (activeProjectTab) activeProjectTab.wbHand=wbHandMode();
  rememberProjectTabs();
};
$("wbLess").onclick=()=>zoomWb(wbCamera.zoom/1.25);
$("wbMore").onclick=()=>zoomWb(wbCamera.zoom*1.25);
$("wbScale").onclick=()=>zoomWb(1);
$("wbFit").onclick=fitWb;
try { if(localStorage.getItem("lishun-wb-navigation")==="trackpad") $("wbDevice").value="trackpad"; } catch {}
$("wbDevice").onchange=()=>{try {localStorage.setItem("lishun-wb-navigation",$("wbDevice").value);} catch {}};
wbScroll.addEventListener("wheel",e=>{
  if (!wbTarget(e)) return;
  e.preventDefault();
  if (wbDrag || wbPan) return;
  const unit=e.deltaMode===1?16:e.deltaMode===2?wbScroll.clientHeight:1;
  if ($("wbDevice").value==="trackpad" && !e.ctrlKey && !e.metaKey) {
    wbCamera.x-=e.deltaX*unit;wbCamera.y-=e.deltaY*unit;drawWbCamera();rememberWbCamera();
  } else {
    const dy=Math.max(-240,Math.min(240,e.deltaY*unit));
    zoomWb(wbCamera.zoom*Math.exp(-dy*(e.ctrlKey ? .01 : .002)),wbLocal(e));
  }
},{passive:false});
document.addEventListener("keydown",e=>{
  if(!wbTarget(e) || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.target.closest("select"))return;
  if(e.code==="Space" && !e.target.closest("button")) { e.preventDefault();wbSpace=true;setWbHand(wbHandMode()); }
  if(e.key.toLowerCase()==="h") setWbHand(true);
  if(e.key.toLowerCase()==="v") setWbHand(false);
});
function releaseWbSpace() {wbSpace=false;setWbHand(wbHandMode());}
document.addEventListener("keyup",e=>{if(e.code==="Space")releaseWbSpace();});
wbScroll.addEventListener("pointerdown",e=>{
  if (wbTools.contains(e.target) || !wbTarget(e) || wbDrag || wbPan) return;
  const tile=e.target.closest(".wbItem");
  if(e.button!==1 && e.button!==2 && !(e.button===0 && (wbSpace || wbHandMode() || !tile)))return;
  e.preventDefault();e.stopPropagation();
  const p=wbLocal(e);
  wbPan={id:e.pointerId,button:e.button,tile,start:p,x:wbCamera.x,y:wbCamera.y,moved:false};
  wbScroll.setPointerCapture(e.pointerId);
},true);
wbScroll.addEventListener("pointermove",e=>{
  if(wbPan?.id!==e.pointerId)return;
  const p=wbLocal(e),dx=p.x-wbPan.start.x,dy=p.y-wbPan.start.y;
  if(!wbPan.moved && Math.hypot(dx,dy)<3)return;
  wbPan.moved=true;wbScroll.classList.add("isPanning");
  wbCamera.x=wbPan.x+dx;wbCamera.y=wbPan.y+dy;drawWbCamera();
});
function finishWbPan(e) {
  if(!wbPan || (e?.pointerId!=null && wbPan.id!==e.pointerId))return;
  const pan=wbPan;wbPan=null;
  if(wbScroll.hasPointerCapture(pan.id))wbScroll.releasePointerCapture(pan.id);
  wbScroll.classList.remove("isPanning");
  if(pan.moved) rememberWbCamera();
  else if(e?.type==="pointerup") {
    if(pan.button===2 && pan.tile) pan.tile.oncontextmenu(e);
    if(pan.button===0 && !pan.tile) {wbSelect(null);wbCanvas.focus({preventScroll:true});}
  }
}
for(const name of ["pointerup","pointercancel","lostpointercapture"])wbScroll.addEventListener(name,finishWbPan);
wbScroll.addEventListener("contextmenu",e=>{e.preventDefault();if(e.pointerType==="mouse" || wbPan)e.stopPropagation();},true);
wbScroll.addEventListener("auxclick",e=>{if(e.button===1)e.preventDefault();});
window.addEventListener("blur",()=>{finishWbPan();releaseWbSpace();});
wbScroll.ondragover=e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();};
wbScroll.ondrop=e=>{e.preventDefault();const files=[...e.dataTransfer.files].filter(f=>f.type.startsWith("image/"));if(files.length)run(()=>addBoardPictures(files,null,wbPosition(e)));};
bindProjectFilePicker($("wbAdd"),$("wbFiles"),files=>addBoardPictures(files,null,wbPastePoint()));
$("wbPaste").onclick=()=>run(async()=>{
  if(!navigator.clipboard?.read)throw Error("请按 Ctrl+V 粘贴图片。");
  const owner=root,point=wbPastePoint(),files=[];let info=null;
  for(const item of await navigator.clipboard.read()){
    const type=item.types.find(t=>t.startsWith("image/"));
    if(item.types.includes("text/html")){
      const html=await (await item.getType("text/html")).text();info??=readPictureInfo(html);
      if(!type){const data=new DataTransfer();data.setData("text/html",html);files.push(...clipboardImages(data));}
    }
    if(type){const blob=await item.getType(type);files.push(new File([blob],"粘贴图片."+type.split("/")[1],{type}));}
  }
  if(root===owner && !wbView.hidden)await addBoardPictures(files,info,point);
});
$("wbCopy").onclick=()=>run(()=>copyPicture(wbSelected()));
$("wbRename").onclick=wbRename;$("wbMarks").onclick=wbMarks;$("wbDelete").onclick=wbRemove;
$("whiteboardTab").onclick=()=>switchView("whiteboard");
