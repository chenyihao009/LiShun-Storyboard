"use strict";

// 「给AI的说明」的文字。软件和命令行（lishun.mjs）共用这一份，不依赖页面。
// 协议本身（lishun-ai/1）仍由 ai-import.js 定义，这里只是把它包成一份新 AI 读得懂的说明。
const INBOX_DIR = "AI交付";
const GUIDE_FILE = "给AI的说明.md";
const IGNORE_FILE = "已忽略.txt"; // 用户在软件里忽略某一批时，写在该批次文件夹里的标记

// taken：交付箱里已经存在的文件夹名和批次号，建议的批次号要避开它们。
function nextBatchId(project, taken = []) {
  const used = new Set([...(project.aiBatches || []).map(batch => batch.id), ...taken]);
  for (const v of project.versions?.board?.items || []) for (const b of v.content?.aiBatches || []) used.add(b.id);
  let serial = used.size + 1, id;
  do { id = "round-" + String(serial++).padStart(2, "0"); } while (used.has(id));
  return id;
}

function aiGuideText(cliPath, taken = []) {
  const used = (book.aiBatches || []).map(batch => batch.id);
  const next = nextBatchId(book, taken);
  // 约定文本原样取自 ai-import.js，只把示例里的随机批次号换成下一个可用的。
  const brief = aiBrief().replace(/"batchId": "round-[0-9a-f]{8}"/, '"batchId": "' + next + '"');
  const cli = 'node "' + (cliPath || "lishun.mjs") + '"';
  const separate = {
    format:AI_FORMAT, projectId:book.id, batchId:next,
    newBoard:{name:"整理版",columns:[{id:"A",name:"画面",visual:true},{id:"B",name:"旁白"}]},
    newShots:[{id:"S1",name:"镜01"}],
    updates:[{shot:"S1",column:"A",text:"全景，船驶出港口。",images:["images/01.jpg"]},{shot:"S1",column:"B",text:"第一班船出发了。"}]
  };
  return [
    "# 给 AI 的说明 · " + book.name,
    "这个文件由「理顺分镜」自动更新，写的是项目当前的状态。请不要修改它。",
    "## 你要做的事",
    [
      "1. 按下面的「交付约定」生成这一轮的内容。",
      "2. 在本文件夹的 `" + INBOX_DIR + "/` 里新建一个子文件夹（建议直接用 batchId 作文件夹名），放进 `" + manifestName + "` 和它引用的图片。",
      "3. 交付前在本文件夹下运行自检，有错就改到通过为止：",
      "",
      "       " + cli + " check . \"" + INBOX_DIR + "/" + next + "\"",
      "",
      "4. 自检通过后，整张新表请提示用户在「分镜表」点「刷新分镜」。局部修改请提示用户在「分镜表」点「核对交付」。"
    ].join("\n"),
    cliPath ? "" : "（`lishun.mjs` 在理顺分镜的程序文件夹里，和 `index.html` 放在一起，需要 Node 18 或更新版本。）",
    "## 不要做的事",
    [
      "- 不要修改 `分镜项目.json`、`assets/`、`videos/`，也不要改动 `" + INBOX_DIR + "/` 里已有的其他批次。只有软件可以写项目文件。",
      "- 不要复用 batchId。已用过：" + (used.length ? used.join("、") : "无") + "。这一批建议用：" + next + "。",
      "- 已定稿（locked 为 true）的格子不会被改动，不用为它们生成内容。",
      "- 批次文件夹里出现 `" + IGNORE_FILE + "`，表示用户没有采用这一批。要重交请用新的 batchId 另建文件夹。"
    ].join("\n"),
    "## 整理一张新的分镜总表",
    "整理总表、另开一版时用下方格式。保留 newBoard，自行按原材料设定 columns，id 唯一，图片列标 visual 为 true。镜号列自动建立。用 newShots 按顺序列出全部镜头，updates 只填这些镜头和新栏目的 ID。不要把示例文字或图片当成素材，没给图就省略 images。图片放在该批 images 子目录。先写完所有图片，最后写清单。表名重复时会自动编号。",
    JSON.stringify(separate,null,2),
    "## 修改当前分镜表的交付约定",
    "只有用户明确要更新当前表时才使用下面的局部修改格式，不加 newBoard。下面的项目内容仅供参考。",
    brief
  ].filter(Boolean).join("\n\n") + "\n";
}
