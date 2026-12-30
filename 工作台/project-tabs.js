"use strict";

// 活动标签使用编辑器当前的数据，切走时保存该项目的编辑状态和写锁。
const openProjects = [];
let activeProjectTab = null;
const openTabsKey = "lishun-tabs:"+location.pathname;

function rememberProjectTabs() {
  try {
    sessionStorage.setItem(openTabsKey,JSON.stringify(openProjects.filter(tab=>tab.historyKey).map(tab=>({key:tab.historyKey,view:tab.view,video:tab.video,camera:tab.camera,wbHand:tab.wbHand,wbSelection:tab.wbSelection}))));
  } catch { /* 浏览器禁用会话存储时，当前窗口仍可切换标签。 */ }
}

function restoreTabList(keys, history) {
  for (const saved of keys) {
    // 旧版本只保存最近项目的键。
    const key = typeof saved==="string" ? saved : saved?.key;
    const item = history.find(item=>item.key===key);
    if (item && !openProjects.some(tab=>tab.historyKey===key)) {
      const view = projectViews.includes(saved?.view) ? saved.view : "board";
      const video = typeof saved?.video==="string" ? saved.video : null;
      openProjects.push({folder:item.folder,name:item.name,historyKey:key,view,video,camera:saved?.camera,wbHand:saved?.wbHand===true,wbSelection:typeof saved?.wbSelection==="string" ? saved.wbSelection : null});
    }
  }
  paintProjectTabs();
}

// 拖动只调整标签顺序；单击仍由名称按钮打开项目。
const projectStrip=$("projectTabList");
let movingProject=null;
function clearTabDrop() {
  const mark=projectStrip.querySelector("[data-insert-side]");
  if(mark) delete mark.dataset.insertSide;
}
function finishTabDrag() {
  clearTabDrop();
  movingProject?.group.classList.remove("dragging");
  movingProject=null;
}
function tabDropPosition(x) {
  const groups=[...projectStrip.children].filter(el=>el!==movingProject.group);
  const before=groups.find(el=>{
    const r=el.getBoundingClientRect();
    return x<r.left+r.width/2;
  });
  return {before,mark:before || groups.at(-1)};
}
const projectBarNav=$("projectTabBar");
projectBarNav.addEventListener("dragover",e=>{
  if(!movingProject)return;
  e.preventDefault();e.dataTransfer.dropEffect="move";
  const {before,mark}=tabDropPosition(e.clientX);
  clearTabDrop();
  if(mark) mark.dataset.insertSide=before?"before":"after";
});
projectBarNav.addEventListener("dragleave",e=>{
  if(!projectBarNav.contains(e.relatedTarget))clearTabDrop();
});
projectBarNav.addEventListener("drop",e=>{
  if(!movingProject)return;
  e.preventDefault();
  const {group,tab}=movingProject;
  const {before}=tabDropPosition(e.clientX);
  const index=openProjects.indexOf(tab);
  const target=before ? openProjects[[...projectStrip.children].indexOf(before)] : null;
  finishTabDrag();
  if(index<0 || group.nextElementSibling===(before || null))return;
  openProjects.splice(index,1);
  openProjects.splice(target?openProjects.indexOf(target):openProjects.length,0,tab);
  projectStrip.insertBefore(group,before || null);
  rememberProjectTabs();
});

// 项目菜单按钮跟着当前项目的标签走，重画前先放回标签栏，免得被一起清掉。
const projectMenuButton=$("projectMenu");
function paintProjectTabs() {
  finishTabDrag();
  const strip = $("projectTabList");
  projectMenuButton.hidden = true;
  projectBarNav.append(projectMenuButton);
  strip.replaceChildren();
  $("projectTabBar").hidden = !openProjects.length;
  for (const tab of openProjects) {
    const group = make("div","fileTab");
    const label = button(tab.name,()=>projectAction(()=>openProjectTab(tab)),"fileTabName");
    const current = tab === activeProjectTab;
    label.setAttribute("aria-pressed",String(current));
    label.title = tab.name+"（拖动调整顺序）";
    label.textContent = "";
    label.append(make("span","",tab.name));
    label.draggable=true;
    label.ondragstart=e=>{
      if(openProjects.length<2 || projectBusy){e.preventDefault();return;}
      movingProject={group,tab};
      e.dataTransfer.effectAllowed="move";
      e.dataTransfer.setData("application/x-lishun-project-tab","move");
      const r=group.getBoundingClientRect();
      e.dataTransfer.setDragImage(group,e.clientX-r.left,e.clientY-r.top);
      group.classList.add("dragging");
    };
    label.ondragend=finishTabDrag;
    const close = button("",()=>projectAction(()=>closeProjectTab(tab)),"fileTabClose");
    close.append(icon("close"));
    close.setAttribute("aria-label","关闭项目："+tab.name);
    close.title = "关闭项目标签";
    group.classList.toggle("current",current);
    group.append(label,close);
    if (current) { projectMenuButton.hidden = false; label.after(projectMenuButton); }
    strip.append(group);
  }
  strip.querySelector(".current")?.scrollIntoView({block:"nearest",inline:"nearest"});
  if (typeof queueVersionEdges==="function") queueVersionEdges(strip);
}

