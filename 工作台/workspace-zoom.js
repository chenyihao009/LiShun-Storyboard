"use strict";

// DOMRect and pointer coordinates are in viewport pixels. CSS offsets and
// scroll positions stay in unscaled layout pixels.
let workspaceZoom=1;
(()=>{
  const storageKey="lishun-workspace-zoom", html=document.documentElement;
  const badge=document.createElement("output");
  badge.id="workspaceScale";
  badge.hidden=true;
  document.body.append(badge);
  let timer,delta=0,last=0;
  function apply(percent) {
    workspaceZoom=Math.max(50,Math.min(200,percent))/100;
    html.style.zoom=String(workspaceZoom);
    html.style.setProperty("--workspace-scale",String(workspaceZoom));
  }
  try {apply(Number(localStorage.getItem(storageKey))||100);} catch {}
  function change(percent,event) {
    const view=event?.target.closest?.("#boardScroll,#projectScript,#videoList");
    const before=view?.getBoundingClientRect(), old=workspaceZoom;
    apply(percent);
    if(view) {
      const after=view.getBoundingClientRect();
      view.scrollBy({left:(event.clientX-before.left)/old-(event.clientX-after.left)/workspaceZoom,
        top:(event.clientY-before.top)/old-(event.clientY-after.top)/workspaceZoom,behavior:"instant"});
    }
    try {localStorage.setItem(storageKey,String(Math.round(workspaceZoom*100)));} catch {}
    window.dispatchEvent(new Event("resize"));
    if(typeof positionWbTools==="function")positionWbTools();
    badge.textContent=Math.round(workspaceZoom*100)+"%";
    badge.hidden=false;
    clearTimeout(timer);
    timer=setTimeout(()=>badge.hidden=true,900);
  }
  window.addEventListener("wheel",event=>{
    if(!event.ctrlKey)return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if(!event.deltaY)return;
    if(event.timeStamp-last>180 || delta*event.deltaY<0)delta=0;
    last=event.timeStamp;
    delta+=event.deltaY;
    if(!event.deltaMode && Math.abs(delta)<6)return;
    change(Math.round(workspaceZoom*100)-Math.sign(delta)*10,event);
    delta=0;
  },{capture:true,passive:false});
  window.addEventListener("keydown",event=>{
    if(event.ctrlKey && !event.altKey && event.key==="0"){
      event.preventDefault();event.stopImmediatePropagation();change(100);
    }
  },true);
})();

