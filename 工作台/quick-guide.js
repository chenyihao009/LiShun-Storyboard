"use strict";

// 使用说明有两层：项目里是停在右边的小面板，跟着选中的东西变；「全部说明」是分类的窗口，首页也用它。
// F1 只管这两样，不打断其他对话框。
(() => {
  /* ---------- 右侧面板 ---------- */
  // 每一行：做什么、怎么做。做法写真实的按键或动作。
  const now = {
    picture: () => ["已选 1 "+(pickedClip() ? "个视频" : "张图片"), [
      pickedClip() ? ["播放、暂停","空格"] : null,
      ["复制","Ctrl + C"],
      selected.locked ? null : ["替换","Ctrl + V"],
      ["放大、对比","双击"],
      pickedClip() ? ["定位原视频","右键"] : null,
      selected.locked ? ["已定稿，需先解锁",""] : ["删除","Delete"]
    ],"picture"],
    pictures: () => ["已选 "+pictureCount([...candidateSelection.images]), [
      ["分别复制","Ctrl + C"],["拼成一张图","Ctrl + Shift + C"],["评分、导出","右键"],["删除","Delete"]
    ],"picture"],
    cells: () => ["已选 "+pickedCells.size+" 格", [
      ...(cellCopyForm()==="text" ? [["复制文字","Ctrl + C"],["复制成一张图","Ctrl + Shift + C"],["定稿、导出","右键"]]
        : [["复制成一张图","Ctrl + C"],["分别复制图片","Ctrl + Shift + C"],["复制文字、定稿","右键"]]),
      ["清空","Delete"]
    ]],
    cell: () => ["已选 1 格", selected.locked ? [["复制","Ctrl + C"],["已定稿，需先解锁",""]] : [
      selected.images.length && !selected.text.trim() ? ["添加文字","右键"] : ["编辑文字","双击"],
      ["添加图片、视频","Ctrl + V"],["复制","Ctrl + C"],["清空","Delete"]
    ]],
    typing: () => ["编辑文字", [["换行","Enter"],["颜色、加粗","选中文字"],["退出","Esc"]]],
    text: () => ["已选文字", [["复制","Ctrl + C"],["应用当前颜色","Alt + C"],["退出","Esc"]]],
    none: () => null
  };
  function pickedClip() {
    const frame = document.activeElement?.closest("#grid .candidateTile,#grid .pic");
    return frame ? pictureAt(frame.querySelector("img"))?.image.video : selectedPictures(selected)[0]?.video;
  }
  const usual = {
    board: ["分镜表", [
      ["编辑文字","双击"],["添加图片、视频","拖入 / Ctrl + V"],["多选","拖动"],["加选","Ctrl + 单击"],
      ["采用候选图","单击"],["菜单","右键"]
    ]],
    script: ["文案", [
      ["加粗、颜色","选中文字"],["应用当前颜色","Alt + C"],["版本改名","双击版本"],["纸面宽度","拖动两侧"]
    ]],
    video: ["视频", [
      ["导入","拖入 / Ctrl + V"],["复制文件","Ctrl + C"],["播放、暂停","空格"],["标记可用","G"],["标记不可用","B"],["跳转","单击时间码"]
    ]],
    whiteboard: ["白板", [
      ["添加图片","拖入 / Ctrl + V"],["复制图片","Ctrl + C"],["改名","F2"],["移动画布","空格 + 拖动"],["缩放","滚轮"],["移除","Delete"]
    ]]
  };
  const anywhere = ["通用", [
    ["撤销","Ctrl + Z"],["重做","Ctrl + Shift + Z"],["保存","Ctrl + S"],["界面缩放","Ctrl + 滚轮"],["恢复 100%","Ctrl + 0"]
  ]];
  const panel = $("helpPanel"), memoryKey = "lishun-help-panel";
  const nowBox = make("section","helpNow"), usualBox = make("section","helpSection"), anywhereBox = make("section","helpSection");
  let painted = "";
  function fill(box,title,rows) {
    box.replaceChildren(make("h3","",title),...rows.filter(Boolean).map(([label,key]) => {
      const row = make("div","helpRow");
      row.append(make("span","",label));
      if (key) row.append(make("kbd","",key));
      return row;
    }));
  }
  const currentView = () => Object.keys(usual).find(name => !$(name+"View").hidden) || "board";
  function selectionKind() {
    if (!selected) return "none";
    if (pickedCells.size>1) return "cells";
    if (candidateSelection?.images.size>1) return "pictures";
    return $("grid").querySelector("td.selected")?.dataset.mode || "none";
  }
  function paintHelp() {
    if (panel.hidden || !book) return;
    const view = currentView(), content = view==="board" ? now[selectionKind()]() : null;
    const key = JSON.stringify([view,content]);
    if (key===painted) return;
    painted = key;
    nowBox.hidden = !content;
    if (content) {
      fill(nowBox,content[0],content[1]);
      nowBox.classList.toggle("picture",content[2]==="picture");
    }
    fill(usualBox,...usual[view]);
  }
  function toggleHelp(open=panel.hidden,remember=true) {
    panel.hidden = !open;
    for (const b of document.querySelectorAll(".projectActions .guideOpen")) b.setAttribute("aria-pressed",String(open));
    if (remember) try { localStorage.setItem(memoryKey,open ? "open" : "closed"); } catch {}
    painted = "";
    paintHelp();
    // 工作区变宽或变窄了，浮动工具条要重新找位置。
    window.dispatchEvent(new Event("resize"));
  }
  const head = make("div","helpHead"), close = button("",()=>toggleHelp(false),"iconOnly quiet");
  close.append(icon("close"));
  close.setAttribute("aria-label","收起使用说明");
  close.title = "收起（F1）";
  head.append(make("h2","","使用说明"),close);
  const foot = make("div","helpFoot");
  foot.append(button("全部说明",()=>openGuide(),"quiet"),make("span","","F1"));
  fill(anywhereBox,...anywhere);
  panel.append(head,nowBox,usualBox,anywhereBox,foot);
  // 点面板不抢走焦点，选中的东西保持不变。
  panel.addEventListener("mousedown",event=>event.preventDefault());
  refreshHelp = paintHelp;
  let remembered = null;
  try { remembered = localStorage.getItem(memoryKey); } catch {}
  // 第一次用默认展开；关掉以后记住。
  toggleHelp(remembered!=="closed",false);

  /* ---------- 全部说明 ---------- */
  const sections = {
    common: ["常用", [
      ["切换工作区", "在同一个项目里，点「文案」「分镜表」或「视频」。"],
      ["另存一版", "点「复制」保留原稿，点 ＋ 新建空白版。双击版本名改名。"],
      ["保存项目", "编辑后自动保存。草稿第一次保存时选择位置。", "Ctrl + S"],
      ["撤销", "退回上一步。", "Ctrl + Z"],
      ["重做", "撤销多了，按一次就恢复一步。", "Ctrl + Shift + Z"],
      ["整体缩放", "按 Ctrl + 0 恢复到 100%。", "Ctrl + 滚轮"],
      ["打包项目", "点项目名旁的 ▾ →「打包当前项目」，带上所有版本。"]
    ]],
    script: ["文案", [
      ["开始写", "在纸面上直接输入，或粘贴已有文案。", "Ctrl + V"],
      ["保留原稿", "点版本旁的「复制」，在副本里继续改。"],
      ["切换版本", "单击标签看不同稿件，双击标签改名。"],
      ["文字格式", "选中文字，在浮动工具栏里加粗、加下划线或删除线。"],
      ["选择颜色", "点色块换色，也可以选最近用过的 10 种颜色。"],
      ["沿用当前色", "选中文字后双击色块，或按快捷键。", "Alt + C"],
      ["调整纸面", "拖动纸面左右边缘调宽度，双击边缘恢复。"]
    ]],
    board: ["分镜表", [
      ["追加图片", "点格子边缘或留白，出现黑框后粘贴。", "Ctrl + V", "cell"],
      ["替换图片", "点图片本身，出现绿框后粘贴。", "Ctrl + V", "image"],
      ["分别复制", "从图上拖出绿框，选中的每张图各复制一份。", "Ctrl + C", "image"],
      ["拼成一张", "选中多张图片，拼成一张图复制。", "Ctrl + Shift + C", "image"],
      ["整格截图", "从格子边缘或留白拖出黑框，图和字复制成一张图。", "Ctrl + C", "cell"],
      ["只要图片", "选中多格，分别复制每格采用的图片。", "Ctrl + Shift + C", "cell"],
      ["放入视频", "在文件夹里复制视频，选中格子后粘贴，也可以拖进格子。", "Ctrl + V", "cell"],
      ["播放视频", "点播放键在格子里播放。选中视频后按空格播放或暂停。", "空格", "image"],
      ["定位原视频", "右键格子里的视频，可定位原文件、下载，或在「视频」页打开。"],
      ["右键菜单", "多选后按右键，批量导出原图、评分与标签、定稿或删除。"],
      ["对比候选图", "双击同格里的图片放大比较，点「选用这版」确定。"],
      ["编辑文字", "双击文字区。纯图格请右键选「添加文字」。", "F2 / Enter"],
      ["退回整格", "退出文字编辑或图片选择。", "Esc"],
      ["插入与排序", "移到两列表头之间点 ＋ 插列，拖动分镜表的版本标签排序。"]
    ]],
    video: ["视频", [
      ["导入素材", "在其他软件里复制视频或音频文件，在这里粘贴。也可以拖进窗口，或点「导入视频」。", "Ctrl + V"],
      ["复制到其他软件", "复制正在看的这条。勾选了多条时，复制勾选的全部。可粘贴到文件夹、其他软件和分镜表的格子。", "Ctrl + C"],
      ["播放或暂停", "点一下播放器，让光标离开输入框。", "空格"],
      ["标记可用", "在镜头起点按键，再写这段要怎么用。", "G"],
      ["标记不可用", "记录需要修改的位置和原因。", "B"],
      ["跳回画面", "点右侧镜头备注里的时间码。"],
      ["查找和下载", "搜索标签或备注，勾选素材后点「打包下载」。"],
      ["按备注命名", "下载优先使用整段备注。点「重命名」会立即改磁盘原文件名。"]
    ]],
    ai: ["AI 整理", [
      ["先保存项目", "用 Ctrl + S 存到本机，确保 Codex 能读写项目文件夹。"],
      ["交给 Codex", "把 Claude 的分镜总表原样发给 Codex，再粘贴下方指令。"],
      ["继续工作", "Codex 在后台整理镜号、画面、旁白和配图。你可以继续写稿或审片。"],
      ["打开新表", "回到「分镜表」，点右上角「刷新分镜」。原表保留，结果另开一版。"]
    ]]
  };
  function openGuide() {
    const dialog = $("dialog");
    if (dialog.open || $("imageViewer").open || projectBusy || imports) return;
    closePop();
    const panel = make("div","quickGuide");
    const tabs = make("div","guideTabs");
    tabs.setAttribute("role","group");
    tabs.setAttribute("aria-label","指南类别");
    const rows = make("div","guideRows");
    const foot = make("div","guideFoot");
    foot.append(make("kbd","","F1")," 打开或收起",make("kbd","","Esc")," 关闭");
    const active = ["board","script","video"].find(k => book && !$(k+"View").hidden) || "common";
    function show(key) {
      for (const b of tabs.children) b.setAttribute("aria-pressed",String(b.dataset.topic===key));
      rows.replaceChildren();
      for (const [label,action,shortcut,kind] of sections[key][1]) {
        const row = make("div","guideRow");
        const title = make("strong","",label);
        if (kind) title.prepend(make("i",kind));
        row.append(title,make("span","",action));
        if (shortcut) row.append(make("kbd","",shortcut));
        rows.append(row);
      }
      if (key==="ai") {
        rows.append(aiTaskTools(true));
        if (book) rows.append(button("导入交付文件",() => aiDialog(),"quiet"));
      }
      if (key==="board") rows.append(make("p","guideTip","跨软件粘贴需对方支持图片或视频文件。从「理顺分镜.exe」或 .lishun 打开软件时，复制功能自动启动。"));
      rows.scrollTop=0;
    }
    for (const [key,[title]] of Object.entries(sections)) {
      const tab = button(title,()=>show(key),"quiet");
      tab.dataset.topic=key;
      tabs.append(tab);
    }
    panel.append(tabs,rows,foot);
    show(active);
    modal("全部说明",panel);
    tabs.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  }
  // 项目里的按钮开关右侧面板，首页的按钮打开窗口。
  document.querySelectorAll(".guideOpen").forEach(b=>b.onclick=()=>book ? toggleHelp() : openGuide());
  window.addEventListener("keydown",e=>{
    if (e.key!=="F1" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    if (e.repeat) return;
    if ($("dialog").open && $("dialogBody").querySelector(".quickGuide")) $("dialog").close();
    else if (!book) openGuide();
    else if (!$("dialog").open && !$("imageViewer").open) toggleHelp();
  },true);
})();
