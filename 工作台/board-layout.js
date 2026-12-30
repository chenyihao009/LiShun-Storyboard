// 分镜表里的尺寸以旧项目的 16px 根字号为基准，屏幕显示使用当前根字号。
const boardLength = value => (value / 16) + "rem";
const pickedColumns = new Set(), pickedRows = new Set();
const pickAnchors = new Map();
let draggingColumns = false;
const visibleColumnWidth = column => column.collapsed ? 28 : column.width;

function toggleBoardFold(item,axis) {
  const isRow = axis === "row";
  const index = (isRow ? book.rows : boardColumns(book)).indexOf(item);
  if (index < 0) return;
  if (item.collapsed) delete item.collapsed;
  else item.collapsed = true;
  clearBoardSelection();
  select(null,null);
  changed();
  draw();
  const grid = $("grid");
  const control = isRow ? grid.tBodies[0].rows[index].querySelector(".rowFold")
    : grid.tHead.rows[0].cells[index].querySelector(".columnFold");
  control?.focus({preventScroll:true});
}

function boardFoldButton(item,axis) {
  const isRow = axis === "row";
  const b = make("button",isRow ? "rowFold quiet" : "columnFold quiet");
  b.title = (item.collapsed ? "展开" : "收起")+(isRow ? "行" : "列")+" · "+item.name;
  b.setAttribute("aria-label",b.title);
  b.setAttribute("aria-expanded",String(!item.collapsed));
  b.append(icon(item.collapsed ? "right" : (isRow ? "chev" : "left")));
  if (isRow && item.collapsed) b.append(make("span","",item.name));
  if (!isRow && item.collapsed) b.classList.add("columnUnfold");
  b.onpointerdown = e => e.stopPropagation();
  b.onclick = e => { e.stopPropagation(); toggleBoardFold(item,axis); };
  return b;
}

function clearBoardSelection() {
  pickedColumns.clear();
  pickedRows.clear();
  pickAnchors.clear();
}

function paintBoardSelection() {
  const grid = $("grid"), columns = boardColumns(book);
  for (const th of grid.tHead.rows[0].cells) {
    const active = pickedColumns.has(columns[th.cellIndex]);
    th.classList.toggle("axisPicked",active);
    th.querySelector(".colName")?.setAttribute("aria-pressed",String(active));
  }
  for (const tr of grid.tBodies[0].rows) {
    const active = pickedRows.has(book.rows[tr.sectionRowIndex]);
    tr.querySelector(".pickRow")?.setAttribute("aria-pressed",String(active));
    for (const td of tr.cells) td.classList.toggle("axisPicked", active || pickedColumns.has(columns[td.cellIndex]));
  }
}

function pickAxis(item, list, picked, event) {
  const toggle = event.ctrlKey || event.metaKey;
  const anchor = list.indexOf(pickAnchors.get(picked));
  if (!toggle) { pickedColumns.clear(); pickedRows.clear(); }
  if (event.shiftKey && anchor >= 0) {
    const end = list.indexOf(item);
    for (const entry of list.slice(Math.min(anchor,end), Math.max(anchor,end)+1)) picked.add(entry);
  } else {
    if (toggle && picked.has(item)) picked.delete(item);
    else picked.add(item);
    pickAnchors.set(picked,item);
  }
  select(null,null);
  paintBoardSelection();
}

function movePickedColumns(target, after) {
  const previous = book.cols;
  const moving = previous.filter(col => pickedColumns.has(col));
  if (!moving.length || moving.includes(target)) return;
  const order = previous.filter(col => !pickedColumns.has(col));
  order.splice(order.indexOf(target) + Number(after), 0, ...moving);
  const indices = order.map(col => previous.indexOf(col));
  if (indices.every((old,i) => old === i)) return;
  for (const shot of book.rows) shot.cells = indices.map(i => shot.cells[i]);
  book.cols = order;
  changed();
  draw();
}

