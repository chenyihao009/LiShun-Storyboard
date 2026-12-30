"use strict";
const scriptEditor=$("projectScript");
function scriptImage(path,name) {
  const image=document.createElement("img");
  image.dataset.scriptImage=path;
  image.alt=name || "文案配图";
  return image;
}
const scriptTags=new Set("b strong em i u s strike del br div p h1 h2 h3 h4 h5 h6 ul ol li blockquote code pre hr a table thead tbody tr td th sub sup mark span".split(" "));
function storedScriptImage(node) {
  const path=node.getAttribute("data-script-image");
  return /^assets\/[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(path || "") ? scriptImage(path,node.alt) : null;
}
function cleanScript(html,readImage=storedScriptImage) {
  const template=document.createElement("template");
  template.innerHTML=html;
  const result=document.createDocumentFragment();
  function copy(source,parent) {
    for (const node of source.childNodes) {
      if (node.nodeType===3) {
        if (!layoutWhitespace(node)) parent.append(document.createTextNode(node.data));
        continue;
      }
      if (node.nodeType!==1 || ["STYLE","SCRIPT","BUTTON","SVG","IFRAME","NOSCRIPT","OBJECT"].includes(node.tagName)) continue;
      let tag=node.tagName.toLowerCase();
      if (tag==="img") {
        const image=readImage(node);
        if (image) parent.append(image);
        continue;
      }
      if (["article","section","main"].includes(tag)) tag="div";
      if (!scriptTags.has(tag)) {copy(node,parent);continue;}
      const el=document.createElement(tag);
      if (tag==="a" && /^(https?:\/\/|mailto:)/i.test(node.getAttribute("href") || ""))
        el.setAttribute("href",node.getAttribute("href"));
      if (tag==="ol" && /^-?\d+$/.test(node.getAttribute("start") || "")) el.start=node.start;
      if (tag==="li" && node.hasAttribute("value")) el.value=node.value;
      // Copy text styling without importing the source page's layout or scripts.
      const css=node.style;
      if (css.fontWeight==="bold" || Number(css.fontWeight)>=600) el.style.fontWeight="bold";
      if (css.fontStyle==="italic") el.style.fontStyle="italic";
      const lines=css.textDecorationLine.split(" ").filter(x=>["underline","line-through"].includes(x));
      if (lines.length) el.style.textDecorationLine=lines.join(" ");
      if (/^\d+(?:\.\d+)?(?:px|pt)$/.test(css.fontSize)) el.style.fontSize=css.fontSize;
      if (css.color && CSS.supports("color",css.color)) el.style.color=css.color;
      if (css.backgroundColor && CSS.supports("color",css.backgroundColor)) el.style.backgroundColor=css.backgroundColor;
      if (["left","right","center","justify"].includes(css.textAlign)) el.style.textAlign=css.textAlign;
      if (tag==="span" && !el.style.length) {copy(node,parent);continue;}
      parent.append(el);copy(node,el);
    }
  }
  copy(template.content,result);
  return result;
}
function loadScriptEditor() {
  if (typeof book.scriptHtml==="string") scriptEditor.replaceChildren(cleanScript(book.scriptHtml));
  else scriptEditor.textContent=book.scriptText || "";
  for (const img of scriptEditor.querySelectorAll("img[data-script-image]")) {
    url({path:img.dataset.scriptImage}).then(src=>{img.src=src;}).catch(()=>{img.title="项目中缺少这张配图";});
  }
}
function storeScript(event) {
  const wrap=document.createElement("div");
  wrap.append(cleanScript(scriptEditor.innerHTML));
  const text=scriptEditor.innerText;
  if (book.scriptHtml===wrap.innerHTML && book.scriptText===text) return;
  book.scriptHtml=wrap.innerHTML;book.scriptText=text;
  // 原生文字撤销回到起点时，也还原旧项目原有的纯文本或空文案表示。
  if (event?.inputType === "historyUndo" && lastEditGroup === scriptEditor && undoSteps.length) {
    const before = JSON.parse(undoSteps.at(-1)), start = document.createElement("div");
    if (typeof before.scriptHtml === "string") start.append(cleanScript(before.scriptHtml));
    else start.textContent = before.scriptText || "";
    if (wrap.innerHTML === start.innerHTML) {
      for (const key of ["scriptHtml","scriptText"]) {
        if (Object.hasOwn(before,key)) book[key] = before[key];
        else delete book[key];
      }
    }
  }
  changed(scriptEditor);
}
scriptEditor.oninput=storeScript;

// 在剪贴板副本上把普通段落转成行内内容。直接插入 DIV/P 会让 Chrome
// 拆开光标所在段落，并可能把空行的占位 BR 也当成一次换行。
function inlineScriptParagraphs(root,{explicitBreaks,plain}={}) {
  if (root.querySelector("img,hr,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,pre,table,tr,td,th")) return false;
  root.normalize();
  const possibleDuplicates=[];
  for (const br of root.querySelectorAll("br")) {
    if (br.nextSibling?.nodeType===3 && br.nextSibling.data.startsWith("\n"))
      possibleDuplicates.push(br.nextSibling);
    const line=explicitBreaks?.has(br) || hasContentAfterBreak(br,root);
    br.replaceWith(line ? "\n" : "");
  }
  const blocks=root.querySelectorAll("div,p");
  // 相邻两段只在第二段之前插入一次换行。先标记边界，再拆容器。
  for (const block of blocks) {
    if (block.previousSibling) block.before("\n");
    if (block.nextSibling && !block.nextSibling.matches?.("div,p")) block.after("\n");
  }
  for (const block of blocks) {
    if (block.style.length) {
      const span=document.createElement("span");
      span.style.cssText=block.style.cssText;
      span.append(...block.childNodes);
      block.replaceWith(span);
    } else block.replaceWith(...block.childNodes);
  }
  // 外部 HTML 有时在 BR 后还带源码换行。仅在去重后与纯文字完全一致时才忽略它。
  if (plain && possibleDuplicates.length && root.textContent!==plain) {
    for (const node of possibleDuplicates) node.deleteData(0,1);
    if (root.textContent!==plain)
      for (const node of possibleDuplicates) node.insertData(0,"\n");
  }
  root.normalize();
  // 拖到相邻段落时只去掉选区两端的空行，保留缩进和段间空行。
  const value=root.textContent, first=value.search(/\S/);
  if (first<0) return true;
  const start=value.lastIndexOf("\n",first)+1;
  const end=value.indexOf("\n",value.trimEnd().length);
  const keep=value.slice(start,end<0 ? undefined : end);
  if (keep!==value && (plain===undefined || keep===plain)) {
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    let offset=0;
    while (walker.nextNode()) {
      const node=walker.currentNode, next=offset+node.length;
      node.data=node.data.slice(Math.max(0,start-offset),Math.max(0,start+keep.length-offset));
      offset=next;
    }
    root.normalize();
  }
  return true;
}

function prepareScriptCopy(root,explicitBreaks) {
  if (!inlineScriptParagraphs(root,{explicitBreaks})) return;
  const inline=document.createElement("span");
  inline.dataset.lishunScript="true";
  inline.style.whiteSpace="pre-wrap";
  inline.append(...root.childNodes);
  root.append(inline);
}

async function pasteScriptImages(pictures,range,fragment) {
  if (projectBusy) return;
  const folder=assets, staged=[];
  let inserted=false;
  try {
    // Keep the original selection intact while copying the clipboard files.
    await projectAction(async()=>{
      imports++;
      try {
        for (const {file,slot} of pictures) {
          const type=file.type.split("/")[1].toLowerCase();
          const ext=({"jpeg":"jpg","svg+xml":"svg","x-icon":"ico"})[type] ||
            (/^[a-z0-9]{1,8}$/.test(type) ? type : "img");
          const name=crypto.randomUUID()+"."+ext, path="assets/"+name;
          const image=scriptImage(path,file.name || "粘贴的图片");
          const src=URL.createObjectURL(file);
          staged.push({name,path,src});
          image.src=src;
          try { await image.decode(); }
          catch { throw Error("无法读取图片："+image.alt); }
          await write(folder,name,file);
          slot.replaceWith(image);
        }
      } finally { imports--; }
    });
    scriptEditor.focus({preventScroll:true});
    const selection=getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    inserted=document.execCommand("insertHTML",false,fragment.innerHTML);
    if (!inserted) throw Error("图片插入失败，请在文案中点击插入位置后再粘贴。");
    for (const item of staged) previews.set(item.path,Promise.resolve(item.src));
    storeScript();
    await save();
  } finally {
    if (!inserted) {
      await Promise.all(staged.map(async item=>{
        URL.revokeObjectURL(item.src);
        await folder.removeEntry(item.name).catch(()=>{});
      }));
    }
  }
}
scriptEditor.onpaste=e=>{
  e.preventDefault();
  const data=e.clipboardData, text=data.getData("text/plain").replace(/\r\n?/g,"\n");
  const files=clipboardFileImages(data);
  const fragment=document.createElement("div"), pictures=[];
  function imageSlot(file) {
    const slot=document.createComment("image");
    pictures.push({file,slot});return slot;
  }
  const html=data.getData("text/html");
  if (html) fragment.append(cleanScript(html,node=>{
    const stored=storedScriptImage(node);
    if (stored) {
      const local=Array.from(scriptEditor.querySelectorAll("img[data-script-image]")).find(img=>
        img.dataset.scriptImage===stored.dataset.scriptImage && img.src===node.getAttribute("src"));
      if (local) return local.cloneNode();
    }
    const file=embeddedClipboardImage(node.getAttribute("src"),pictures.length+1) || files.shift();
    return file ? imageSlot(file) : document.createTextNode(node.alt || "");
  }));
  if (!fragment.textContent.trim() && !fragment.querySelector("img") && !pictures.length)
    for (const file of files) fragment.append(imageSlot(file));
  if (pictures.length) {
    const selection=getSelection();
    if (selection.rangeCount && scriptEditor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      const range=selection.getRangeAt(0).cloneRange();
      run(()=>pasteScriptImages(pictures,range,fragment));
    }
    return;
  }
  const explicitMarkdown=data.getData("text/markdown");
  const markdown=explicitMarkdown || text;
  const hasMarkdown=/(?:^|\n) {0,3}(?:#{1,6} |[-*+] |\d+[.)] |> |\x60{3})|\*\*[^\n]+?\*\*|__[^\n]+?__|~~[^\n]+?~~/.test(markdown);
  // 自己复制的文案已有格式，编号等普通文字不要再次转成 Markdown 列表。
  const parseMarkdown=explicitMarkdown || (hasMarkdown && !html.includes("data-lishun-script="));
  if (parseMarkdown && !fragment.querySelector("h1,h2,h3,h4,h5,h6,strong,b,em,i,u,s,del,ul,ol,blockquote,code,pre,table,a,img,[style]"))
    fragment.replaceChildren(cleanScript(marked.parse(markdown,{breaks:true}),()=>null));
  if (!fragment.hasChildNodes() && text.includes("\n")) fragment.textContent=text;
  if (fragment.textContent.trim() || fragment.querySelector("img,hr")) {
    inlineScriptParagraphs(fragment,{plain:text});
    document.execCommand("insertHTML",false,fragment.innerHTML);
    storeScript();
  } else if (text) document.execCommand("insertText",false,text);
};
scriptEditor.ondrop=e=>e.preventDefault();
const scriptTools=document.querySelector(".scriptTools");
const formatSelector = "#projectScript,.cellText[contenteditable=true]";
let formatTarget=null, formatRange=null, dragPoint=null, positioningFrame=0;
function applyTextFormat(command,value=null) {
  if (!formatTarget?.isConnected || !formatTarget.isContentEditable || !formatTarget.getClientRects().length ||
      !formatRange || formatRange.collapsed || !formatTarget.contains(formatRange.commonAncestorContainer)) return;
  const sel=getSelection();
  formatTarget.focus({preventScroll:true});
  sel.removeAllRanges();sel.addRange(formatRange);
  document.execCommand("styleWithCSS",false,command==="foreColor");
  const applied=document.execCommand(command,false,value);
  document.execCommand("styleWithCSS",false,false);
  updateScriptTools();
  return applied;
}
for (const b of scriptTools.querySelectorAll("[data-script-command]")) {
  b.onmousedown=e=>e.preventDefault();
  b.onclick=()=>applyTextFormat(b.dataset.scriptCommand);
}
// 文案和分镜表共用本机色板。只记录实际应用的颜色，调色过程不占用历史。
const colorToggle=$("colorToggle"), textPalette=$("textPalette"), customColor=$("textColor");
const recentColorKey="lishun-recent-text-colors";
let recentColors=[], paletteTimer=0;
function currentTextColor() {
  return recentColors[0] || "#bf2929";
}
function setRecentColors(colors) {
  recentColors=[...new Set(colors)].slice(0,10);
  customColor.value=currentTextColor();
  colorToggle.style.setProperty("--swatch",customColor.value);
  $("colorValue").textContent=customColor.value.toUpperCase();
  paintColors($("recentTextColors"),recentColors);
}
function loadRecentColors() {
  let saved;
  try {saved=JSON.parse(localStorage.getItem(recentColorKey));} catch {}
  const valid=Array.isArray(saved) ? saved.filter(c=>typeof c==="string" && /^#[0-9a-f]{6}$/i.test(c)) : [];
  setRecentColors(valid.map(c=>c.toLowerCase()));
}
function closeTextPalette() {
  clearTimeout(paletteTimer);
  paletteTimer=0;
  if(textPalette.hidden)return;
  textPalette.hidden=true;
  colorToggle.setAttribute("aria-expanded","false");
}
function chooseTextColor(color) {
  closeTextPalette();
  if(!applyTextFormat("foreColor",color))return;
  setRecentColors([color,...recentColors]);
  try {localStorage.setItem(recentColorKey,JSON.stringify(recentColors));} catch {}
}
function paintColors(row,colors) {
  row.replaceChildren(...colors.map(color=>{
    const swatch=make("button");
    swatch.title=color.toUpperCase();
    swatch.setAttribute("aria-label",swatch.title);
    swatch.style.setProperty("--swatch",color);
    swatch.onclick=()=>chooseTextColor(color);
    return swatch;
  }));
}
function positionTextPalette() {
  if(textPalette.hidden)return;
  const bar=scriptTools.getBoundingClientRect(), selection=formatRange.getBoundingClientRect();
  const edge=6*workspaceZoom;
  // 尽量同时避开工具条和选区，长选区占满窗口时优先保留工具条。
  let above=Math.min(bar.top,selection.top), below=Math.max(bar.bottom,selection.bottom);
  textPalette.classList.remove("compact");
  textPalette.style.maxHeight="";
  const room=Math.max(above,innerHeight-below)-2*edge;
  if(textPalette.getBoundingClientRect().height>room){
    textPalette.classList.add("compact");
    if(textPalette.getBoundingClientRect().height>room){
      above=bar.top;below=bar.bottom;
      textPalette.style.maxHeight=(Math.max(above,innerHeight-below)-2*edge)/workspaceZoom+"px";
    }
  }
  const menu=textPalette.getBoundingClientRect();
  const left=Math.max(edge,Math.min(bar.right-menu.width,innerWidth-menu.width-edge));
  const top=above>=menu.height+2*edge ? above-menu.height-edge : below+edge;
  textPalette.style.left=left/workspaceZoom+"px";
  textPalette.style.top=top/workspaceZoom+"px";
}
loadRecentColors();
window.addEventListener("storage",event=>{if(event.key===recentColorKey)loadRecentColors();});
paintColors($("basicTextColors"),["#000000","#737373","#ffffff","#ff0000","#f97316","#eab308","#15803d","#0284c7","#1d4ed8","#9333ea"]);
colorToggle.onmousedown=e=>{
  e.preventDefault();
  if(e.detail===2)closeTextPalette();
};
textPalette.onmousedown=e=>e.preventDefault();
function openTextPalette() {
  paletteTimer=0;
  if(scriptTools.hidden || !formatRange)return;
  textPalette.hidden=false;
  colorToggle.setAttribute("aria-expanded","true");
  positionTextPalette();
}
colorToggle.onclick=e=>{
  if(e.detail>1)return;
  if(!textPalette.hidden || paletteTimer)return closeTextPalette();
  // 给鼠标双击留出时间，避免快速套用颜色时闪出色板。键盘操作立即展开。
  if(e.detail===0)openTextPalette();
  else paletteTimer=setTimeout(openTextPalette,160);
};
colorToggle.ondblclick=e=>{
  e.preventDefault();
  chooseTextColor(currentTextColor());
};
customColor.onchange=()=>chooseTextColor(customColor.value);
document.addEventListener("keydown",e=>{
  if(e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code==="KeyC" || e.key.toLowerCase()==="c") &&
      !e.defaultPrevented && !e.isComposing && e.keyCode!==229 && !projectBusy &&
      document.activeElement?.matches(formatSelector)){
    // 键盘选区可能刚刚变化，不能使用上一帧工具条保存的选区。
    updateScriptTools();
    if(!formatRange?.toString())return;
    e.preventDefault();
    if(!e.repeat)chooseTextColor(currentTextColor());
    return;
  }
  if(textPalette.hidden && !paletteTimer)return;
  if(e.key==="Escape"){
    e.preventDefault();e.stopImmediatePropagation();
    if(textPalette.contains(document.activeElement))colorToggle.focus({preventScroll:true});
    closeTextPalette();
  } else if(!scriptTools.contains(e.target))closeTextPalette();
},true);
function updateScriptTools() {
  const sel=getSelection();
  const editor=document.activeElement?.closest(formatSelector);
  if (scriptTools.contains(document.activeElement) && formatTarget?.getClientRects().length) return positionTextPalette();
  if (!editor || !sel.rangeCount || sel.isCollapsed ||
      !editor.contains(sel.anchorNode) || !editor.contains(sel.focusNode)) {
    closeTextPalette();scriptTools.hidden=true;formatRange=null;formatTarget=null;return;
  }
  formatTarget=editor;formatRange=sel.getRangeAt(0).cloneRange();
  // Use the moving end of the selection so reverse drags and keyboard selections work too.
  const end=document.createRange();
  end.setStart(sel.focusNode,sel.focusOffset);end.collapse(true);
  const line=end.getClientRects()[0] || sel.getRangeAt(0).getBoundingClientRect();
  const bounds=editor.getBoundingClientRect();
  if (line.bottom<=bounds.top || line.top>=bounds.bottom || !line.height) {closeTextPalette();scriptTools.hidden=true;return;}
  scriptTools.hidden=false;
  for (const b of scriptTools.querySelectorAll("[data-script-command]"))
    b.setAttribute("aria-pressed",String(document.queryCommandState(b.dataset.scriptCommand)));
  const {width,height}=scriptTools.getBoundingClientRect();
  const nearLine=dragPoint && dragPoint.y>=line.top-4 && dragPoint.y<=line.bottom+4;
  const x=nearLine ? dragPoint.x : line.left;
  const above=line.top-height-7;
  let left=Math.max(6,Math.min(innerWidth-width-6,x-width/2));
  let top=Math.max(6,Math.min(innerHeight-height-6,above>=6 ? above : line.bottom+7));
  // 分镜表里不压住格子工具条：挨着它的右边放，放不下就换到文字下方。
  const bar=$("cellBar"), taken=bar.hidden || bar.style.visibility==="hidden" ? null : bar.getBoundingClientRect();
  if (taken?.width && left<taken.right+6 && left+width>taken.left-6 && top<taken.bottom+4 && top+height>taken.top-4) {
    if (taken.right+6+width<=innerWidth-6) { left=taken.right+6; top=taken.top+(taken.height-height)/2; }
    else top=Math.min(innerHeight-height-6,line.bottom+7);
  }
  scriptTools.style.left=left/workspaceZoom+"px";
  scriptTools.style.top=top/workspaceZoom+"px";
  positionTextPalette();
}
function placeScriptTools() {
  if (!positioningFrame) positioningFrame=requestAnimationFrame(()=>{
    positioningFrame=0;updateScriptTools();
  });
}
document.addEventListener("pointermove",e=>{
  if(e.buttons===1 && e.target.closest(formatSelector)){dragPoint={x:e.clientX,y:e.clientY};placeScriptTools();}
});
document.addEventListener("keydown",()=>{dragPoint=null;});
document.addEventListener("scroll",()=>{dragPoint=null;placeScriptTools();},{passive:true,capture:true});
document.addEventListener("selectionchange",placeScriptTools);
document.addEventListener("focusin",placeScriptTools);
document.addEventListener("pointerdown",e=>{
  if ((!textPalette.hidden || paletteTimer) && !textPalette.contains(e.target) && e.target!==colorToggle) closeTextPalette();
  if (e.target.closest(formatSelector)) dragPoint={x:e.clientX,y:e.clientY};
  else if (!scriptTools.contains(e.target)) scriptTools.hidden=true;
});
window.addEventListener("resize",placeScriptTools);

/* 文案视图的宽度是本机工作台偏好，拖动两侧时保持纸面居中。 */
const scriptFrame=scriptEditor.closest(".scriptFrame");
const scriptWidthKey="lishun-script-width:"+location.pathname;
let scriptWidth=null;
try {
  const stored=Number(localStorage.getItem(scriptWidthKey));
  if(Number.isFinite(stored) && stored>0) scriptWidth=stored;
} catch {}
function showScriptWidth(width) {
  if(width===null) scriptFrame.style.removeProperty("--script-width");
  else scriptFrame.style.setProperty("--script-width",width+"px");
}
function saveScriptWidth(width) {
  scriptWidth=width;
  showScriptWidth(width);
  try {
    if(width===null) localStorage.removeItem(scriptWidthKey);
    else localStorage.setItem(scriptWidthKey,String(width));
  } catch {}
}
function clampScriptWidth(width) {
  const view=scriptFrame.parentElement,style=getComputedStyle(view);
  const max=view.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
  return Math.min(max,Math.max(320,Math.round(width)));
}
showScriptWidth(scriptWidth);
for(const edge of scriptFrame.querySelectorAll(".scriptEdge")) {
  const side=edge.classList.contains("right")?1:-1;
  edge.onclick=e=>{if(e.detail===0)saveScriptWidth(null);};
  edge.ondblclick=()=>saveScriptWidth(null);
  edge.onkeydown=e=>{
    if(e.key!=="ArrowLeft" && e.key!=="ArrowRight")return;
    e.preventDefault();
    const delta=e.key==="ArrowRight"?24:-24;
    saveScriptWidth(clampScriptWidth(scriptFrame.getBoundingClientRect().width/workspaceZoom+side*delta));
  };
  edge.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary)return;
    e.preventDefault();
    const startX=e.clientX,startWidth=scriptFrame.getBoundingClientRect().width/workspaceZoom;
    let next=scriptWidth;
    function move(event) {
      if(event.pointerId!==e.pointerId)return;
      next=clampScriptWidth(startWidth+side*2*(event.clientX-startX)/workspaceZoom);
      showScriptWidth(next);
    }
    function finish(event) {
      if(event.pointerId!==e.pointerId)return;
      edge.removeEventListener("pointermove",move);
      edge.removeEventListener("pointerup",finish);
      edge.removeEventListener("lostpointercapture",finish);
      edge.removeEventListener("pointercancel",finish);
      if(event.type==="pointerup")saveScriptWidth(next);
      else showScriptWidth(scriptWidth);
    }
    edge.setPointerCapture(e.pointerId);
    edge.addEventListener("pointermove",move);
    edge.addEventListener("pointerup",finish);
    edge.addEventListener("lostpointercapture",finish);
    edge.addEventListener("pointercancel",finish);
  };
}