async function openProjectTab(tab) {
  if (tab === activeProjectTab) return;
  if (tab.project) return activateProject(tab.folder,tab.project,tab.assets,null,tab);
  if (await tab.folder.requestPermission({mode:"readwrite"}) !== "granted") throw Error("请允许读写此项目文件夹。");
  await loadProjectFolder(tab.folder);
}

async function findProjectTab(folder) {
  for (const tab of openProjects) {
    if (folder===tab.folder || (!(folder instanceof DraftFolder) && !(tab.folder instanceof DraftFolder) && await (tab.folder instanceof NativeDirectory ? tab.folder.isSameEntry(folder) : folder.isSameEntry(tab.folder)))) return tab;
  }
}

async function parkProjectTab() {
  const tab = activeProjectTab;
  if (!tab) return;
  await save();
  await resetInbox();
  Object.assign(tab,{
    project:book,assets,undo:undoSteps.slice(),redo:redoSteps.slice(),selected,video:currentVideoId,
    videoSearch:$("videoSearch").value,
    view:projectViews.find(name=>!$(name+"View").hidden),
    left:$("boardScroll").scrollLeft,top:$("boardScroll").scrollTop,scriptTop:$("scriptView").scrollTop
  });
  switchView("board",false);
  currentVideoId = uploadCell = null;
  for (const preview of previews.values()) preview.then(URL.revokeObjectURL,()=>{});
  previews.clear();
}

async function closeProjectTab(tab,discard=false) {
  if (!discard && tab.folder instanceof DraftFolder && tab.folder.edited) {
    modal("保存「"+tab.name+"」？",button("另存为 .lishun",()=>projectAction(async()=>{
      await openProjectTab(tab);
      saveAsDraft(()=>closeProjectTab(tab));
    }),"primary"),button("放弃并关闭",()=>projectAction(async()=>{
      $("dialog").close();
      await closeProjectTab(tab,true);
    })));
    return;
  }
  const index = openProjects.indexOf(tab);
  if (index < 0) return;
  if (tab === activeProjectTab) {
    const neighbor = openProjects[index+1] || openProjects[index-1];
    if (neighbor) await openProjectTab(neighbor);
    else {
      await parkProjectTab();
      tab.unlock?.();
      openProjects.length = 0;
      rememberProjectTabs();
      try { sessionStorage.setItem(sessionProjectKey,"home"); } catch {}
      location.reload();
      return;
    }
  }
  openProjects.splice(index,1);
  tab.unlock?.();
  rememberProjectTabs();
  paintProjectTabs();
}

$("addProjectTab").onclick = async () => {
  const anchor=$("addProjectTab");
  popover(anchor,[
    {label:"打开项目文件夹…",fn:openProject},
    {label:"打开 .lishun 项目文件…",fn:()=>projectAction(openEntryFile)},
    {label:"新建项目…",fn:newProject},
    {info:"打开最近项目"}
  ]);
  if (popAnchor!==anchor) return;
  const list=make("div","recentMenuList");
  list.setAttribute("role","group");
  list.setAttribute("aria-label","打开最近项目");
  list.textContent="正在读取…";
  $("pop").append(list);
  try {
    const {items}=await recentProjectList();
    if(!list.isConnected || popAnchor!==anchor)return;
    list.replaceChildren();
    for(const item of items) {
      const entry=make("button","popItem",recentProjectLabel(item));
      entry.setAttribute("role","menuitem");
      if(item.key && item.key===activeProjectTab?.historyKey)entry.setAttribute("aria-current","page");
      entry.onclick=()=>{closePop();run(()=>openRecentItem(item));};
      list.append(entry);
    }
    if(!items.length)list.textContent="暂无最近项目";
  } catch {list.textContent="最近项目读取失败";}
};
