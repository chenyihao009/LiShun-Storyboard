"use strict";

const entryWindow = crypto.randomUUID();
const entryChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("lishun-open:"+location.pathname) : null;

async function matchingEntry(folder,ticket) {
  if (!folder) return false;
  try {
    const info = await readLocation(folder);
    return info.projectId===ticket.id && info.token===ticket.token;
  } catch { return false; }
}

// 同一个项目 ID 可能来自多个文件夹副本。用启动器刚写入的凭据核对实际目录。
async function entryFolders(ticket) {
  const handles = openProjects.map(tab=>tab.folder);
  const byPath = await recentDirectory(undefined,"path:"+ticket.path).catch(()=>null);
  const byId = await recentDirectory(undefined,"entry:"+ticket.id).catch(()=>null);
  const history = await projectHistory().catch(()=>[]);
  return [...handles,byPath,byId,...history.filter(h=>h.id===ticket.id).map(h=>h.folder)].filter(Boolean);
}

async function grantedEntry(ticket) {
  if(ticket.session) {
    const dir=new NativeDirectory(ticket.path,"",ticket.session);
    if(await matchingEntry(dir,ticket)){dir.connect();return dir;}
  }
  for (const folder of await entryFolders(ticket)) {
    if (await folder.queryPermission({mode:"readwrite"}).catch(()=>null)==="granted" && await matchingEntry(folder,ticket)) return folder;
  }
  // 已授权的父目录也可打开其下新建或移动过来的项目。
  const full=ticket.path.replaceAll("/",String.fromCharCode(92));
  const knownParents=await recentDirectory(undefined,null).catch(()=>[]);
  for (const [base,parent] of knownParents) {
    const prefix=base.replace(/[\\/]+$/,"")+String.fromCharCode(92);
    if (!full.toLowerCase().startsWith(prefix.toLowerCase())) continue;
    try {
      if (await parent.queryPermission({mode:"readwrite"})!=="granted") continue;
      let dir=parent;
      for (const part of full.slice(prefix.length).split(String.fromCharCode(92))) dir=await dir.getDirectoryHandle(part);
      if (await matchingEntry(dir,ticket)) return dir;
    } catch { /* 过期的目录记录稍后可重新授权。 */ }
  }
}

if (entryChannel) entryChannel.addEventListener("message", async ({data})=>{
  if (!data?.ticket || !book || projectBusy || imports || $("dialog").open || $("imageViewer").open) return;
  if (data.type!=="find" && !(data.type==="open" && data.to===entryWindow)) return;
  const {ticket} = data;
  try {
    if(data.type==="find" && ticket.native) {
      const alreadyOpen=openProjects.some(t=>t.folder.nativeRoot?.toLowerCase()===ticket.path.toLowerCase());
      entryChannel.postMessage({type:"available",token:ticket.token,window:entryWindow,alreadyOpen,native:true});
      return;
    }
    const folder=await grantedEntry(ticket);
    if (!folder || projectBusy || imports) return;
    if (data.type==="find") {
      const tab=await findProjectTab(folder);
      entryChannel.postMessage({type:"available",token:ticket.token,window:entryWindow,alreadyOpen:!!tab});
    } else {
      await projectAction(()=>loadProjectFolder(folder));
      if (!root || !await folder.isSameEntry(root)) return;
      window.focus();
      entryChannel.postMessage({type:"opened",token:ticket.token,window:entryWindow});
    }
  } catch { /* 发起窗口仍可在本页打开。 */ }
});

async function offerEntry(ticket) {
  if (!entryChannel) return false;
  const offers=[];
  let owner, finish;
  const listen=({data})=>{
    if (data?.token!==ticket.token) return;
    if (data.type==="available" && (!ticket.session || data.native)) offers.push(data);
    if (data.type==="opened" && data.window===owner) finish?.(true);
  };
  entryChannel.addEventListener("message",listen);
  try {
    entryChannel.postMessage({type:"find",ticket:{...ticket,session:null,native:!!ticket.session}});
    await new Promise(r=>setTimeout(r,300));
    owner=(offers.find(o=>o.alreadyOpen)||offers[0])?.window;
    if (!owner) return false;
    return await new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(false),4000);
      finish=value=>{clearTimeout(timer);resolve(value);};
      entryChannel.postMessage({type:"open",to:owner,ticket});
    });
  } finally { entryChannel.removeEventListener("message",listen); }
}

// 有过只读授权的父目录也可以用于精确定位，只向目标项目申请写入权限。
async function entryStartDirectory(ticket) {
  const pathKey=s=>s.replaceAll("/","\\").replace(/\\+$/,"").toLowerCase();
  const full=pathKey(ticket.path);
  const records=await recentDirectory(undefined,null).catch(()=>[]);
  const matches=records.map(([path,dir])=>({base:pathKey(path),dir}))
    .filter(({base})=>full===base || full.startsWith(base+"\\"))
    .sort((a,b)=>b.base.length-a.base.length);
  let startIn;
  for(const {base,dir} of matches) {
    if(dir instanceof NativeDirectory)continue;
    if(base===full){
      if(await dir.queryPermission({mode:"read"}).catch(()=>null)!=="granted" || await matchingEntry(dir,ticket))return {exact:dir,startIn:dir};
      continue;
    }
    try {
      if(await dir.queryPermission({mode:"read"})!=="granted")continue;
      let target=dir;
      const components=ticket.path.replaceAll("/","\\").slice(base.length+1).split("\\").filter(Boolean);
      for(const part of components){startIn??=target;target=await target.getDirectoryHandle(part);}
      if(await matchingEntry(target,ticket))return {exact:target,startIn:target};
    } catch { /* 原目录已移动时，仍提供已知的起始位置。 */ }
  }
  return {exact:null,startIn};
}

