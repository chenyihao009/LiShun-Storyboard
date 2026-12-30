"use strict";

// 导出窗口按页面分开：分镜表页导出分镜表，文案页导出文案，视频页导出视频。
// 分镜表页先是整体导出，再往下才是「筛选原图」，平时收着。
// 在分镜表里选好再按右键，可以直接下载选中的原图，不经过窗口。
const originalsMemoryKey="lishun-export-originals";
const originalScopes=[
  ["adopted","采用的图片"],
  ["chosen","选中的图片"],
  ["final","已定稿的图片"],
  ["all","全部候选图片"]
];
function originalsMemory() {
  let saved;
  try {saved=JSON.parse(localStorage.getItem(originalsMemoryKey));} catch {}
  const scope=["adopted","final","all"].includes(saved?.scope) ? saved.scope : "adopted";
  // 记的是「不要哪几列」，新加的列默认会一起导出。
  return {scope,off:Array.isArray(saved?.off) ? saved.off : []};
}

/* ---------- 要导出哪些图 ---------- */
function originalItems() {
  const items=[];
  for(const [r,shot] of book.rows.entries())for(const [k,cell] of boardCells(shot).entries())
    for(const [index,image] of cell.images.entries())items.push({r,k,shot,cell,index,image});
  return items;
}
// 选中的东西：图片优先，其次是多选的格、选中的行、单独一格。
function chosenOriginals(items) {
  const adopted=item=>item.index===item.cell.pick;
  if(candidateSelection?.images.size)return items.filter(item=>candidateSelection.images.has(item.image));
  if(pickedCells.size>1)return items.filter(item=>pickedCells.has(item.cell) && adopted(item));
  if(pickedRows.size)return items.filter(item=>pickedRows.has(item.shot) && adopted(item));
  return items.filter(item=>item.cell===selected && adopted(item));
}
// 文件名按「镜号_列名」。镜号的名字排不出分镜顺序时，前面补行号。
function originalNames(items) {
  const byName=new Intl.Collator("zh",{numeric:true});
  const shots=book.rows.map(shot=>safe(shot.name));
  const inOrder=shots.every((name,i)=>!i || byName.compare(shots[i-1],name)<0);
  const digits=Math.max(2,String(book.rows.length).length), columns=boardColumns(book);
  const perCell=new Map(), used=new Set();
  for(const {cell} of items)perCell.set(cell,(perCell.get(cell) || 0)+1);
  return items.map(({r,k,cell,index,image})=>{
    // 扩展名看项目里真正的文件，不看显示的名字；只认图片和视频格式。
    const kind=image.video ? clipExtensions : /\.(?:png|jpe?g|webp|gif|bmp|avif|svg|tiff?)$/i;
    const ext=(originalPath(image).match(kind) || originalName(image).match(kind) || [""])[0];
    const stem=(inOrder ? "" : String(r+1).padStart(digits,"0")+"_")+shots[r].slice(0,40)+"_"+safe(columns[k].name).slice(0,40)+
      (perCell.get(cell)>1 ? "_V"+(index+1) : "");
    let name=stem+ext;
    for(let n=2;used.has(name.toLowerCase());n++)name=stem+"_"+n+ext;
    used.add(name.toLowerCase());
    return name;
  });
}
async function originalFile({shot,k,image}) {
  try {return await originalOf(image);}
  catch(error) {throw Error("读取「"+shot.name+" · "+boardColumns(book)[k].name+" · "+originalName(image)+"」失败。"+error.message);}
}
const exportChosen=()=>exportOriginals(chosenOriginals(originalItems()));
const originalUnit=items=>items.some(({image})=>image.video) ? " 个原文件" : " 张原图";
function exportOriginals(items) {
  const names=originalNames(items);
  if(items.length===1)return projectAction(async()=>{
    await save();
    download(await originalFile(items[0]),names[0]);
    $("dialog").close();
    message("已导出 "+names[0]);
  });
  return exportZipArchive("导出原图",exportName("原图","zip"),null,async()=>{
    const entries=[];
    for(const [i,item] of items.entries())entries.push([names[i],await originalFile(item)]);
    return entries;
  },"已导出 "+items.length+originalUnit(items));
}

/* ---------- 窗口里的几块 ---------- */
function exportOption(title,note,fn) {
  const b=button("",()=>projectAction(async()=>{
    await save();
    await fn();
    $("dialog").close();
  }),"option");
  b.append(make("strong","",title),make("small","",note));
  return b;
}
function exportRow(title,note,fn) {
  const b=button("",fn,"exportRow quiet");
  b.append(make("span","",title),make("small","",note),icon("right"));
  return b;
}
function picturePair(kind) {
  const fn=kind==="文案" ? scriptPictures : screenshots;
  const version=activeItem(versionList(book,kind==="文案" ? "script" : "board")).name;
  const row=make("div","optionPair"), title=make("div","optionTitle");
  title.append(make("strong","",kind+"图片"),make("small","","当前版本「"+version+"」"));
  const skip=kind==="分镜表" ? collapsedShotOption() : null;
  if(skip)title.append(skip);
  row.append(title,
    exportOption("智能导出","按内容分页 · 每张 PNG 不超过 4 MiB",()=>fn(false,skip?.control.checked)),
    exportOption("长图导出","合成一张 PNG",()=>fn(true,skip?.control.checked)));
  return row;
}
function exportWindow(title,...items) {
  modal(title,...items);
  $("dialog").classList.add("exportDialog");
  $("dialog").addEventListener("close",()=>$("dialog").classList.remove("exportDialog"),{once:true});
}

