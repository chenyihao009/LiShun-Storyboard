"use strict";

// 软件开着的时候，AI 或别的程序可能直接改了「分镜项目.json」。
// 存盘前先看磁盘上的文件有没有变：没变就照常写；变了就把两边的改动合到一起再写。
// 两边改了同一处时，保留软件里的内容，外部那份另存一份，不丢任何一边。
const diskText = new WeakMap();   // 项目文件夹 → 上次读到或写进去的项目文件原文
let lastTyping = 0, composing = false, pressing = false;
document.addEventListener("input",() => { lastTyping = Date.now(); },true);
document.addEventListener("compositionstart",() => { composing = true; },true);
document.addEventListener("compositionend",() => { composing = false; },true);
document.addEventListener("pointerdown",() => { pressing = true; },true);
for (const type of ["pointerup","pointercancel","dragend"]) window.addEventListener(type,() => { pressing = false; },true);

function sameValue(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=="object" || typeof b!=="object" || Array.isArray(a)!==Array.isArray(b)) return false;
  const keys = Object.keys(a).filter(k=>a[k]!==undefined), other = Object.keys(b).filter(k=>b[k]!==undefined);
  return keys.length===other.length && keys.every(k=>sameValue(a[k],b[k]));
}
const isRecord = v => !!v && typeof v==="object" && !Array.isArray(v);
const hasIds = list => Array.isArray(list) && list.every(v=>isRecord(v) && typeof v.id==="string") && new Set(list.map(v=>v.id)).size===list.length;

// 三方合并：base 是上次一致时的内容，mine 是软件里的，theirs 是磁盘上的。
const wholeValues = new Set(["words","pictures","script"]);   // 文字和颜色、图片和采用的那张、文案的两种格式，都要成套取
function mergeValue(base,mine,theirs,notes,key) {
  if (sameValue(mine,theirs) || sameValue(base,theirs)) return mine;
  if (sameValue(base,mine)) return theirs;
  if (!wholeValues.has(key)) {
    if (isRecord(mine) && isRecord(theirs)) {
      const from = isRecord(base) ? base : {}, out = {};
      for (const k of new Set([...Object.keys(mine),...Object.keys(theirs)])) {
        const value = mergeValue(from[k],mine[k],theirs[k],notes,k);
        if (value!==undefined) out[k] = value;
      }
      return out;
    }
    if (hasIds(mine) && hasIds(theirs) && (base===undefined || hasIds(base))) return mergeList(base || [],mine,theirs,notes);
  }
  notes.conflicts++;
  return mine===undefined ? theirs : mine;   // 一边删、一边改：留下改过的
}
function mergeList(base,mine,theirs,notes) {
  const index = list => new Map(list.map(v=>[v.id,v]));
  const from = index(base), a = index(mine), b = index(theirs), kept = new Map();
  for (const id of new Set([...a.keys(),...b.keys()])) {
    const value = mergeValue(from.get(id),a.get(id),b.get(id),notes);
    if (value!==undefined) kept.set(id,value);
  }
  // 顺序：软件里没调过顺序，就用外部的；调过就用软件里的。对方新增的项跟在它原来的前一项后面。
  const common = list => list.map(v=>v.id).filter(id=>from.has(id) && a.has(id) && b.has(id));
  const moved = !sameValue(common(mine),common(base));
  const [lead,rest] = moved ? [mine,theirs] : [theirs,mine];
  const order = lead.map(v=>v.id).filter(id=>kept.has(id));
  rest.forEach(({id},i) => {
    if (!kept.has(id) || order.includes(id)) return;
    let at = -1;
    for (let j=i-1; j>=0 && at<0; j--) at = order.indexOf(rest[j].id);
    order.splice(at+1,0,id);
  });
  return order.map(id=>kept.get(id));
}