async function openDesktopEntry(params) {
  const ticket={id:params.get("entry"),token:params.get("token"),path:params.get("folder")||"",session:params.get("session")};
  const locator=params.get("locator"), name=params.get("name")||"分镜项目";
  const open=$("open"), status=$("homeStatus");
  document.querySelector("#entryAccess")?.remove();
  $("welcome").querySelector("h1").textContent="打开「"+name+"」";
  status.hidden=false;status.textContent=ticket.path;
  if (book && (projectBusy || imports)) throw Error("请等待当前操作完成后，再双击项目文件。");
  if(ticket.session) history.replaceState(null,"",location.pathname+location.search);
  if (!book && await offerEntry(ticket)) {
    status.textContent="已在理顺分镜窗口打开「"+name+"」。";open.hidden=true;window.close();return;
  }
  const panel=make("div");panel.id="entryAccess";
  async function load(dir) {
    if (!await matchingEntry(dir,ticket)) throw Error("请选择这个项目所在的文件夹："+ticket.path);
    await loadProjectFolder(dir);
    await recentDirectory(dir,"path:"+ticket.path).catch(()=>{});
    panel.remove();showAddress();
    if ($("dialog").open) $("dialog").close();
    open.textContent="打开项目";open.onclick=showOpenOptions;
  }
  const known=await grantedEntry(ticket);
  if (known) return projectAction(()=>load(known));
  // 仅以完整路径查找，不向同一个项目 ID 的另一份副本申请权限。
  const start=await entryStartDirectory(ticket);
  let exact=start.exact;
  const manual=button("选择文件夹",()=>projectAction(async()=>{
    const options={mode:"readwrite",id:"lishun-entry"};
    if(exact || start.startIn) options.startIn=exact || start.startIn;
    await load(await showDirectoryPicker(options));
  }));
  const copy=button("复制文件夹路径",async()=>{await navigator.clipboard.writeText(ticket.path);message("已复制项目文件夹路径");});
  const hint=make("p","hint");
  const locate=make("a","entryLocate","定位项目文件夹");
  const canLocate=/^[a-f0-9]{64}$/.test(locator) && /^[a-f0-9-]{36}$/.test(ticket.token);
  if(canLocate)locate.href="lishun-frame-reveal://entry-folder/"+locator+"/"+ticket.token;
  const drop=make("div","entryDrop","将选中的项目文件夹拖到这里");
  drop.ondragover=e=>{if(e.dataTransfer.types.includes("Files")){e.preventDefault();e.dataTransfer.dropEffect="copy";}};
  drop.ondrop=e=>{
    e.preventDefault();
    const handle=e.dataTransfer.items[0]?.getAsFileSystemHandle?.();
    run(()=>projectAction(async()=>{
      const dir=await handle;
      if(dir?.kind!=="directory")throw Error("请拖入整个项目文件夹。");
      if(!await matchingEntry(dir,ticket))throw Error("所拖文件夹与当前项目不符："+ticket.path);
      exact=dir;
      if(await dir.queryPermission({mode:"readwrite"})==="granted")return load(dir);
      update();hint.textContent="已定位到目标文件夹，点击「授权并打开项目」即可。";
    }));
  };
  const controls=make("div","actions");controls.append(manual,copy);
  const primary=book?make("button","primary"):open;
  function update(){
    const label=exact?"授权并打开项目":canLocate?"定位项目文件夹":"选择项目文件夹";
    primary.hidden=false;primary.textContent=label;
    primary.onclick=()=>{
      if(!exact){if(canLocate)locate.click();else manual.click();return;}
      run(()=>projectAction(async()=>{
        const allowed=await exact.requestPermission({mode:"readwrite"}).catch(()=>null);
        if(allowed==="granted" && await matchingEntry(exact,ticket))return load(exact);
        if(allowed==="granted"){exact=null;update();}
        message("可点击「定位项目文件夹」，将选中的文件夹拖入。");
      }));
    };
    hint.textContent=exact?"已找到项目目录，可直接授权打开。":canLocate?"点击定位后，资源管理器会选中目标文件夹。把它拖到下方即可。":"可拖入项目文件夹，或复制路径到文件夹选择框。";
    locate.hidden=!exact || !canLocate;
  }
  panel.append(hint,locate,drop,controls);update();
  if(book)modal("打开「"+name+"」",make("p","hint",ticket.path),primary,panel);
  else status.after(panel);
}

window.addEventListener("hashchange",()=>{
  const params=new URLSearchParams(location.hash.slice(1));
  if (params.has("entry") && params.has("token")) run(()=>openDesktopEntry(params));
});