"use strict";

// Plain text remains authoritative for AI imports, text exports and older workbenches.
function cellTextRuns(cell) {
  const runs = cell.textRuns;
  if (Array.isArray(runs) && runs.every(r => r && typeof r.text === "string") &&
      runs.map(r => r.text).join("") === cell.text) return runs;
  return [{text:cell.text}];
}

function runColor(color) {
  return typeof color === "string" && /^(#[a-f0-9]{3,8}|rgba?\([\d.,%\s]+\)|[a-z]+)$/i.test(color) &&
    CSS.supports("color",color) ? color : "";
}

function renderCellText(el,runs) {
  for (const r of runs) {
    if (!r.text) continue;
    const color = runColor(r.color);
    if (!(r.bold || r.italic || r.underline || r.strike || color)) { el.append(r.text); continue; }
    const span = el.ownerDocument.createElement("span");
    if (r.bold) span.style.fontWeight = "bold";
    if (r.italic) span.style.fontStyle = "italic";
    span.style.textDecorationLine = [r.underline && "underline",r.strike && "line-through"].filter(Boolean).join(" ");
    if (color) span.style.color = color;
    span.textContent = r.text;
    el.append(span);
  }
}

const textBlockTags = new Set("DIV P LI H1 H2 H3 H4 H5 H6 BLOCKQUOTE PRE UL OL ARTICLE SECTION MAIN TABLE THEAD TBODY TFOOT TR".split(" "));

// Clipboard HTML often includes source indentation between paragraphs or table rows.
function layoutWhitespace(node) {
  if (node.nodeType !== 3 || !/^[\t\n\r ]*[\n\r][\t\n\r ]*$/.test(node.data)) return false;
  if (node.parentElement?.closest("pre,[style*='white-space: pre']")) return false;
  return [node.previousSibling,node.nextSibling].some(el =>
    textBlockTags.has(el?.tagName) || el?.matches?.("td,th"));
}

function hasContentAfterBreak(br,root) {
  let tail=br;
  while (!tail.nextSibling && tail.parentNode !== root && !textBlockTags.has(tail.parentNode.tagName))
    tail=tail.parentNode;
  return Boolean(tail.nextSibling);
}

function readCellText(el, {clipboard = false, explicitBreaks} = {}) {
  const runs = [];
  function append(text,style) {
    if (!text) return;
    const last = runs.at(-1);
    if (last && ["bold","italic","underline","strike","color"].every(k => last[k] === style[k])) last.text += text;
    else runs.push({...style,text});
  }
  function walk(parent,style) {
    let previousBlock = false, seen = false;
    for (const node of parent.childNodes) {
      if (node.nodeType !== 3 && node.nodeType !== 1 || clipboard && layoutWhitespace(node)) continue;
      if (["SCRIPT","STYLE","IFRAME","SVG","OBJECT","IMG","TEMPLATE","NOSCRIPT"].includes(node.tagName)) continue;
      const block = textBlockTags.has(node.tagName);
      if (seen && node.matches?.("td,th")) append("\t",style);
      if (seen && (block || previousBlock)) append("\n",style);
      seen = true; previousBlock = block;
      if (node.nodeType === 3) { append(node.data,style); continue; }
      if (node.tagName === "BR") {
        // Chromium leaves a final placeholder BR on an empty editable line.
        if (explicitBreaks?.has(node) || hasContentAfterBreak(node,el)) append("\n",style);
        continue;
      }
      const next = {...style}, css = node.style, tag = node.tagName;
      if (tag === "B" || tag === "STRONG" || css.fontWeight === "bold" || Number(css.fontWeight) >= 600) next.bold = true;
      if (css.fontWeight === "normal" || css.fontWeight === "400") delete next.bold;
      if (tag === "I" || tag === "EM" || css.fontStyle === "italic") next.italic = true;
      if (css.fontStyle === "normal") delete next.italic;
      if (tag === "U" || css.textDecorationLine.includes("underline")) next.underline = true;
      if (["S","STRIKE","DEL"].includes(tag) || css.textDecorationLine.includes("line-through")) next.strike = true;
      const color = runColor(css.color || (tag === "FONT" && node.getAttribute("color")));
      if (color) next.color = color;
      walk(node,next);
    }
  }
  walk(el,{});
  return runs;
}

function storeCellText(cell,el) {
  const runs = readCellText(el);
  cell.text = runs.map(r => r.text).join("");
  if (runs.some(r => r.bold || r.italic || r.underline || r.strike || r.color)) cell.textRuns = runs;
  else delete cell.textRuns;
}

function runFont(run) {
  return (run.italic ? "italic " : "")+(run.bold ? "bold " : "")+"16px Microsoft YaHei, sans-serif";
}

function wrapCellText(ctx,cell,width) {
  const rows = [];
  let line = [], x = 0;
  function newline() { rows.push({parts:line,height:23}); line=[]; x=0; }
  ctx.save();
  for (const run of cellTextRuns(cell)) {
    ctx.font = runFont(run);
    let part;
    for (const ch of run.text) {
      if (ch === "\n") { newline(); part=null; continue; }
      const w = ctx.measureText(ch).width;
      if (x && x+w > width) { newline(); part=null; }
      if (!part) { part={run,text:"",x,width:0}; line.push(part); }
      part.text += ch; part.width += w; x += w;
    }
  }
  newline();
  ctx.restore();
  return rows;
}

function paintCellText(ctx,parts,left,baseline) {
  ctx.save();
  for (const p of parts) {
    ctx.font = runFont(p.run);
    ctx.fillStyle = runColor(p.run.color) || "#2b2b29";
    ctx.fillText(p.text,left+p.x,baseline,p.width);
    if (p.run.underline) ctx.fillRect(left+p.x,baseline+2,p.width,1);
    if (p.run.strike) ctx.fillRect(left+p.x,baseline-5,p.width,1);
  }
  ctx.restore();
}

// 鼠标在文字里起拖时，用起始编辑区中的插入点延伸选区。
// 即使鼠标经过相邻单元格，或从刚选中的词上再次拖动，也保留原来的文字端点。
function startCellTextDrag(event,editor) {
  const bounds=editor.getBoundingClientRect();
  if(event.button!==0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
      event.detail>2 || event.sourceCapabilities?.firesTouchEvents ||
      event.clientX>=bounds.left+editor.clientWidth*workspaceZoom || event.clientY>=bounds.top+editor.clientHeight*workspaceZoom)return false;
  const full=document.createRange();
  full.selectNodeContents(editor);
  function caret(e) {
    const r=editor.getBoundingClientRect();
    let y=e.clientY;
    if(editor.scrollHeight>editor.clientHeight && (y<r.top || y>=r.bottom)) {
      editor.scrollTop+=(y<r.top ? y-r.top : y-r.bottom+1)/workspaceZoom;
      y=Math.max(r.top+1,Math.min(r.top+editor.clientHeight*workspaceZoom-1,y));
    }
    if(y>=r.top && y<r.bottom) {
      const x=Math.max(r.left+1,Math.min(r.left+editor.clientWidth*workspaceZoom-1,e.clientX));
      const hit=document.caretRangeFromPoint(x,y);
      if(hit && editor.contains(hit.startContainer))return hit;
    }
    const end=full.cloneRange();
    end.collapse(e.clientY<r.top || (e.clientY<r.bottom && e.clientX<r.left));
    return end;
  }
  event.preventDefault();
  editor.focus({preventScroll:true});
  const sel=getSelection(),point=caret(event);
  let origin=point.cloneRange();
  if(event.detail===2) {
    origin.expand("word");
    if(origin.collapsed && editor.textContent) {
      // 行尾的句号或空白可能没有词边界，仍然选中一个字符。
      sel.removeAllRanges();sel.addRange(point.cloneRange());
      sel.modify("extend",point.startOffset===0?"forward":"backward","character");
      if(sel.rangeCount && editor.contains(sel.getRangeAt(0).commonAncestorContainer))origin=sel.getRangeAt(0).cloneRange();
    }
    if(!editor.contains(origin.startContainer))origin.setStart(full.startContainer,full.startOffset);
    if(!editor.contains(origin.endContainer))origin.setEnd(full.endContainer,full.endOffset);
  } else if(!sel.isCollapsed && sel.rangeCount && editor.contains(sel.getRangeAt(0).commonAncestorContainer) &&
      sel.getRangeAt(0).isPointInRange(point.startContainer,point.startOffset)) {
    origin=sel.getRangeAt(0).cloneRange();
  }
  sel.removeAllRanges();sel.addRange(event.detail===2?origin:point);
  let dragging=false;
  function move(e) {
    if(!dragging && Math.hypot(e.clientX-event.clientX,e.clientY-event.clientY)<3)return;
    dragging=true;
    editor.classList.add("selectingText");
    if(!editor.isConnected)return finish();
    const end=caret(e),side=origin.comparePoint(end.startContainer,end.startOffset);
    if(side===0 && !origin.collapsed) {sel.removeAllRanges();sel.addRange(origin);return;}
    const anchor=origin.cloneRange();anchor.collapse(side>=0);
    sel.setBaseAndExtent(anchor.startContainer,anchor.startOffset,end.startContainer,end.startOffset);
  }
  function finish() {
    editor.classList.remove("selectingText");
    window.removeEventListener("mousemove",move,true);
    window.removeEventListener("mouseup",finish,true);
    window.removeEventListener("blur",finish);
    window.removeEventListener("pointercancel",finish,true);
  }
  window.addEventListener("mousemove",move,true);
  window.addEventListener("mouseup",finish,true);
  window.addEventListener("blur",finish);
  window.addEventListener("pointercancel",finish,true);
  return true;
}
