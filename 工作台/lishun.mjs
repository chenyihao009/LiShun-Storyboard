#!/usr/bin/env node
// 理顺分镜 · 给 AI 用的命令行（只读，不改项目文件）
//
//   node lishun.mjs brief <项目文件夹>                    打印「给AI的说明」：项目现状和交付格式
//   node lishun.mjs check <项目文件夹> <交付文件夹或清单>   按软件同一套规则检查一批交付
//   node lishun.mjs list  <项目文件夹>                    列出 AI交付 里的批次和状态
//
// 退出码：0 通过；1 清单不合规或找不到文件；2 清单合规但放的位置软件发现不了。
// 校验规则不是另写的：这里直接加载软件用的 ai-import.js，所以结果和软件里「核对」一致。
// 需要 Node 18 或更新版本，没有其他依赖。请和 ai-import.js、ai-guide.js 放在同一个文件夹。

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
const here = path.dirname(self);
const BOOK = "分镜项目.json";
const IMAGE_TYPES = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", jfif: "image/jpeg", webp: "image/webp", gif: "image/gif",
  bmp: "image/bmp", avif: "image/avif", svg: "image/svg+xml", tif: "image/tiff", tiff: "image/tiff", ico: "image/x-icon"
};

const USAGE = `用法：
  node lishun.mjs brief <项目文件夹>
  node lishun.mjs check <项目文件夹> <交付文件夹或清单.json>
  node lishun.mjs list  <项目文件夹>`;

class Stop extends Error {}
const stop = message => { throw new Stop(message); };

function fileObject(file, name) {
  return {
    name,
    type: IMAGE_TYPES[path.extname(name).slice(1).toLowerCase()] || "",
    arrayBuffer: async () => {
      const bytes = fs.readFileSync(file);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
  };
}

function loadProject(dir) {
  if (!dir) stop(USAGE);
  const file = path.join(dir, BOOK);
  if (!fs.existsSync(file)) stop("找不到 " + file + "。第一个参数应是包含“" + BOOK + "”的项目文件夹。");
  let project;
  try { project = JSON.parse(fs.readFileSync(file, "utf8")); } catch { stop(BOOK + " 无法解析。"); }
  if (project?.format !== "lishun-1" || !Array.isArray(project.cols) || !Array.isArray(project.rows)) stop(BOOK + " 不是理顺分镜的项目文件。");
  return project;
}

// 在独立环境里加载软件的 ai-import.js / ai-guide.js，补上它们在页面里依赖的几个函数。
function engine(project, projectDir) {
  const context = vm.createContext({
    console, TextEncoder, structuredClone, crypto: webcrypto,
    book: project,
    newCell: () => ({text: "", images: [], pick: 0, locked: false}),
    boardColumns: p => [p.shotColumn, ...p.cols],
    boardCells: shot => [shot.shotCell, ...shot.cells],
    fileFor: async image => {
      const file = path.join(projectDir, ...image.path.split("/"));
      if (!fs.existsSync(file)) throw new Error("项目里缺少图片副本：" + image.path);
      return fileObject(file, image.name);
    },
    $: () => ({})
  });
  for (const name of ["ai-import.js", "ai-guide.js"]) {
    const file = path.join(here, name);
    if (!fs.existsSync(file)) stop("缺少 " + name + "。lishun.mjs 需要和它放在同一个文件夹。");
    vm.runInContext(fs.readFileSync(file, "utf8"), context, {filename: name});
  }
  // 顶层 const 不会挂到全局对象上，这里取出来方便外面用。
  Object.assign(context, vm.runInContext("({manifestName, INBOX_DIR, GUIDE_FILE, IGNORE_FILE})", context));
  // 软件打开项目时会补上固定 ID 和镜号列。没补过的旧项目先让软件处理，避免两边 ID 不一致。
  const legacy = !project.shotColumn || project.rows.some(shot => !shot.shotCell || !shot.id) || project.cols.some(col => !col.id);
  if (legacy) stop("这个项目还没有固定 ID。请先用理顺分镜打开一次，再让 AI 交付。");
  return context;
}

function inboxEntries(projectDir, context) {
  const box = path.join(projectDir, context.INBOX_DIR), manifest = context.manifestName;
  if (!fs.existsSync(box)) return [];
  const dirs = [[context.INBOX_DIR, box]];
  for (const entry of fs.readdirSync(box, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name, "zh")))
    if (entry.isDirectory()) dirs.push([context.INBOX_DIR + "/" + entry.name, path.join(box, entry.name)]);
  return dirs.filter(([, dir]) => fs.existsSync(path.join(dir, manifest))).map(([label, dir]) => ({label, dir}));
}

