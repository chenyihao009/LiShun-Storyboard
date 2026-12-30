"use strict";

// AI 交付箱：能读写文件夹的 AI 把结果放进「项目文件夹/AI交付/」，软件发现后请用户核对。
// 校验和写入仍然走 ai-import.js 的 planBatch / commitBatch，协议不变；写项目文件的只有软件自己。
let inboxPending = [];
let inboxTaken = []; // 交付箱里已有的文件夹名和批次号，说明里建议新批次号时避开
let scanTask, inboxStartup, guideTask, pollTimer;
let guideTimer = null;
let lastGuide = null;
const inboxCache = new Map();
const inboxSeen = new Set();
const inboxIgnored = new Set(); // 标记文件写不进去时（只读文件夹），至少本次打开期间不再提示

// 从本地文件打开时，能算出命令行脚本的完整路径，直接写进说明里。
function cliPath() {
  if (location.protocol !== "file:") return "";
  const path = decodeURIComponent(new URL("lishun.mjs", location.href).pathname);
  return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path;
}

function queueGuide() {
  clearTimeout(guideTimer);
  guideTimer = setTimeout(() => { guideTask = writeGuide().catch(() => {}); }, 600);
}
async function writeGuide() {
  if (!root || !book) return;
  const text = aiGuideText(cliPath(), inboxTaken);
  if (text === lastGuide) return;
  await write(root, GUIDE_FILE, text);
  lastGuide = text;
}

async function readInboxEntry(dir, key) {
  let file;
  try { file = await (await dir.getFileHandle(manifestName)).getFile(); } catch { return null; }
  // 忽略标记记的是清单当时的指纹：AI 改过清单后，这一批会重新出现。
  const print = file.lastModified + ":" + file.size;
  let mark = null;
  try { mark = await (await dir.getFileHandle(IGNORE_FILE)).getFile(); } catch { /* 没有被忽略 */ }
  const stamp = print + ":" + book.id + ":" + (mark ? mark.lastModified : "");
  const cached = inboxCache.get(key);
  if (cached?.stamp === stamp) return {...cached.item, dir};
  const item = {key, print, label: key === "." ? INBOX_DIR : INBOX_DIR + "/" + key, batchId: null, count: 0, error: "", ignored: false};
  if (mark) item.ignored = (await mark.text()).split("\n")[0] === print;
  try {
    const data = parseBatch(await file.text());
    item.batchId = data.batchId;
    item.newBoard = !!data.newBoard;
    item.boardName = data.newBoard?.name;
    item.shots = data.newShots?.length || 0;
    item.count = data.updates.length + (data.newShots?.length || 0);
  } catch (error) { item.error = error.message; }
  inboxCache.set(key, {stamp, item});
  return {...item, dir};
}

function scanInbox(announce = true) {
  if (!root) return;
  if (!scanTask) scanTask = readInbox(announce).finally(() => { scanTask = null; });
  return scanTask;
}
async function readInbox(announce) {
  try {
    let box;
    try { box = await root.getDirectoryHandle(INBOX_DIR); } catch { inboxPending = []; return; }
    const found = [], names = [];
    const loose = await readInboxEntry(box, ".");
    if (loose) found.push(loose);
    for await (const [name, handle] of box.entries()) {
      if (handle.kind !== "directory") continue;
      names.push(name);
      const item = await readInboxEntry(handle, name);
      if (item) found.push(item);
    }
    const taken = [...new Set([...names, ...found.map(item => item.batchId).filter(Boolean)])].sort();
    if (taken.join("\n") !== inboxTaken.join("\n")) { inboxTaken = taken; queueGuide(); }
    inboxPending = found
      .filter(item => !item.ignored && !inboxIgnored.has(item.key + item.print) &&
        (item.error || !boardBatch(book,item.batchId)))   // 导入过任何一个版本，就不再提示
      .sort((a, b) => a.label.localeCompare(b.label, "zh"));
    const fresh = inboxPending.filter(item => !inboxSeen.has(item.key));
    for (const item of fresh) inboxSeen.add(item.key);
    if (announce && fresh.length && !$("dialog").open) message(fresh.every(item=>item.newBoard)
      ? "新表已就绪，回到「分镜表」点「刷新分镜」" : "收到 " + fresh.length + " 批 AI 交付，点「核对交付」");
  } finally {
    paintInboxBadge();
  }
}

