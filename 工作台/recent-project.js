"use strict";

// Directory handles are structured-cloneable in IndexedDB. Keep file entry points
// independent when the browser shares storage between local HTML files.
const recentKey = location.pathname;

function openRecentStore() {
  return new Promise((resolve,reject) => {
    const open = indexedDB.open("lishun-workbench",1);
    open.onupgradeneeded = () => open.result.createObjectStore("recent");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
// 一次改好几条记录：值是 undefined 的删掉，其他的写入。
async function changeRecent(changes) {
  const db = await openRecentStore();
  try {
    await new Promise((resolve,reject) => {
      const tx = db.transaction("recent","readwrite"), records = tx.objectStore("recent");
      for (const [key,value] of changes) value===undefined ? records.delete(key) : records.put(value,key);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
async function recentDirectory(writeHandle,key=recentKey,prefix="path:") {
  const db = await openRecentStore();
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction("recent",writeHandle ? "readwrite" : "readonly");
      const records = tx.objectStore("recent");
      if(key===null){
        const range=IDBKeyRange.bound(prefix,prefix+"\uffff");
        const keys=records.getAllKeys(range), values=records.getAll(range);
        tx.oncomplete=()=>resolve(keys.result.map((key,i)=>[key.slice(prefix.length),NativeDirectory.revive(values.result[i])]));
        tx.onabort=()=>reject(tx.error);
        return;
      }
      const req = writeHandle ? records.put(writeHandle,key) : records.get(key);
      tx.oncomplete = () => resolve(NativeDirectory.revive(req.result));
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

const historyPrefix = "history:"+encodeURIComponent(recentKey)+":";
const sessionProjectKey = "lishun-active:"+recentKey;
async function projectHistory() {
  const pairs = await recentDirectory(undefined,null,historyPrefix);
  return pairs.map(([key,record]) => ({...record,key})).sort((a,b) => b.time-a.time);
}

async function storeRecentProject(folder) {
  if (folder instanceof DraftFolder) return;
  const {id,name} = book;
  const history = await projectHistory();
  let key;
  for (const item of history) {
    if (await folder.isSameEntry(item.folder).catch(()=>false)) { key=item.key; break; }
  }
  key ||= crypto.randomUUID();
  await recentDirectory({id,name,folder,time:Date.now()},historyPrefix+key);
  await recentDirectory(folder,"entry:"+id);
  await changeRecent([["hidden:"+id,undefined]]);
  await recentDirectory(folder);
  if (activeProjectTab) activeProjectTab.historyKey = key;
  rememberProjectTabs();
  try { sessionStorage.setItem(sessionProjectKey,key); } catch {}
}

async function recentProjectList() {
  const items=await projectHistory();
  const last = await recentDirectory();
  if (last) {
    let listed = false;
    for (const item of items) { if (await last.isSameEntry(item.folder).catch(()=>false)) { listed=true; break; } }
    if (!listed) items.push({folder:last,name:last.name});
  }
  // 旧版本已按项目 ID 保存文件夹权限，但没有记录打开时间。
  const knownIds = new Set(items.map(item=>item.id));
  const legacy = await recentDirectory(undefined,null,"entry:");
  for (const [id] of await recentDirectory(undefined,null,"hidden:")) knownIds.add(id);
  for (const [id,folder] of legacy) {
    if (knownIds.has(id) || (last && await last.isSameEntry(folder).catch(()=>false))) continue;
    items.push({id,folder,name:folder.name});
  }
  return {items,last};
}

// 更新时换了软件位置：把原位置的最近项目接过来，名称和先后不变。
async function adoptProjectHistory(dir) {
  const old=new URL("file:///"+dir.replaceAll("\\","/").replace(/^\/+/,"").replace(/[%#?]/g,encodeURIComponent)+"/index.html").pathname;
  if (old===recentKey) return;
  const mine=await recentDirectory(undefined,null,historyPrefix);
  for (const [key,record] of await recentDirectory(undefined,null,"history:"+encodeURIComponent(old)+":"))
    if (!mine.some(([,item])=>item.id===record.id)) await recentDirectory(record,historyPrefix+key);
  const last=await recentDirectory(undefined,old);
  if (last && !await recentDirectory()) await recentDirectory(last);
}

function recentProjectLabel(item) {
  return item.folder.name===item.name ? item.name : item.name+"（"+item.folder.name+"）";
}
// 只改这份列表，不动磁盘上的项目。文件夹权限也留着，双击 .lishun 仍然直接打开。
async function removeRecent(items) {
  const changes=new Map(), last=await recentDirectory();
  for (const item of items) {
    if (item.key) changes.set(historyPrefix+item.key);
    if (item.id) changes.set("hidden:"+item.id,true);
    if (last && await last.isSameEntry(item.folder).catch(()=>false)) changes.set(recentKey);
  }
  const before=[];
  for (const key of changes.keys()) before.push([key,await recentDirectory(undefined,key)]);
  await changeRecent(changes);
  await showRecentProjects();
  message(items.length>1 ? "已清空最近项目，项目文件未删除" : "已从列表移除「"+items[0].name+"」，项目文件未删除");
  $("notice").append(" ",button("撤销",async()=>{
    await changeRecent(before);
    $("notice").hidden=true;
    await showRecentProjects();
  },"noticeLink"));
  clearTimeout(message.t);message.t=setTimeout(()=>$("notice").hidden=true,8000);
}
async function showRecentProjects(items) {
  items ??= (await recentProjectList()).items;
  $("recentProjects").replaceChildren(...items.map(item=>{
    const row=make("div","recentRow"), drop=button("移除",()=>removeRecent([item]),"quiet recentDrop");
    drop.title="从列表移除，不删除项目文件";
    drop.setAttribute("aria-label","从列表移除："+recentProjectLabel(item));
    row.append(button(recentProjectLabel(item),()=>openRecentItem(item),"recentItem"),drop);
    return row;
  }));
  $("clearRecent").onclick=()=>run(()=>removeRecent(items));
  $("homeStatus").hidden = items.length>0;
}
function openRecentItem(item) {
  return projectAction(async()=>{
    const tab=item.key && openProjects.find(t=>t.historyKey===item.key);
    if (tab?.project) return openProjectTab(tab);
    if (await item.folder.requestPermission({mode:"readwrite"})!=="granted") throw Error("需要文件夹读写权限，请通过「打开项目」重新选择。");
    await loadProjectFolder(item.folder);
  });
}

// 便携包里的「打开分镜.html」点「继续编辑」过来：浏览器要先由用户选一次文件夹，才能读写项目。
async function openFromPreview() {
  const params = new URLSearchParams(location.search), id = params.get("edit");
  if (!id) return false;
  const name = params.get("name") || "分镜项目", open = $("open"), status = $("homeStatus");
  const known = await recentDirectory(undefined,"copy:"+id).catch(()=>null);
  const isTarget = async folder => {
    try {
      const project = JSON.parse(await (await (await folder.getFileHandle(bookFile)).getFile()).text());
      return (project.workingCopyId || project.id)===id;
    } catch { return false; }
  };
  async function load(folder) {
    if (!await isTarget(folder)) throw Error("请选择「打开分镜.html」所在的文件夹。");
    await loadProjectFolder(folder);
    await recentDirectory(folder,"copy:"+id).catch(()=>{});
    history.replaceState(null,"",location.pathname+location.hash);
  }
  if (known && await known.queryPermission({mode:"readwrite"}).catch(()=>null)==="granted" && await isTarget(known)) {
    await projectAction(()=>load(known));
    return true;
  }
  $("welcome").querySelector("h1").firstChild.textContent = "继续编辑「"+name+"」";
  status.hidden = false;
  status.textContent = "选择「打开分镜.html」所在的文件夹";
  open.textContent = "选择项目文件夹";
  $("create").classList.remove("primary"); open.classList.add("primary");
  open.onclick = () => run(()=>projectAction(async()=>load(await picker())));
  return true;
}

async function restoreRecentProject() {
  const fromFile=new URLSearchParams(location.hash.slice(1));
  if (fromFile.has("entry") && fromFile.has("token")) return openDesktopEntry(fromFile);
  // 从收藏夹或复制的地址打开时，# 后面写着是哪个项目。
  let wanted="";
  try { wanted=decodeURIComponent(location.hash.slice(1)); } catch {}
  if (location.hash) history.replaceState(null,"",plainAddress());
  if (fromFile.has("updated")) {
    wanted="";
    if (fromFile.has("from")) await adoptProjectHistory(fromFile.get("from")).catch(()=>{});
    message("已从 "+fromFile.get("updated")+" 更新到 "+release.version);
  }
  try {
    const reloading = performance.getEntriesByType("navigation")[0]?.type === "reload";
    const resumeKey = reloading ? sessionStorage.getItem(sessionProjectKey) : null;
    sessionStorage.setItem(sessionProjectKey,"home");
    const {items,last} = await recentProjectList();
    if (reloading) {
      let keys;
      try { keys=JSON.parse(sessionStorage.getItem(openTabsKey)); } catch {}
      if (Array.isArray(keys)) restoreTabList(keys,items);
    }
    await showRecentProjects(items);
    if (!reloading && await openFromPreview()) return;
    if (!reloading && wanted) {
      const byPath=await recentDirectory(undefined,"path:"+wanted.replaceAll("/","\\")).catch(()=>null);
      const same=items.filter(item=>item.name===wanted), folder=byPath || (same.length===1 ? same[0].folder : null);
      if (folder && await folder.queryPermission({mode:"readwrite"}).catch(()=>null)==="granted") return projectAction(()=>loadProjectFolder(folder));
    }
    if (reloading && resumeKey!=="home") {
      const item = items.find(item=>item.key===resumeKey) || (!resumeKey && last ? {folder:last} : null);
      if (item && await item.folder.queryPermission({mode:"readwrite"})==="granted") await projectAction(()=>loadProjectFolder(item.folder));
    }
  } catch(error) { message("最近项目读取失败。"+error.message,true); }
}
restoreRecentProject().catch(error=>message(error.message,true));