async function check(projectDir, target) {
  if (!target) stop(USAGE);
  const project = loadProject(projectDir), context = engine(project, projectDir);
  const manifestName = context.manifestName;
  if (!fs.existsSync(target)) stop("找不到交付：" + target);
  const manifest = fs.statSync(target).isDirectory() ? path.join(target, manifestName) : target;
  if (!fs.existsSync(manifest)) stop("交付文件夹里需要有 " + manifestName + "：" + target);
  const base = path.dirname(manifest);
  const lookup = relative => {
    const file = path.join(base, ...relative.split("/"));
    return fs.existsSync(file) && fs.statSync(file).isFile() ? fileObject(file, path.basename(file)) : undefined;
  };
  let plan;
  try { plan = await context.planBatch(fs.readFileSync(manifest, "utf8"), lookup); }
  catch (error) { stop(error.message); }
  const batchId = plan.next.aiBatches.at(-1).id;
  console.log("✓ 清单合规 · 批次 " + batchId);
  console.log("  " + plan.summary);
  for (const note of plan.notes) console.log("  · " + note.replace("　", "：")); // 全角空格换成冒号，终端里更清楚

  const tips = [];
  if (path.basename(manifest) !== manifestName) tips.push("清单要命名为“" + manifestName + "”，软件才认得。");
  const inside = path.relative(path.resolve(projectDir, context.INBOX_DIR), path.resolve(base));
  if (inside.startsWith("..") || path.isAbsolute(inside))
    tips.push("这批交付不在项目的“" + context.INBOX_DIR + "”文件夹里。放进 " + path.join(projectDir, context.INBOX_DIR, batchId) + " 软件才会自动发现。");
  else if (inside.split(path.sep).length > 1)
    tips.push("软件只认“" + context.INBOX_DIR + "”下一层的子文件夹，这一批放得太深了。");
  for (const tip of tips) console.log("! " + tip);
  if (!tips.length) console.log("  位置正确。告诉用户已放进 " + (inside ? context.INBOX_DIR + "/" + inside : context.INBOX_DIR) +
    (plan.boardName ? "，请在分镜表点「刷新分镜」。" : "，等用户在软件里核对。"));
  return tips.length ? 2 : 0;
}

function list(projectDir) {
  const project = loadProject(projectDir), context = engine(project, projectDir);
  const imported = new Set((project.aiBatches || []).map(batch => batch.id));
  const entries = inboxEntries(projectDir, context);
  if (!entries.length) { console.log(context.INBOX_DIR + " 里还没有交付。"); return 0; }
  for (const {label, dir} of entries) {
    let status;
    try {
      const data = context.parseBatch(fs.readFileSync(path.join(dir, context.manifestName), "utf8"));
      const ignored = fs.existsSync(path.join(dir, context.IGNORE_FILE));
      const done = data.newBoard ? context.boardBatch(project,data.batchId) : imported.has(data.batchId);
      status = (done ? "已导入" : ignored ? "用户已忽略" : "待核对") + " · 批次 " + data.batchId;
    } catch (error) { status = "清单有误 · " + error.message; }
    // 清单本身读得懂、但内容对不上项目的情况，要用 check 才查得出。
    console.log(label + "　" + status);
  }
  return 0;
}

function brief(projectDir) {
  const project = loadProject(projectDir), context = engine(project, projectDir);
  const box = path.join(projectDir, context.INBOX_DIR);
  const folders = fs.existsSync(box) ? fs.readdirSync(box, {withFileTypes: true}).filter(entry => entry.isDirectory()).map(entry => entry.name) : [];
  const batchIds = inboxEntries(projectDir, context).map(({dir}) => {
    try { return context.parseBatch(fs.readFileSync(path.join(dir, context.manifestName), "utf8")).batchId; } catch { return null; }
  }).filter(Boolean);
  const taken = [...new Set([...folders, ...batchIds])].sort();
  process.stdout.write(context.aiGuideText(self.split(path.sep).join("/"), taken));
  return 0;
}

const [command, projectDir, target] = process.argv.slice(2);
try {
  const run = {brief: () => brief(projectDir), check: () => check(projectDir, target), list: () => list(projectDir)}[command];
  if (!run) stop(USAGE);
  process.exitCode = await run();
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error((error.message === USAGE ? "" : "✗ ") + error.message);
  process.exitCode = 1;
}