// 合并时按镜头和栏目的编号对应，不按位置，这样一边加列、一边改字也不会串格。
function splitCell(cell) {
  const {text,textRuns,images,pick,...rest} = cell;
  return {...rest,words:{text,textRuns},pictures:{images,pick}};
}
function joinCell({words,pictures,...rest}) {
  const cell = {...words,...pictures,...rest};
  if (cell.textRuns===undefined) delete cell.textRuns;
  return cell;
}
function splitBoard(content) {
  const {rows,...rest} = content;
  if (!hasIds(rest.cols) || !hasIds(rows)) throw Error("镜头或栏目的编号重复。");
  return {...rest,rows:rows.map(({cells,shotCell,...shot})=>({...shot,shotCell:splitCell(shotCell),
    cells:Object.fromEntries(cells.map((cell,i)=>[rest.cols[i].id,splitCell(cell)]))}))};
}
function joinBoard(content) {
  const ids = new Set(content.cols.map(col=>col.id));
  // 一边删了整列，另一边正好改了这一列：合不起来，交给上一层保留软件里的内容。
  if (content.rows.some(shot=>Object.keys(shot.cells).some(id=>!ids.has(id)))) throw Error("栏目已删除。");
  return {...content,rows:content.rows.map(({cells,shotCell,...shot})=>({...shot,shotCell:joinCell(shotCell),
    cells:content.cols.map(col=>cells[col.id] ? joinCell(cells[col.id]) : newCell())}))};
}
function splitProject(source) {
  const project = structuredClone(source), out = {lists:{}};
  ensureBoardLayout(project);
  const {versions,modifiedAt,...rest} = project;
  for (const [kind,{keys}] of Object.entries(versionTypes)) {
    const list = versionList(project,kind), current = {};
    for (const key of keys) if (Object.hasOwn(rest,key)) { current[key] = rest[key]; delete rest[key]; }
    out.lists[kind] = {active:list.active,stored:!!versions?.[kind],items:list.items.map(({content,...item}) => {
      const body = item.id===list.active ? current : content;
      if (kind!=="board") return {...item,script:body};
      ensureBoardLayout(body);
      return {...item,board:splitBoard(body)};
    })};
  }
  return {...out,rest};
}
function mergeProject(base,mine,theirs,notes={conflicts:0}) {
  const [from,a,b] = [base,mine,theirs].map(splitProject);
  const out = mergeValue(from.rest,a.rest,b.rest,notes);
  const merged = {...out};
  for (const kind of Object.keys(versionTypes)) {
    const items = mergeList(from.lists[kind].items,a.lists[kind].items,b.lists[kind].items,notes);
    // 正在看的那一版不变，外部新加的版本只是多一个标签。
    const active = [a,b].map(p=>p.lists[kind].active).find(id=>items.some(v=>v.id===id));
    if (!active) throw Error("没有可用的版本。");
    const list = {active,items:items.map(({script,board,...item}) => {
      const body = kind==="board" ? joinBoard(board) : script;
      if (item.id!==active) return {...item,content:body};
      Object.assign(merged,body);
      return item;
    })};
    if (a.lists[kind].stored || b.lists[kind].stored) (merged.versions ??= {})[kind] = list;
  }
  merged.modifiedAt = Date.now();
  if (!validProject(merged)) throw Error("合并后的项目格式不完整。");
  return merged;
}
function validProject(project) {
  return valid(project) && validVideoLibrary(project.videos) && validMediaSources(project.mediaSources) && validWhiteboard(project.whiteboard);
}

async function readDisk(folder) {
  try { return await (await (await folder.getFileHandle(bookFile)).getFile()).text(); }
  catch (error) { if (error.name==="NotFoundError") return null; throw error; }
}
async function keepOutsideCopy(text) {
  const now = new Date(), two = n => String(n).padStart(2,"0");
  const name = "分镜项目_外部版本_"+now.getFullYear()+two(now.getMonth()+1)+two(now.getDate())+"_"+two(now.getHours())+two(now.getMinutes())+two(now.getSeconds())+".json";
  // 从启动器打开的项目只能写固定的几种文件，这时改为下载。
  try { await write(root,name,text); return "项目文件夹的「"+name+"」"; }
  catch { download(new Blob([text],{type:"application/json"}),name); return "下载文件夹的「"+name+"」"; }
}
// 正在打字、开着窗口或放素材时，先不动画面，等空下来再合并。
function busyEditing() {
  if (projectBusy) return false;
  if ($("dialog").open || $("imageViewer").open || imports) return true;
  if (document.hidden) return false;
  return composing || pressing || Date.now()-lastTyping<3000;
}