function bindColumnHeader(th, name, column) {
  const fixed = column === book.shotColumn;
  name.title = fixed ? "单击选择镜号列，双击改名" : "单击选列，拖动换位，双击改名";
  name.tabIndex = 0;
  name.setAttribute("role","button");
  name.draggable = !fixed;
  th.onclick = e => {
    if (e.target === th || name.contains(e.target)) pickAxis(column,boardColumns(book),pickedColumns,e);
  };
  name.onkeydown = e => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      pickAxis(column,boardColumns(book),pickedColumns,e);
    }
  };
  if (fixed) return;
  name.ondragstart = e => {
    if (!pickedColumns.has(column)) pickAxis(column,boardColumns(book),pickedColumns,{});
    draggingColumns = true;
    $("grid").classList.add("movingColumns");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-lishun-columns",column.id);
  };
  const dropAfter = e => e.clientX >= th.getBoundingClientRect().left + th.getBoundingClientRect().width/2;
  th.ondragenter = th.ondragover = e => {
    if (!draggingColumns || pickedColumns.has(column)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    th.dataset.insertSide = dropAfter(e) ? "after" : "before";
  };
  th.ondragleave = e => { if (!th.contains(e.relatedTarget)) delete th.dataset.insertSide; };
  name.ondragend = () => {
    draggingColumns = false;
    $("grid").classList.remove("movingColumns");
    $("grid").querySelectorAll("[data-insert-side]").forEach(el => delete el.dataset.insertSide);
  };
  th.ondrop = e => {
    if (!draggingColumns) return;
    e.preventDefault();
    draggingColumns = false;
    $("grid").classList.remove("movingColumns");
    delete th.dataset.insertSide;
    movePickedColumns(column,dropAfter(e));
  };
}

function openBoardSizes() {
  const columns = boardColumns(book), rows = book.rows;
  const scope = make("select");
  scope.add(new Option("整张分镜表","all"));
  if (pickedColumns.size || pickedRows.size) {
    scope.add(new Option("已选的 "+pickedColumns.size+" 列、"+pickedRows.size+" 行","selection"));
    scope.value = "selection";
  }
  function dimension(min) {
    const input = make("input");
    input.type = "number"; input.min = min; input.max = 1600; input.step = 1;
    input.placeholder = "留空保留原尺寸";
    return input;
  }
  const width = dimension(100), height = dimension(120);
  const targets = () => scope.value === "selection" ? [[...pickedColumns],[...pickedRows]] : [columns,rows];
  function showValues() {
    for (const [items,key,input] of [[targets()[0],"width",width],[targets()[1],"height",height]]) {
      input.disabled = !items.length;
      input.value = items.length && items.every(item => item[key] === items[0][key]) ? items[0][key] : "";
    }
  }
  scope.onchange = showValues;
  showValues();
  const apply = button("应用", () => {
    if (!width.reportValidity() || !height.reportValidity()) return;
    const [cols,shots] = targets();
    if (cols.length && width.value) for (const col of cols) col.width = width.valueAsNumber;
    if (shots.length && height.value) for (const shot of shots) shot.height = height.valueAsNumber;
    changed();
    draw();
    $("dialog").close();
  },"primary");
  modal("行列尺寸",field("应用范围",scope),field("列宽",width),field("行高",height),apply);
}

function insertBoardShot(index) {
  const shot = row(), names = new Set(book.rows.map(r => r.name));
  let serial = book.rows.length + 1;
  while (names.has(shot.name)) shot.name = "镜"+String(++serial).padStart(2,"0");
  shot.height = (book.rows[index] || book.rows[index-1])?.height ?? shot.height;
  book.rows.splice(index,0,shot);
  ensureBoardLayout(book);
  changed();
  draw();
  const tr = $("grid").tBodies[0].rows[index];
  tr.scrollIntoView({block:"nearest",inline:"nearest"});
  const target = tr.querySelector("td:not(:first-child):not(.foldedColumn)") || tr.querySelector("td:not(.foldedColumn)");
  if (target) focusWholeCell(target);
}

function addShotControls(td, shot) {
  const pick = make("button","pickRow quiet","选行");
  pick.title = "选择此行，Ctrl 加选或减选，Shift 连选";
  pick.setAttribute("aria-label","选择 "+shot.name);
  pick.onclick = e => pickAxis(shot, book.rows, pickedRows,e);
  const insert = make("button","insertShot","＋");
  insert.title = "在 "+shot.name+" 前插入镜头";
  insert.setAttribute("aria-label",insert.title);
  insert.onclick = () => insertBoardShot(book.rows.indexOf(shot));
  for (const b of [pick,insert]) {
    b.onpointerdown = e => e.stopPropagation();

  }
  td.append(pick,insert);
}



