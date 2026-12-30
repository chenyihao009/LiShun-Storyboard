"use strict";

const AI_FORMAT = "lishun-ai/1";
const manifestName = "分镜导入.json";
const validId = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value);

function ensureAiIds(project) {
  let assigned = false;
  for (const [items, prefix] of [[project.rows, "S"], [project.cols, "C"]]) {
    const used = new Set(items.filter(item => item.id).map(item => item.id));
    let serial = 1;
    for (const item of items) {
      if (item.id) continue;
      let id;
      do { id = prefix + String(serial++).padStart(3, "0"); } while (used.has(id));
      item.id = id;
      used.add(id);
      assigned = true;
    }
  }
  return assigned;
}

function aiBrief() {
  const column = book.cols.find(col => col.visual) || book.cols[0];
  const example = {
    format: AI_FORMAT, projectId: book.id, batchId: "round-" + crypto.randomUUID().slice(0,8),
    newShots: [], updates: [{shot: book.rows[0]?.id || "S001", column: column.id, text: "画面说明", images: ["images/候选图.png"]}]
  };
  if (!book.rows.length) example.newShots.push({id:"S001", name:"镜01"});
  const context = {
    project: book.name,
    columns: boardColumns(book).map(({id,name}) => ({id,name})),
    shots: book.rows.map(row => ({id:row.id, name:row.name, cells:boardCells(row).map((cell,i) => ({
      column:boardColumns(book)[i].id, text:cell.text, locked:cell.locked,
      candidates:cell.images.map(img=>img.name), selected:cell.images[cell.pick]?.name || null
    }))}))
  };
  return [
    "请按理顺分镜 v1 格式交付这轮分镜修改。返回可直接粘贴的 JSON，或将 JSON 命名为“分镜导入.json”，与实际生成的图片放在同一交付文件夹。只提交本轮涉及的格子。",
    "每批用新的 batchId，原批重试沿用原 ID。projectId 原样保留。用 shot 和 column 的固定 ID 分配。新增镜头先在 newShots 声明唯一 id 和 name。ID 使用英文字母、数字、下划线或短横线。每格只写一条 update。",
    "text 可省略，提供时替换该格文字，空字符串表示清空。images 可省略，其顺序即候选顺序。填写实际随包交付的文件相对路径，以 / 分隔；粘贴 JSON 并多选散图时只填文件名。纯文字任务省略 images。定稿格会跳过。",
    "当前项目", JSON.stringify(context,null,2), "格式示例（按任务替换内容）", JSON.stringify(example,null,2)
  ].join("\n\n");
}