// 返回 "same"（磁盘没变）、"wait"（变了，等一下再合）、"taken"（已合并进来）。
async function takeOutside(force=false) {
  const folder = root, known = diskText.get(folder);
  if (known===undefined || folder instanceof DraftFolder) return "same";
  let text;
  try { text = await readDisk(folder); }
  catch { await new Promise(resolve=>setTimeout(resolve,500)); text = await readDisk(folder); }   // 别的程序正占着文件
  if (text===null || text===known) return "same";
  let theirs = parseProject(text);
  if (!theirs) {
    await new Promise(resolve=>setTimeout(resolve,500));   // 可能正写到一半
    text = await readDisk(folder);
    if (text===null || text===known) return "same";
    theirs = parseProject(text);
  }
  if (!force && busyEditing()) return "wait";
  const notes = {conflicts:0}, before = book, base = JSON.parse(known);
  let merged = null;
  if (theirs) try { merged = mergeProject(base,before,theirs,notes); } catch { merged = null; }
  if (!merged || notes.conflicts) {
    const place = await keepOutsideCopy(text);
    if (root!==folder) return "same";
    // 存备份时可能又改了几个字，用最新内容再合一次。
    if (merged) merged = mergeProject(base,book,theirs);
    message(merged ? "同一处两边都改过，保留软件里的内容。外部版本存在"+place : "外部写入的项目文件无法读取，已存到"+place+"。软件里的内容不变",true);
  }
  diskText.set(folder,text);
  if (!merged) return "same";
  if (showMerged(merged,base,theirs) && !notes.conflicts) message("已合并外部对项目文件的修改");
  return "taken";
}
function parseProject(text) {
  try {
    const project = JSON.parse(text);
    return project?.id===book.id && validProject(project) ? project : null;
  } catch { return null; }
}

// 表格重画后，把光标放回原来那一格的原来位置，可以接着打字。
function caretOffset(field) {
  const sel = getSelection();
  if (!field?.matches("#grid .cellText") || !sel.rangeCount || !field.contains(sel.focusNode)) return null;
  const range = document.createRange();
  range.selectNodeContents(field);
  range.setEnd(sel.focusNode,sel.focusOffset);
  return range.toString().length;
}
function restoreCaret(field,offset) {
  if (!field) return;
  field.focus({preventScroll:true});
  const walker = document.createTreeWalker(field,NodeFilter.SHOW_TEXT);
  for (let node=walker.nextNode(); node; node=walker.nextNode()) {
    if (offset<=node.length) { getSelection().collapse(node,offset); return; }
    offset -= node.length;
  }
  getSelection().selectAllChildren(field);
  getSelection().collapseToEnd();
}

function showMerged(merged,base,theirs) {
  const plain = ({modifiedAt,...rest}) => rest;
  const old = structuredClone(book);
  if (sameValue(plain(old),plain(merged))) return false;
  const place = selectedPlace(), shotId = old.rows[place?.index]?.id, colId = boardColumns(old)[place?.column]?.id;
  // 撤销记录也合进外部的修改，免得按一次 Ctrl+Z 就把外部写的内容退掉。
  for (const steps of [undoSteps,redoSteps]) steps.forEach((step,i) => {
    try { const {modifiedAt,...content} = mergeProject(base,JSON.parse(step),theirs); steps[i] = JSON.stringify(content); } catch { /* 这一步保持原样 */ }
  });
  book = merged;
  currentSnapshot = contentSnapshot();
  endEditGroup();
  clearBoardSelection();
  if (versionTypes.script.keys.some(key=>!sameValue(old[key],book[key]))) loadScriptEditor();
  showProjectName();
  const typingAt = caretOffset(document.activeElement);
  const shot = book.rows.find(row=>row.id===shotId);
  selected = shot && boardCells(shot)[boardColumns(book).findIndex(col=>col.id===colId)];
  uploadCell = null;
  draw();
  if (typingAt!==null && selected) restoreCaret(selectedPlace()?.td.querySelector(".cellText"),typingAt);
  if (!$("videoView").hidden) refreshVideoAfterUndo();
  if (!$("whiteboardView").hidden) paintWhiteboard();
  refreshHistoryButtons();
  return true;
}