function enableBoardPanning(scroller) {
  let drag = null;

  function finish() {
    if (!drag) return;
    const id = drag.id;
    drag = null;
    scroller.classList.remove("panning");
    if (scroller.hasPointerCapture(id)) scroller.releasePointerCapture(id);
  }

  function start(event) {
    if (event.pointerType !== "mouse" || event.button !== 1) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    drag = {id:event.pointerId, x:event.clientX, y:event.clientY};
    scroller.setPointerCapture(event.pointerId);
    scroller.classList.add("panning");
  }
  for (const surface of [scroller, document.getElementById("cellBar")]) {
    surface.addEventListener("pointerdown", start, true);
  }

  scroller.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!(event.buttons & 4)) { finish(); return; }
    scroller.scrollBy({left:(drag.x-event.clientX)/workspaceZoom, top:(drag.y-event.clientY)/workspaceZoom, behavior:"instant"});
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  for (const type of ["pointerup","pointercancel","lostpointercapture"]) {
    scroller.addEventListener(type, event => {
      if (drag?.id === event.pointerId) finish();
    });
  }
  scroller.addEventListener("auxclick", event => {
    if (event.button === 1) event.preventDefault();
  });
  window.addEventListener("blur", finish);
}

enableBoardPanning(document.getElementById("boardScroll"));

