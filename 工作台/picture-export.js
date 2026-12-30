"use strict";

// Keep smart exports within common upload limits in both dimensions and bytes.
const smartImageBytes = 4 * 1024 * 1024;
function exportScale(width,height,long) {
  const side=long ? 16000 : 4096, pixels=long ? 24000000 : 6000000;
  return Math.min(1,side/width,side/height,Math.sqrt(pixels/(width*height)));
}
async function exportPng(canvas,long) {
  let bitmap=canvas;
  for (;;) {
    const blob=await new Promise(resolve=>bitmap.toBlob(resolve,"image/png"));
    if (!blob) throw Error("图片编码失败，请改用智能导出或缩短内容。");
    if (long || blob.size<=smartImageBytes) return blob;
    const small=document.createElement("canvas");
    small.width=Math.max(1,Math.floor(bitmap.width*.75));
    small.height=Math.max(1,Math.floor(bitmap.height*.75));
    small.getContext("2d").drawImage(bitmap,0,0,small.width,small.height);
    bitmap=small;
  }
}
function scriptCuts(page,height) {
  const origin=page.getBoundingClientRect().top, spans=[];
  function add(rect) {
    if (rect.height>0) spans.push([Math.floor(rect.top-origin),Math.ceil(rect.bottom-origin)]);
  }
  const doc=page.ownerDocument, walker=doc.createTreeWalker(page,NodeFilter.SHOW_TEXT);
  const range=doc.createRange();
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    range.selectNodeContents(node);
    for(const rect of range.getClientRects()) add(rect);
  }
  for(const img of page.querySelectorAll("img,hr")) add(img.getBoundingClientRect());
  spans.sort((a,b)=>a[0]-b[0]);
  const bands=[];
  for(const [start,end] of spans){
    const last=bands.at(-1);
    if(last && start<last[1])last[1]=Math.max(last[1],end);
    else bands.push([start,end]);
  }
  const cuts=[0];
  let band=0;
  while(cuts.at(-1)+2400<height){
    const top=cuts.at(-1),limit=top+2400;
    while(band<bands.length && bands[band][1]<=limit)band++;
    const start=bands[band]?.[0];
    cuts.push(start>top && start<limit ? start : limit);
  }
  cuts.push(height);
  return cuts;
}

async function scriptPictures(long) {
  const content=cleanScript(scriptEditor.innerHTML);
  if(!content.textContent.trim() && !content.querySelector("img,hr"))throw Error("当前文案为空。");
  const name=safe(book.name)+"_"+safe(activeItem(versionList(book,"script")).name)+"_文案";
  const frame=make("iframe");
  frame.setAttribute("aria-hidden","true");
  frame.tabIndex=-1;
  frame.style.cssText="position:fixed;left:-12000px;top:0;width:1080px;height:600px;border:0;pointer-events:none";
  document.body.append(frame);
  try{
    const doc=frame.contentDocument;
    // 要写明标准模式，否则表格里的字量高度时偏小，长图的最后一行会被切掉。
    doc.open();doc.write("<!doctype html><html><head></head><body></body></html>");doc.close();
    const style=doc.createElement("style");
    style.textContent="*{box-sizing:border-box}html,body{margin:0;overflow:hidden;background:white}article{width:1080px;padding:44px 54px;display:flow-root;color:#202020;white-space:pre-wrap;overflow-wrap:anywhere;font:22px/1.65 'Microsoft YaHei',sans-serif}p,ul,ol{margin:.35em 0}h1,h2,h3,h4,h5,h6{margin:.85em 0 .3em;line-height:1.35}h1{font-size:1.65em}h2{font-size:1.38em}h3{font-size:1.18em}img{max-width:100%;max-height:1700px;vertical-align:middle}blockquote{margin:.5em 0;padding-left:1em;border-left:4px solid #bbb}pre{white-space:pre-wrap;background:#f5f5f3;padding:.6em}table{border-collapse:collapse;max-width:100%;table-layout:fixed}th,td{padding:.25em;border:1px solid #ccc}";
    doc.head.append(style);
    const page=doc.createElement("article");page.append(content);doc.body.append(page);
    await Promise.all([...page.querySelectorAll("img")].map(async img=>{
      try{img.src=await url({path:img.dataset.scriptImage});await img.decode();}
      catch{throw Error("无法导出文案配图「"+img.alt+"」，请检查项目素材。");}
    }));
    await doc.fonts.ready;
    const height=Math.ceil(page.getBoundingClientRect().height);
    const cuts=long?[0,height]:scriptCuts(page,height),entries=[];
    for(let i=1;i<cuts.length;i++){
      const top=cuts[i-1],h=cuts[i]-top;
      const canvas=await html2canvas(page,{x:0,y:top,width:1080,height:h,scale:exportScale(1080,h,long),logging:false,backgroundColor:"#fff",imageTimeout:0});
      try{entries.push([name+"_"+String(i).padStart(3,"0")+".png",await exportPng(canvas,long)]);}
      finally{canvas.width=canvas.height=1;}
    }
    if(entries.length===1) download(entries[0][1],name+".png");
    else download(await zip(entries),name+".zip");
  }finally{frame.remove();}
}
function collapsedShotOption() {
  const key = "lishun-export-skip-collapsed";
  const checkbox = make("input");
  checkbox.type = "checkbox";
  checkbox.checked = true;
  try { checkbox.checked = localStorage.getItem(key) !== "false"; } catch {}
  checkbox.onchange = () => {
    try { localStorage.setItem(key,String(checkbox.checked)); } catch {}
  };
  const label = make("label","collapsedShotOption");
  label.append(checkbox,"跳过已折叠镜头");
  return label;
}