function paintInboxBadge() {
  // 平时不占位置，AI 交付到了才出现：整张新表写「刷新分镜」，只有局部修改时写「核对交付」。
  const ready = inboxPending.filter(item=>item.newBoard), count = inboxPending.length;
  const refresh = $("refreshBoard");
  refresh.hidden = !count;
  refresh.title = !ready.length ? count+" 批 AI 交付待核对"
    : count===1 ? "打开「"+ready[0].boardName+"」 · 原表保留" : "选择要打开的新表或要核对的交付";
  refresh.textContent = (ready.length ? "刷新分镜" : "核对交付")+(count>1?" ("+count+")":"");
}

function pollInbox() {
  if (!projectBusy && !document.hidden && !$("dialog").open && !imports) scanInbox().catch(() => {});
}
function startInbox() {
  inboxStartup = root.getDirectoryHandle(INBOX_DIR,{create:true}).catch(() => {}).then(() => {
    queueGuide();
    return scanInbox();
  }).catch(() => {});
  pollTimer = setInterval(pollInbox,4000);
  window.addEventListener("focus",pollInbox);
}
async function resetInbox() {
  clearInterval(pollTimer);
  window.removeEventListener("focus",pollInbox);
  await inboxStartup;
  await scanTask?.catch(() => {});
  clearTimeout(guideTimer);
  await guideTask;
  await writeGuide().catch(() => {});
  lastGuide = null;
  inboxPending = [];
  inboxTaken = [];
  inboxCache.clear();
  inboxSeen.clear();
  inboxIgnored.clear();
  paintInboxBadge();
}

function freezeDialog(busy) {
  for (const control of $("dialogBody").querySelectorAll("button")) control.disabled = busy;
  $("close").disabled = busy;
  $("dialog").oncancel = event => { if (busy) event.preventDefault(); };
}

async function inboxPlan(item) {
  const file = await (await item.dir.getFileHandle(manifestName)).getFile();
  const lookup = async path => {
    const parts = path.split("/");
    try {
      let dir = item.dir;
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
      return await (await dir.getFileHandle(parts.at(-1))).getFile();
    } catch { return undefined; }
  };
  const source = await file.text();
  const data = parseBatch(source);
  if (data.batchId!==item.batchId || !!data.newBoard!==!!item.newBoard || file.lastModified+":"+file.size!==item.print)
    throw Error("交付已更新，请重新刷新。");
  return planBatch(source, lookup);
}

async function inboxPreview(item) {
  const plan = await inboxPlan(item);
  const list = make("ul", "aiList");
  for (const note of plan.notes) list.append(make("li", "", note));
  let busy = false;
  const apply = button("确认整批导入", async () => {
    if (busy) return;
    busy = true; freezeDialog(true); imports++;
    try {
      await commitBatch(plan);
      queueGuide();
      await scanInbox(false);
      $("dialog").close();
      message(plan.summary);
    } finally { imports--; busy = false; freezeDialog(false); }
  }, "primary");
  const back = button("返回", () => inboxDialog(), "quiet");
  const tools = make("div", "actions");
  tools.append(apply, back);
  modal("核对 · " + item.label, make("p", "", plan.summary), list, tools);
}