// 整张总表独立成版，不依赖 AI 开工时用户选中的表。旧式局部修改仍针对当前版本。
function boardBatch(project, id) {
  return project.aiBatches?.find(b=>b.id===id) ||
    project.versions?.board?.items.flatMap(v=>v.content?.aiBatches || []).find(b=>b.id===id);
}
function prepareNewBoard(project, spec) {
  const {name,columns} = spec;
  if (typeof name!=="string" || !name.trim() || !Array.isArray(columns) || !columns.length)
    throw Error("另建分镜表需提供表名和栏目。");
  const ids = new Set(["SHOT"]), names = new Set(["镜号"]);
  const cols = columns.map(c=>{
    if (!validId(c?.id) || ids.has(c.id) || typeof c.name!=="string" || !c.name.trim() || names.has(c.name.trim()))
      throw Error("每一列都需要不同的 ID 和名称，镜号列会自动添加。");
    ids.add(c.id); names.add(c.name.trim());
    const visual = c.visual===true;
    return {id:c.id, name:c.name.trim(), width:visual?320:245, visual};
  });
  const versions = project.versions ??= {};
  const list = versions.board ??= {active:"initial",items:[{id:"initial",name:"版本 1"}]};
  const previous = list.items.find(v=>v.id===list.active);
  const content = previous.content = {};
  for (const key of ["cols","rows","shotColumn","aiBatches"]) if (Object.hasOwn(project,key)) content[key]=project[key];
  const base = name.trim();
  let label = base, n = 2;
  while (list.items.some(v=>v.name===label)) label = base+" "+n++;
  list.active = crypto.randomUUID();
  list.items.push({id:list.active,name:label});
  Object.assign(project,{cols,rows:[],shotColumn:{id:"SHOT",name:"镜号",width:166},aiBatches:[]});
  return label;
}
function parseBatch(source) {
  let text = source.trim().replace(/^\uFEFF/,"");
  const fenced = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n?```$/i);
  if (fenced) text = fenced[1];
  let data;
  try { data = JSON.parse(text); } catch { throw Error("清单无法解析，请粘贴完整 JSON 或选择含有“分镜导入.json”的文件夹。"); }
  if (data?.format !== AI_FORMAT || data.projectId !== book.id) throw Error("清单格式或项目 ID 不匹配。请复制当前项目的 AI 交付约定。");
  if (!validId(data.batchId)) throw Error("batchId 需要 1–80 位字母、数字、短横线或下划线，以字母或数字开头。");
  if (!Array.isArray(data.updates) || !Array.isArray(data.newShots ?? [])) throw Error("updates 和 newShots 应为数组。");
  if (!data.updates.length && !data.newShots?.length) throw Error("清单没有镜头或格子更新。");
  if (data.newBoard!==undefined && (!data.newBoard || typeof data.newBoard!=="object" || !data.newShots?.length || !data.updates.length))
    throw Error("新的分镜表需要表名、栏目、镜头和内容。");
  return data;
}

async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,"0")).join("");
}

function assertImagePath(path) {
  if (typeof path !== "string" || /[:\\\x00-\x1f]/.test(path) || path.split("/").some(part=>!part || part==="." || part===".."))
    throw Error("图片路径须为包内相对路径：" + path);
}
async function planBatch(source, getImage, base=book) {
  const data = parseBatch(source);
  const signature = await digest(new TextEncoder().encode(JSON.stringify(data)));
  const prior = data.newBoard ? boardBatch(book,data.batchId) : (book.aiBatches || []).find(batch=>batch.id===data.batchId);
  if (prior) throw Error(prior.signature===signature ? "这一批已导入，未重复写入。更新内容请使用新的 batchId。" : "批次 ID 已使用，请为新一轮产出更换 batchId。");
  const next = structuredClone(base);
  const boardName = data.newBoard ? prepareNewBoard(next,data.newBoard) : "";
  const rows = new Map(next.rows.map(row=>[row.id,row]));
  const columns = boardColumns(next);
  const cols = new Map(columns.map((col,i)=>[col.id,i]));
  const notes = [], writes = [], seen = new Set(), byPath = new Map(), byHash = new Map();
  let skipped = 0, repeats = 0, texts = 0, images = 0;
  for (const shot of data.newShots || []) {
    if (!validId(shot?.id) || typeof shot.name!=="string" || !shot.name.trim() || rows.has(shot.id)) throw Error("新增镜头须提供唯一 ID 和名称：" + shot?.id);
    const row = {id:shot.id,name:shot.name,height:225,shotCell:newCell(),cells:next.cols.map(newCell)};
    next.rows.push(row); rows.set(row.id,row);
  }
  for (const item of data.updates) {
    const row = rows.get(item?.shot), index = cols.get(item?.column);
    if (!row || index===undefined) throw Error("找不到目标镜头或栏目：" + item?.shot + " / " + item?.column);
    const key = row.id+"/"+item.column, label = row.name+" · "+columns[index].name;
    if (seen.has(key)) throw Error("同批中重复填写了 " + key + "，请合并为一条更新。");
    seen.add(key);
    if (item.text!==undefined && typeof item.text!=="string") throw Error(label+" 的 text 应为文字。");
    if (item.images!==undefined && !Array.isArray(item.images)) throw Error(label+" 的 images 应为路径数组。");
    if (item.text===undefined && !item.images?.length) throw Error(label+" 缺少文字或图片。");
    const cell = boardCells(row)[index];
    if (cell.locked) { skipped++; notes.push(label+"　已定稿，跳过"); continue; }
    const changes=[];
    if (item.text!==undefined && item.text!==cell.text) {
      changes.push(cell.text ? (item.text ? "替换文字" : "清空文字") : "填入文字");
      texts++; cell.text=item.text; delete cell.textRuns;
    }
    let additions=0;
    for (const path of item.images || []) {
      assertImagePath(path);
      if (!byPath.has(path)) {
        let file;
        file=await getImage(path);
        if (!file) throw Error(label+" 缺少图片："+path);
        if (!file.type.startsWith("image/")) throw Error("文件不是可识别的图片："+path);
        byPath.set(path,{file,hash:await digest(await file.arrayBuffer())});
      }
      const {file,hash}=byPath.get(path);
      for (const image of cell.images) {
        if (!image.sha256) image.sha256=await digest(await (await fileFor(image)).arrayBuffer());
      }
      if (cell.images.some(im=>im.sha256===hash)) { repeats++;continue; }
      if (!byHash.has(hash)) {
        const name=crypto.randomUUID()+(file.name.match(/\.[a-z0-9]{1,8}$/i)?.[0]||"");
        writes.push({name,file});byHash.set(hash,"assets/"+name);
      }
      cell.images.push({name:file.name,path:byHash.get(hash),sha256:hash});
      additions++;images++;
    }
    if(additions) changes.push("新增 "+additions+" 张候选图");
    notes.push(label+"　"+(changes.join("，")||"内容相同"));
  }
  (next.aiBatches ??= []).push({id:data.batchId,signature});
  return {next,writes,notes,boardName,summary:boardName
    ? "新建「"+boardName+"」 · "+next.rows.length+" 个镜头 · "+images+" 张图片"
    : "新增 "+(data.newShots?.length||0)+" 个镜头，更新 "+texts+" 格文字，加入 "+images+" 张候选图。跳过 "+skipped+" 格定稿、"+repeats+" 张重复图。"};
}

// Commit the manifest only after all referenced copies are complete.
async function commitBatch(plan) {
  if (await takeOutside(true)==="taken") {
    scheduleSave();
    throw Error("项目文件刚在外部改过，已合并进来。请再核对一次。");
  }
  await save();
  const staged=[];
  try {
    for (const {name,file} of plan.writes) {
      staged.push(name);
      await write(assets,name,file);
    }
    plan.next.modifiedAt = Date.now();
    const text = JSON.stringify(plan.next,null,2);
    await write(root,bookFile,text);
    diskText.set(root,text);
  } catch (error) {
    await Promise.allSettled(staged.map(name=>assets.removeEntry(name)));
    throw error;
  }
  book=plan.next; recordEdit(undefined,book.modifiedAt); selected=uploadCell=null; draw();
  if (plan.boardName) {
    $("boardScroll").scrollTo(0,0);
    revealVersion("board");
  }
  if (book.portableVersion === 1) {
    scheduleSave();
    try { await save(); }
    catch { message("分镜已导入，请点击保存状态重试更新便携预览。",true); return; }
  } else state("已保存到项目文件夹");
  queueGuide();
}

function aiDialog() {
  if (imports) throw Error("请等待当前图片复制完成。");
  const panel=make("div","aiPanel"), area=make("textarea","aiJson");
  area.placeholder="在这里粘贴 AI 返回的 JSON";
  const files=make("input");files.type="file";files.accept="image/*";files.multiple=true;
  const folder=make("input");folder.type="file";folder.webkitdirectory=true;folder.hidden=true;
  const status=make("p","hint");status.setAttribute("role","status");
  const copy=button("复制给 AI 的交付约定",async()=>{
    const brief=aiBrief();
    try {await navigator.clipboard.writeText(brief);status.textContent="已复制项目 ID、镜头、栏目和交付格式。";}
    catch {area.value=brief;area.select();status.textContent="请按 Ctrl+C 复制，再把 AI 返回的 JSON 粘贴到此处。";}
  });
  let busy=false;
  function freeze(value) {
    busy=value;
    for(const control of $("dialogBody").querySelectorAll("button,input,textarea"))control.disabled=value;
    $("close").disabled=value;
    $("dialog").oncancel=e=>{if(busy)e.preventDefault();};
  }
  async function preview(source,lookup) {
    showPlan(await planBatch(source,lookup));
  }
  function showPlan(plan) {
    const list=make("ul","aiList");
    for (const note of plan.notes) list.append(make("li","",note));
    const apply=button("确认整批导入",async()=>{
      if(busy)return;
      freeze(true);imports++;
      try {await commitBatch(plan);$("dialog").close();message(plan.summary);}
      finally {imports--;freeze(false);}
    },"primary");
    modal("核对自动分配结果",make("p","",plan.summary),list,apply);
  }
  async function prepare(fn) {
    if(busy)return;
    freeze(true);status.textContent="正在检查清单与图片…";
    try {await fn();}
    catch(e){status.textContent=e.message;}
    finally {freeze(false);}
  }
  folder.onchange=()=>prepare(async()=>{
    const map=new Map(Array.from(folder.files,f=>[f.webkitRelativePath.split("/").slice(1).join("/"),f]));
    const manifest=map.get(manifestName);
    if(!manifest)throw Error("所选文件夹顶层需要包含 "+manifestName);
    await preview(await manifest.text(),path=>map.get(path));
  });
  const archive=make("input");
  archive.type="file";archive.accept=".zip";archive.hidden=true;
  archive.onchange=()=>prepare(async()=>{if (archive.files[0]) showPlan(await planCloudZip(archive.files[0]));});
  const cloud=button("导入云端分镜 ZIP",()=>{archive.value="";archive.click();},"primary");
  const guide=make("a","","下载 Claude 交付规范");
  guide.href="Claude云端分镜交付规范.md";guide.download="Claude云端分镜交付规范.md";
  panel.append(aiTaskTools(),cloud,archive,guide);
  const choose=button("选择 AI 交付文件夹",()=>{folder.value="";folder.click();},"primary");
  const pasted=button("预览自动分配",()=>prepare(async()=>{
    const map=new Map();
    for(const file of files.files){if(map.has(file.name))throw Error("有重名散图，请使用带相对路径的交付文件夹。");map.set(file.name,file);}
    await preview(area.value,path=>map.get(path));
  }));
  const advanced=make("details","aiAdvanced");
  advanced.append(make("summary","","更新已有表格 · 文件夹或 JSON 清单"),copy,choose,folder,
    field("AI 返回的清单",area),field("清单引用的图片（纯文字可省略）",files),pasted);
  panel.append(advanced,status);
  modal("导入 AI 交付",panel);
}
