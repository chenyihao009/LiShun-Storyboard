"use strict";

const versionTypes = {
  script:{title:"文案",keys:["scriptText","scriptHtml"]},
  board:{title:"分镜表",keys:["cols","rows","shotColumn","aiBatches"]}
};

function versionList(project,kind) {
  return project.versions?.[kind] || {active:"initial",items:[{id:"initial", name:"版本 1"}]};
}

function activeItem(list) { return list.items.find(item=>item.id===list.active); }

// 当前版本继续使用项目原有字段；仅把其他版本的内容存进列表。
function versionContent(kind) {
  return Object.fromEntries(versionTypes[kind].keys.filter(key=>Object.hasOwn(book,key)).map(key=>[key,book[key]]));
}

function validVersions(project) {
  if (project.versions===undefined) return true;
  if (!project.versions || typeof project.versions!=="object") return false;
  return Object.keys(versionTypes).every(kind=>{
    const list=versionList(project,kind);
    if (!Array.isArray(list.items) || !list.items.length || !list.items.every(v=>v && typeof v.id==="string" && typeof v.name==="string" && v.name.trim())) return false;
    if (new Set(list.items.map(v=>v.id)).size!==list.items.length || !activeItem(list)) return false;
    return list.items.every(v=>{
      if (v.id===list.active) return true;
      const content=v.content;
      if (!content || typeof content!=="object") return false;
      if (kind==="board") return valid({...content,format:project.format,name:project.name,id:project.id,versions:undefined});
      return ["scriptText","scriptHtml"].every(key=>content[key]===undefined || typeof content[key]==="string");
    });
  });
}