function inboxDialog() {
  if (imports) throw Error("请等待当前图片复制完成。");
  if (!inboxPending.length) return aiDialog();
  const panel = make("div", "aiPanel");
  panel.append(make("p", "hint", "AI 放进项目「" + INBOX_DIR + "」文件夹的结果。核对后才会写进分镜表，已定稿的格子会跳过。"));
  for (const item of inboxPending) {
    const row = make("div", "inboxItem"), text = make("div", "inboxText");
    text.append(make("strong", "", item.label));
    const detail = make("small", item.error ? "error" : "", item.error || "批次 " + item.batchId + " · " + item.count + " 条");
    if (item.newBoard) {
      text.replaceChildren(make("strong","",item.boardName),make("small","",item.shots+" 个镜头 · 另开新表，保留原表"));
      row.append(text,button("刷新分镜",()=>openReadyBoard(item),"primary"));
    } else text.append(detail);
    const check = button("核对", async () => {
      freezeDialog(true);
      try { await inboxPreview(item); }
      catch (error) { detail.className = "error"; detail.textContent = error.message; }
      finally { freezeDialog(false); }
    }, item.error ? "" : "primary");
    const skip = button("忽略", async () => {
      inboxIgnored.add(item.key + item.print);
      try { await write(item.dir, IGNORE_FILE, item.print + "\n这一批在理顺分镜里被忽略了，没有写进分镜表。清单改动后会重新出现在软件里。\n"); }
      catch { /* 只读文件夹：靠上面的本次记录 */ }
      await scanInbox(false);
      if (inboxPending.length) inboxDialog(); else $("dialog").close();
    }, "quiet");
    skip.title = "不采用这一批，不再提示";
    if (!item.newBoard) row.append(text, check);
    row.append(skip);
    panel.append(row);
  }
  const tools = make("div", "actions inboxTools");
  tools.append(
    button("刷新", async () => { await scanInbox(false); if (inboxPending.length) inboxDialog(); else $("dialog").close(); }, "quiet"),
    button("导入云端 ZIP 或其他交付", aiDialog, "quiet"));
  panel.append(tools);
  modal("AI 交付", panel);
}

async function openReadyBoard(item) {
  // 只有明确带 newBoard 的整表允许直接刷新。点按钮时重读清单，用当前项目最新状态创建副本。
  await projectAction(async()=>{
    if (!item?.newBoard || !inboxPending.some(p=>p.key===item.key && p.print===item.print && p.batchId===item.batchId))
      throw Error("交付列表已更新，请重新选择。");
    if (await takeOutside(true)==="taken") scheduleSave();
    const plan = await inboxPlan(item);
    if (!plan.boardName || !valid(plan.next)) throw Error("新分镜表格式有误，原表未改动。");
    await commitBatch(plan);
    if ($("dialog").open) $("dialog").close();
    await scanInbox(false);
    message(plan.summary);
  });
}
$("refreshBoard").onclick=()=>run(()=>{
  const ready=inboxPending.filter(item=>item.newBoard);
  if (ready.length===1 && inboxPending.length===1) return openReadyBoard(ready[0]);
  inboxDialog();
});

function aiTaskTools(inGuide=false) {
  const panel = make("div","aiTaskTools");
  if (!root || root instanceof DraftFolder) {
    panel.append(make("p","",root ? "先按 Ctrl + S 保存项目，再复制整理指令。" : "打开已保存的项目后，就能复制整理指令。"));
    return panel;
  }
  const knownPath = projectLocation.path || (root instanceof NativeDirectory && !root.relative ? root.nativeRoot : "");
  const path = knownPath || root.name;
  const prompt = [
    "请在后台整理我给的分镜总表，另建一张分镜表。我会继续编辑，请不要操作鼠标、键盘或现有窗口。",
    "理顺分镜项目文件夹为「"+path+"」，项目 ID 为 "+book.id+"。请先读该项目的「"+GUIDE_FILE+"」并核对 ID。如果无法访问或不匹配，请先告诉我。",
    "按原顺序整理镜号、画面、旁白、时长等栏目。将我提供的配图按镜头对应，不确定的内容留空并说明。按说明中 newBoard 格式交付，在 AI交付 下新建独立的批次文件夹。仅写新批次，不改项目文件或原素材。完成自检后告诉我点「刷新分镜」。"
  ].join("\n");
  const status=make("small","");
  status.setAttribute("role","status");
  const copy=button("复制整理指令",async()=>{
    try {
      await navigator.clipboard.writeText(prompt);
      status.textContent=knownPath ? "已复制。把指令和原表一起发给 Codex。" : "已复制。请把项目文件夹的完整路径也发给 Codex。";
    } catch {
      const field=panel.querySelector("textarea") || make("textarea");
      field.readOnly=true;
      field.value=prompt;
      field.setAttribute("aria-label","整理指令");
      panel.append(field);
      field.select();
      status.textContent="请按 Ctrl + C 复制。";
    }
  });
  if (!inGuide) panel.append(make("strong","","用 Codex 整理总表"),make("p","","把原表和指令一起发给 Codex。整理好后，点「刷新分镜」另开一版。"));
  else panel.append(make("p","","目标项目　"+book.name));
  panel.append(copy,status);
  if (!knownPath) status.textContent="请同时提供项目文件夹「"+root.name+"」的完整路径。";
  return panel;
}