// 起点在图片内只选图片，在表体边框、文字或留白处只选格子。
// 延迟到越过拖动阈值再捕获鼠标，保留单击、双击和文字编辑。
function startBoardMarquee(event) {
  const view=event.currentTarget, target=event.target, pointer=event.pointerId;
  if(event.button!==0 || event.pointerType!=="mouse" || !book || projectBusy ||
     target.closest("thead,input,textarea,.rowHandle,.colHandle,.candidateLabel,.clipTools,.foldedColumn,.foldedRow,button:not(.candidateTile)") ||
     target.closest(".cellText:focus") || (!target.closest("#grid tbody") && !target.matches(".sheet,#boardScroll")))return;
  const pictures=!!target.closest(".candidateTile img,.pic img");
  const add=event.ctrlKey || event.metaKey;
  const kept=new Set();
  if(add) {
    if(pictures)for(const image of candidateSelection?.images || [])kept.add(image);
    else if(pickedCells.size)for(const cell of pickedCells.keys())kept.add(cell);
    else if(selectedPlace()?.td.dataset.mode==="cell")kept.add(selected);
  }
  const controller=new AbortController(), opts={signal:controller.signal};
  const x0=event.clientX,y0=event.clientY, zoom=workspaceZoom;
  const origin=target.closest("td"), frozen=origin?.cellIndex===0;
  let x=x0,y=y0, frame=0, box, entries, bounds, scrollX, scrollY, hits;
  function start() {
    view.setPointerCapture(pointer);
    closePop();
    clearBoardSelection();paintBoardSelection();
    select(null,null);
    getSelection().removeAllRanges();
    view.classList.add("selectingBox");
    const grid=$("grid"), r=view.getBoundingClientRect();
    bounds={left:r.left,right:r.left+view.clientWidth*zoom,top:grid.tHead.getBoundingClientRect().bottom,bottom:r.top+view.clientHeight*zoom};
    scrollX=view.scrollLeft;scrollY=view.scrollTop;
    entries=pictures ? boardPictures() : Array.from(grid.querySelectorAll("tbody tr:not(.foldedRow) td:not(.foldedColumn)"),td=>({td,cell:cellAt(td)}));
    for(const entry of entries) {
      entry.el=pictures ? entry.frame.querySelector("img") : entry.td;
      entry.rect=entry.el.getBoundingClientRect();
    }
    box=make("div","selectionBox"+(pictures?" pictureBox":""));
    document.body.append(box);
  }
  function paint(autoScroll) {
    frame=0;
    if(!target.isConnected || $("boardView").hidden)return cancel();
    const {left,right,top,bottom}=bounds;
    if(autoScroll) {
      const speed=(p,a,b)=>Math.max(-20,Math.min(20,(Math.min(0,p-a-24)+Math.max(0,p-b+24))*.55));
      const dx=speed(x,left,right), dy=speed(y,top,bottom);
      const sx=view.scrollLeft,sy=view.scrollTop;
      view.scrollBy({left:dx/zoom,top:dy/zoom,behavior:"instant"});
      if(view.scrollLeft!==sx || view.scrollTop!==sy)frame=requestAnimationFrame(()=>paint(true));
    }
    const dx=(view.scrollLeft-scrollX)*zoom,dy=(view.scrollTop-scrollY)*zoom;
    const startX=frozen ? x0 : x0-dx;
    const l=Math.min(startX,x),r=Math.max(startX,x),t=Math.min(y0-dy,y),b=Math.max(y0-dy,y);
    const bx=Math.max(left,l),by=Math.max(top,t);
    Object.assign(box.style,{left:bx/zoom+"px",top:by/zoom+"px",
      width:Math.max(1,Math.min(right,r)-bx)/zoom+"px",height:Math.max(1,Math.min(bottom,b)-by)/zoom+"px"});
    hits=[];
    for(const entry of entries) {
      const rect=entry.rect, sticky=entry.td.cellIndex===0;
      const minX=sticky ? Math.min(x0,x) : l+dx, maxX=sticky ? Math.max(x0,x) : r+dx;
      const hit=kept.has(pictures?entry.image:entry.cell) ||
        (rect.right>minX && rect.left<maxX && rect.bottom>t+dy && rect.top<b+dy);
      if(hit!==entry.hit)entry.el.classList.toggle("boxHit",hit);
      entry.hit=hit;
      if(hit)hits.push(entry);
    }
    box.dataset.count=pictures ? pictureCount(hits.map(entry=>entry.image)) : hits.length+" 个单元格";
  }
  function finish(commit) {
    controller.abort();
    cancelAnimationFrame(frame);
    if(!box)return;
    view.classList.remove("selectingBox");
    box.remove();
    for(const entry of entries)if(entry.hit)entry.el.classList.remove("boxHit");
    if(!commit || !hits?.length || !target.isConnected)return;
    const dx=(view.scrollLeft-scrollX)*zoom, dy=(view.scrollTop-scrollY)*zoom;
    const distance=({td,rect:r})=>Math.hypot((r.left+r.right)/2-(td.cellIndex===0?0:dx)-x,(r.top+r.bottom)/2-dy-y);
    const active=hits.reduce((best,e)=>distance(e)<distance(best)?e:best);
    if(pictures)selectPictures(hits,active);
    else {
      for(const entry of hits)pickedCells.set(entry.cell,entry.td);
      finishCellSelection([active.cell,active.td],origin || active.td);
    }
  }
  function cancel(){finish(false);}
  window.addEventListener("pointermove",e=>{
    if(e.pointerId!==pointer)return;
    if(!(e.buttons&1) || !target.isConnected || target.closest(".cellText:focus"))return cancel();
    x=e.clientX;y=e.clientY;
    if(!box) {
      if(Math.hypot(x-x0,y-y0)<5)return;
      start();
    }
    if(!frame)frame=requestAnimationFrame(()=>paint(true));
  },opts);
  window.addEventListener("pointerup",e=>{
    if(e.pointerId!==pointer)return;
    if(box) {cancelAnimationFrame(frame);x=e.clientX;y=e.clientY;paint(false);}
    finish(true);
  },opts);
  window.addEventListener("pointercancel",cancel,opts);
  view.addEventListener("lostpointercapture",cancel,opts);
  window.addEventListener("blur",cancel,opts);
  window.addEventListener("resize",cancel,opts);
  window.addEventListener("keydown",e=>{
    if(e.key==="Escape" && box){e.preventDefault();e.stopPropagation();cancel();}
  },{...opts,capture:true});
}
document.getElementById("boardScroll").addEventListener("pointerdown",startBoardMarquee,true);