function showVersionNames() {
  if (!book) return;
  for (const [kind,{title}] of Object.entries(versionTypes)) {
    const list=versionList(book,kind), strip=$(kind+"Tabs");
    const buttons=new Map([...strip.children].map(b=>[b.dataset.version,b]));
    list.items.forEach((item,index)=>{
      let tab=buttons.get(item.id);
      if (!tab) {
        tab=make("button","versionItem");
        tab.type="button";
        tab.dataset.version=item.id;
        tab.setAttribute("aria-controls",kind+"View");
        tab.onclick=()=>run(()=>applyVersion(kind,"switch",item.id));
        const rename=()=>renameVersion(kind,item.id);
        tab.ondblclick=rename;
        if (kind==="board") tab.oncontextmenu=e=>{e.preventDefault();showBoardMenu(item.id,tab,{x:e.clientX,y:e.clientY});};
        else tab.oncontextmenu=e=>{
          e.preventDefault();
          popover(tab,[{info:tab.textContent},{label:"重命名文案…",fn:()=>renameVersion(kind,item.id)},
            {label:"删除文案版本…",danger:true,fn:()=>deleteScriptVersion(item.id)}],{x:e.clientX,y:e.clientY});
        };
        tab.onkeydown=e=>{
          if(e.key==="F2"){e.preventDefault();rename();return;}
          if(kind!=="board" || e.key!=="Delete" || e.isComposing || e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
          if(tab!==document.activeElement || versionList(book,kind).active!==item.id || !$("pop").hidden || $("dialog").open) return;
          e.preventDefault();e.stopPropagation();
          if(!e.repeat) run(()=>deleteBoardVersion(item.id));
        };
        if(kind==="board") tab.setAttribute("aria-keyshortcuts","Delete F2");
      }
      if (tab.textContent!==item.name) tab.textContent=item.name;
      const current=item.id===list.active;
      tab.id=current ? kind+"Tab" : "";
      tab.title=title+" · "+item.name+(kind==="board"?"（左右拖动排序，双击改名，Delete 删除，右键管理）":"（双击改名，右键管理）");
      tab.setAttribute("aria-pressed",String(current && !$(kind+"View").hidden));
      if (strip.children[index]!==tab) strip.insertBefore(tab,strip.children[index] || null);
      buttons.delete(item.id);
    });
    for (const orphan of buttons.values()) orphan.remove();
    const all=$(kind+"-all");
    // 重画分镜表时会频繁经过这里：没变就不动，量尺寸的事留到下一帧，不在中途强制排版。
    const count=String(list.items.length);
    if (all.dataset.count!==count) {
      all.dataset.count=count;
      all.hidden=list.items.length<4;
      all.replaceChildren("全部 "+count,icon("chev"));
    }
    queueVersionEdges(strip);
  }
}

// 版本多到一行放不下时，从清单里直接跳到任意一个。
function showVersionMenu(kind) {
  const list=versionList(book,kind);
  popover($(kind+"-all"),[
    {info:versionTypes[kind].title+" · "+list.items.length+" 个版本"},
    ...list.items.map(item=>({label:(item.id===list.active?"✓ ":"　 ")+item.name,fn:()=>applyVersion(kind,"switch",item.id)}))
  ]);
}

// 版本一行放不下时：滚轮横向滚动，边缘渐隐表示那一头还有。
function paintVersionEdges(strip) {
  const more=strip.scrollWidth>strip.clientWidth+1;
  const atStart=strip.scrollLeft<2, atEnd=strip.scrollLeft+strip.clientWidth>strip.scrollWidth-2;
  strip.classList.toggle("more",more);
  strip.classList.toggle("atEnd",more && atEnd && !atStart);
  strip.classList.toggle("middle",more && !atStart && !atEnd);
}
const edgeQueue=new Set();
function queueVersionEdges(strip) {
  if (!edgeQueue.size) requestAnimationFrame(()=>{ for (const s of edgeQueue) paintVersionEdges(s); edgeQueue.clear(); });
  edgeQueue.add(strip);
}
for (const strip of [$("scriptTabs"),$("boardTabs"),$("projectTabList")]) {
  strip.addEventListener("wheel",e=>{
    if (e.ctrlKey || strip.scrollWidth<=strip.clientWidth) return;
    e.preventDefault();
    strip.scrollLeft+=Math.abs(e.deltaX)>Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  },{passive:false});
  strip.addEventListener("scroll",()=>paintVersionEdges(strip),{passive:true});
  new ResizeObserver(()=>paintVersionEdges(strip)).observe(strip);
}

function revealVersion(kind,tab=$(kind+"Tab")) {
  const strip=$(kind+"Tabs");
  if (!tab) return;
  const rect=tab.getBoundingClientRect(), bounds=strip.getBoundingClientRect();
  if (rect.right>bounds.right) strip.scrollLeft+=(rect.right-bounds.right)/workspaceZoom;
  else if (rect.left<bounds.left) strip.scrollLeft-=(bounds.left-rect.left)/workspaceZoom;
}

// 拖动只预览位置。松手后一次性改顺序，当前表、镜头和选区保持不变。
$("boardTabs").addEventListener("pointerdown",event=>{
  const strip=event.currentTarget, tab=event.target.closest(".versionItem");
  if (!tab || !event.isPrimary || event.button!==0 || projectBusy || imports || strip.children.length<2) return;
  const list=versionList(book,"board"), tabs=[...strip.children], from=tabs.indexOf(tab);
  const start=event.clientX, pointer=event.pointerId, zoom=workspaceZoom;
  const bounds=strip.getBoundingClientRect(), scroll=strip.scrollLeft;
  const maxScroll=strip.scrollWidth-strip.clientWidth;
  const boxes=tabs.map(button=>button.getBoundingClientRect());
  const centers=boxes.map(r=>r.left+r.width/2);
  const width=boxes[from].width/zoom, step=width+parseFloat(getComputedStyle(strip).columnGap);
  const left=(boxes[from].left-bounds.left)/zoom+scroll;
  const controller=new AbortController(), options={signal:controller.signal};
  let x=start, to=from, dragging=false, frame=0;

  function preview() {
    // 用原始位置计算插入点，避免被让位中的标签反复触发换位。
    const offset=(strip.scrollLeft-scroll)*zoom;
    const cursor=x+offset;
    let target=from;
    while (target>0 && cursor<=centers[target-1]) target--;
    while (target<tabs.length-1 && cursor>=centers[target+1]) target++;
    if (to!==target) {
      to=target;
      tabs.forEach((button,i)=>{
        if (i===from) return;
        const shift=i>=to && i<from ? step : i<=to && i>from ? -step : 0;
        button.style.transform=shift ? "translateX("+shift+"px)" : "";
      });
    }
    const min=strip.scrollLeft-left, max=min+Math.max(0,bounds.width/zoom-width);
    const move=Math.max(min,Math.min(max,(x-start+offset)/zoom));
    tab.style.transform="translateX("+move+"px)";
  }
  function scrollAtEdge() {
    frame=0;
    const edge=Math.min(32*zoom,bounds.width/4);
    const distance=Math.min(0,x-bounds.left-edge)+Math.max(0,x-bounds.right+edge);
    if (!distance) return;
    const previous=strip.scrollLeft;
    const delta=Math.sign(distance)*Math.min(15,2+Math.abs(distance)/zoom*.4);
    strip.scrollLeft=Math.max(0,Math.min(maxScroll,previous+delta));
    if (strip.scrollLeft===previous) return;
    preview();
    frame=requestAnimationFrame(scrollAtEdge);
  }
  function finish(commit) {
    controller.abort();
    cancelAnimationFrame(frame);
    if (!dragging) return;
    strip.classList.remove("reordering");
    tab.classList.remove("dragging");
    for (const button of tabs) button.style.transform="";
    if (!commit || projectBusy || imports || book.versions?.board!==list ||
        tabs.length!==list.items.length || tabs.some((b,i)=>b.dataset.version!==list.items[i].id)) {
      strip.scrollLeft=scroll;
      return;
    }
    if (from===to) return;
    const [item]=list.items.splice(from,1);
    list.items.splice(to,0,item);
    changed();
    showVersionNames();
    tab.focus({preventScroll:true});
    revealVersion("board",tab);
  }
  function cancel() { finish(false); }
  window.addEventListener("pointermove",e=>{
    if (e.pointerId!==pointer) return;
    x=e.clientX;
    if (!dragging) {
      if (Math.abs(x-start)<5) return;
      dragging=true;
      closePop();
      // 过了拖动阈值才由标签栏接管鼠标，松手不会误触切换或双击改名。
      strip.setPointerCapture(pointer);
      strip.classList.add("reordering");
      tab.classList.add("dragging");
    }
    preview();
    if (maxScroll && !frame) frame=requestAnimationFrame(scrollAtEdge);
  },options);
  window.addEventListener("pointerup",e=>{
    if (e.pointerId!==pointer) return;
    if (dragging) { x=e.clientX; preview(); }
    finish(true);
  },options);
  window.addEventListener("pointercancel",e=>{if(e.pointerId===pointer)cancel();},options);
  strip.addEventListener("lostpointercapture",e=>{if(e.target===strip && e.pointerId===pointer)cancel();},options);
  window.addEventListener("blur",cancel,options);
  window.addEventListener("resize",cancel,options);
  window.addEventListener("keydown",e=>{
    if (e.key==="Escape" && dragging) { e.preventDefault(); e.stopPropagation(); cancel(); }
  },{...options,capture:true});
});


function blankVersion(kind) {
  if (kind==="script") return {};
  const cols=structuredClone(book.cols);
  const shotColumn=structuredClone(book.shotColumn);
  for (const col of [shotColumn,...cols]) delete col.collapsed;
  return {cols,shotColumn,rows:[row({cols,rows:[]})]};
}

async function applyVersion(kind,action,value,id) {
  if (projectBusy || imports) return message("请等待当前操作完成。");
  const list=versionList(book,kind), current=activeItem(list);
  const item=id?list.items.find(v=>v.id===id):current;
  if (!item) return;
  let next;
  if (action==="switch") {
    next=list.items.find(v=>v.id===value);
    if (!next) return;
    if (next===current) {
      if ($(kind+"View").hidden) switchView(kind);
      revealVersion(kind);return;
    }
  } else if (action==="delete") {
    const index=list.items.indexOf(item);
    list.items.splice(index,1);
    if (!list.items.length) list.items.push({id:crypto.randomUUID(),name:versionTypes[kind].title+" 1",content:blankVersion(kind)});
    if (item===current) next=list.items[Math.min(index,list.items.length-1)];
  } else {
    const name=value.trim();
    if (!name || list.items.some(v=>v.name===name && (action!=="rename" || v!==item))) throw Error("请输入未使用的标签名称。");
    if (action==="rename") item.name=name;
    else {
      const original=item===current?versionContent(kind):item.content;
      next={id:crypto.randomUUID(),name,content:action==="copy"?structuredClone(original):blankVersion(kind)};
      list.items.splice(list.items.indexOf(item)+1,0,next);
    }
  }
  (book.versions ??= {})[kind]=list;
  if (next) {
    if (action!=="delete") current.content=versionContent(kind);
    for (const key of versionTypes[kind].keys) {
      if (Object.hasOwn(next.content,key)) book[key]=next.content[key];
      else delete book[key];
    }
    delete next.content;
    list.active=next.id;
    if (kind==="script") loadScriptEditor();
    else { selected=uploadCell=null; clearBoardSelection(); $("boardScroll").scrollTo(0,0); }
  }
  changed(); draw(); switchView(kind); revealVersion(kind);
  if ($("dialog").open) $("dialog").close();
  await save();
}

function suggestVersionName(list,action,current=activeItem(list)) {
  let n=action==="new" ? list.items.length+1 : 1;
  let name;
  do {
    name=action==="new" ? "版本 "+n : current.name+" 副本"+(n===1?"":" "+n);
    n++;
  } while (list.items.some(v=>v.name===name));
  return name;
}

function renameVersion(kind,id) {
  if (projectBusy || imports) return message("请等待当前操作完成。");
  const list=versionList(book,kind);
  const item=list.items.find(v=>v.id===id);
  if (!item) return;
  const input=make("input"), form=make("form"), submit=make("button","primary","保存");
  input.value=item.name;
  submit.type="submit";
  form.append(field("标签名称",input),submit);
  form.onsubmit=event=>{event.preventDefault();run(()=>applyVersion(kind,"rename",input.value,id));};
  modal("重命名"+versionTypes[kind].title,form);input.focus();input.select();
}

for (const kind of Object.keys(versionTypes)) {
  $(kind+"-all").onclick=()=>showVersionMenu(kind);
  for (const action of ["new","copy"]) {
    $(kind+"-"+action).onclick=()=>run(()=>applyVersion(kind,action,suggestVersionName(versionList(book,kind),action)));
  }
}


function showBoardMenu(id,anchor,point) {
  if (projectBusy || imports) return message("请等待当前操作完成。");
  const list=versionList(book,"board"), item=list.items.find(v=>v.id===id);
  if (!item) return;
  popover(anchor,[
    {info:item.name},
    {label:"重命名分镜表…",fn:()=>renameVersion("board",id)},
    {label:"复制整张分镜表",fn:()=>applyVersion("board","copy",suggestVersionName(list,"copy",item),id)},
    {label:"复制镜头到其他表…",fn:()=>chooseCopyTarget(id,false)},
    {label:"移动镜头到其他表…",fn:()=>chooseCopyTarget(id,true)},
    {label:"删除分镜表…",danger:true,fn:()=>deleteBoardVersion(id)}
  ],point);
}

function deleteBoardVersion(id) {
  if (projectBusy || imports) return message("请等待当前操作完成。");
  const list=versionList(book,"board"),item=list.items.find(v=>v.id===id);
  if (!item) return;
  const note=list.items.length===1?"删除后会打开一张空白表。":"";
  if (confirm("删除分镜表「"+item.name+"」？"+note+"可按 Ctrl+Z 撤销。")) return applyVersion("board","delete","",id);
}

function chooseCopyTarget(id,move) {
  const verb=move?"移动":"复制";
  const list=versionList(book,"board"), source=list.items.find(v=>v.id===id);
  const content=id===list.active?versionContent("board"):source.content;
  const rows=content.rows;
  const picked=id===list.active?rows.filter(r=>pickedRows.has(r)):[];
  if (!picked.length && id===list.active && selectedPlace()) picked.push(rows[selectedPlace().index]);
  if (!rows.length) return message("这张分镜表里还没有镜头。");
  const scope=make("select"),target=make("select"),title=make("input");
  if (picked.length) scope.add(new Option("选中的 "+picked.length+" 个镜头","selected"));
  scope.add(new Option("全部 "+rows.length+" 个镜头","all"));
  for (const v of list.items) if (v!==source) target.add(new Option(v.name,v.id));
  target.add(new Option("新建分镜表…",""));
  title.value=suggestVersionName(list,"new");
  const nameField=field("新表名称",title);
  const toggle=()=>{nameField.hidden=!!target.value;};target.onchange=toggle;toggle();
  const go=button(verb+"镜头",async()=>{
    if (projectBusy || imports) throw Error("请等待当前操作完成。");
    const shots=scope.value==="selected"?picked:rows;
    let dest=list.items.find(v=>v.id===target.value);
    if (!dest) {
      const name=title.value.trim();
      if (!name || list.items.some(v=>v.name===name)) throw Error("请输入未使用的分镜表名称。");
      dest={id:crypto.randomUUID(),name,content:{cols:structuredClone(content.cols),shotColumn:structuredClone(content.shotColumn),rows:[]}};
      list.items.splice(list.items.indexOf(source)+1,0,dest);
    }
    const targetBoard=dest.id===list.active?book:dest.content;
    appendBoardShots(content,shots,targetBoard);
    if (move) {
      const moved=new Set(shots);
      const remaining=content.rows.filter(row=>!moved.has(row));
      if (id===list.active) { book.rows=remaining; selected=uploadCell=null; clearBoardSelection(); }
      else content.rows=remaining;
    }
    (book.versions ??= {}).board=list;
    changed(); draw(); $("dialog").close(); await save();
    message("已将 "+shots.length+" 个镜头"+verb+"到「"+dest.name+"」");
  },"primary");
  modal("从「"+source.name+"」"+verb+"镜头",field(verb+"范围",scope),field("追加到分镜表",target),nameField,go);
}

function appendBoardShots(source,shots,dest) {
  // 同名列优先匹配原 ID。旧项目的图文标记只用于区分重名列。
  const used=new Set();
  const indices=source.cols.map(col=>{
    const match=c=>!used.has(c) && c.name===col.name;
    let at=dest.cols.findIndex(c=>match(c) && c.id===col.id);
    if (at<0) at=dest.cols.findIndex(c=>match(c) && !!c.visual===!!col.visual);
    if (at<0) at=dest.cols.findIndex(match);
    if (at<0) {
      const added=structuredClone(col);
      if ([dest.shotColumn,...dest.cols].some(c=>c?.id===added.id)) added.id="C_"+crypto.randomUUID();
      at=dest.cols.push(added)-1;
      for (const row of dest.rows) row.cells.push(newCell());
    }
    used.add(dest.cols[at]);return at;
  });
  for (const shot of shots) {
    const copy=structuredClone(shot), cells=dest.cols.map(newCell);
    copy.cells.forEach((cell,i)=>{cells[indices[i]]=cell;});
    copy.cells=cells;copy.shotCell ??= newCell();copy.id="S_"+crypto.randomUUID();
    dest.rows.push(copy);
  }
}

$("board-manage").onclick=()=>showBoardMenu(versionList(book,"board").active,$("board-manage"));

function deleteScriptVersion(id) {
  if (projectBusy || imports) return message("请等待当前操作完成。");
  const list=versionList(book,"script"), item=list.items.find(v=>v.id===id);
  if (!item) return;
  const note=list.items.length===1?"删除后会打开一份空白文案。":"";
  if (confirm("删除文案版本「"+item.name+"」？"+note+"可按 Ctrl+Z 撤销。"))
    return applyVersion("script","delete","",id);
}
$("script-delete").onclick=()=>run(()=>deleteScriptVersion(versionList(book,"script").active));