// 按列和范围筛选原图。
function originalsForm() {
  const all=originalItems(), chosen=chosenOriginals(all), memory=originalsMemory();
  if(!all.length)return [make("p","hint","当前分镜表没有图片。")];
  const columns=boardColumns(book).map((column,k)=>({column,k})).filter(({k})=>all.some(item=>item.k===k));
  const on=new Set(columns.filter(({column})=>pickedColumns.size ? pickedColumns.has(column) : !memory.off.includes(column.name)).map(({k})=>k));
  // 用户点了没有图片的列，就如实说没有图，不要自作主张换成别的列。
  if(!on.size && !pickedColumns.size)for(const {k} of columns)on.add(k);
  let scope=memory.scope;

  const inColumns=item=>on.has(item.k);
  const pick={
    adopted:()=>all.filter(item=>inColumns(item) && item.index===item.cell.pick),
    chosen:()=>chosen,
    final:()=>all.filter(item=>inColumns(item) && item.cell.locked && item.index===item.cell.pick),
    all:()=>all.filter(inColumns)
  };
  const chips=make("div","chips"), radios=make("div","scopeList"), tip=make("p","hint exportTip");
  chips.setAttribute("role","group");chips.setAttribute("aria-label","列");
  radios.setAttribute("role","radiogroup");radios.setAttribute("aria-label","范围");
  const go=button("",()=>{
    if(scope!=="chosen") {
      const names=new Set(columns.map(({column})=>column.name));
      const off=[...memory.off.filter(name=>!names.has(name)),...columns.filter(({k})=>!on.has(k)).map(({column})=>column.name)];
      try {localStorage.setItem(originalsMemoryKey,JSON.stringify({scope,off}));} catch {}
    }
    return exportOriginals(pick[scope]());
  },"primary exportGo");
  for(const {column,k} of columns) {
    const chip=make("button","chip",column.name);
    chip.onclick=()=>{
      if(on.has(k))on.delete(k); else on.add(k);
      paint();
    };
    chip.dataset.column=k;
    chips.append(chip);
  }
  for(const [key,label] of originalScopes) {
    const option=make("label","scopeOption"), input=make("input");
    input.type="radio";input.name="originalScope";input.value=key;
    input.onchange=()=>{scope=key;paint();};
    option.append(input,make("span","",label),make("small",""));
    radios.append(option);
  }
  function paint() {
    // 「选中的图片」已经指明了是哪几张，列不再起作用。
    for(const chip of chips.children) {
      chip.setAttribute("aria-pressed",String(on.has(Number(chip.dataset.column))));
      chip.disabled=scope==="chosen";
    }
    for(const option of radios.children) {
      const input=option.querySelector("input"), count=pick[input.value]().length;
      input.checked=input.value===scope;
      input.disabled=!count && input.value!==scope;
      option.querySelector("small").textContent=count+" 张";
    }
    const items=pick[scope](), names=originalNames(items);
    go.disabled=!items.length;
    go.textContent=items.length ? "导出 "+items.length+originalUnit(items) : "没有图片";
    tip.textContent=!items.length ? (on.size ? "这个范围没有图片" : pickedColumns.size ? "选中的列没有图片" : "未选择列")
      : items.length===1 ? names[0]
      : "ZIP · "+names.slice(0,2).join("、")+(names.length>2 ? "…" : "");
  }
  paint();
  return [make("h3","formLabel","列"),chips,make("h3","formLabel","范围"),radios,go,tip];
}

function originalsFilter() {
  const box=make("details","exportFilter"), head=make("summary","exportRow");
  head.append(make("span","","筛选原图"),make("small","","按列、范围"),icon("right"));
  box.append(head,...originalsForm());
  return box;
}

// 在哪个页面，就只导出那个页面的内容。「打包项目」是整个项目，每个页面都有。
function openExport() {
  // 白板没有自己的导出，直接打开打包。
  if(!$("whiteboardView").hidden)return packProject();
  const more=make("div","exportMore"), pack=exportRow("打包项目","ZIP",packProject);
  if(!$("videoView").hidden || !$("scriptView").hidden) {
    more.append(pack);
    return exportWindow("导出",...($("videoView").hidden ? [picturePair("文案")] : videoExportOptions()),more);
  }
  const columns=boardColumns(book).filter(column=>pickedColumns.has(column));
  if(columns.length)more.append(exportRow("所选 "+columns.length+" 列的图片和文字","ZIP",()=>exportColumnAssets(columns)));
  more.append(pack,originalsFilter());
  exportWindow("导出",picturePair("分镜表"),more);
}
$("export").onclick=()=>run(openExport);
