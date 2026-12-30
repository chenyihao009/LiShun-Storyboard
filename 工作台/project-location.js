"use strict";
let pathRequest=0;
const projectLocation={label:"",path:""};
const projectParents=new WeakMap();
async function relatedProjectPath(dir,parent) {
  const locations=await recentDirectory(undefined,null).catch(()=>[]);
  for(const [base,known] of locations){
    try {
      const parts=await known.resolve(dir);
      if(parts)return parts.length ? base.replace(/[\\/]$/,"")+"\\"+parts.join("\\") : base;
      if(!parent)continue;
      const relative=await parent.resolve(known);
      if(relative===null)continue;
      const suffix=relative.length ? "\\"+relative.join("\\") : "";
      if(!base.toLowerCase().endsWith(suffix.toLowerCase()))continue;
      return base.slice(0,base.length-suffix.length)+"\\"+dir.name;
    } catch { /* An old directory grant may no longer be available. */ }
  }
  return "";
}
// 地址栏 # 后面写当前项目的名称，不写磁盘路径，录屏和截图时不会带出其他文件夹名。前半段是软件自己所在的文件夹。
const plainAddress=()=>location.pathname+location.search;
function showAddress() {
  if(!activeProjectTab || !book)return;
  const hash="#"+encodeURI(book.name).replace(/[#=&]/g,encodeURIComponent);
  if(location.hash!==hash)history.replaceState(null,"",plainAddress()+hash);
}
async function loadProjectLocation(parent=null) {
  if(parent)projectParents.set(root,parent);
  const dir=root;
  projectLocation.path="";
  pathRequest++;
  if (dir instanceof DraftFolder) {
    projectLocation.label="尚未保存";
    return;
  }
  if(dir instanceof NativeDirectory) return showLocation(dir.nativeRoot);
  projectLocation.label="正在读取项目完整路径…";
  try {
    const info=await readLocation(dir);
    const absolute=typeof info.path==="string" && /^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(info.path);
    if (dir!==root) return;
    if(absolute && info.projectId===book.id && info.path.split(/[\\/]/).pop().toLowerCase()===dir.name.toLowerCase()){
      const known=await recentDirectory(undefined,"path:"+info.path).catch(()=>null);
      if(dir!==root)return;
      if(!known || await dir.isSameEntry(known)){
        if(dir===root)showLocation(info.path);
        return;
      }
    }
  } catch { /* This directory has no verified path yet. */ }
  if (dir!==root)return;
  const derived=await relatedProjectPath(dir,parent);
  if(dir!==root)return;
  if(derived){
    showLocation(derived);
    await write(dir,".lishun-location.json",JSON.stringify({projectId:book.id,path:derived})).catch(()=>{});
    return;
  }
  projectLocation.label="项目文件夹："+dir.name;
}
async function readLocation(dir) {
  const handle=await dir.getFileHandle(".lishun-location.json");
  return JSON.parse(await (await handle.getFile()).text());
}
function showLocation(path) {
  recentDirectory(root,"path:"+path).catch(()=>{});
  const parent=projectParents.get(root);
  if(parent){
    const base=path.slice(0,path.lastIndexOf("\\"));
    recentDirectory(parent,"path:"+(/^[A-Za-z]:$/.test(base)?base+"\\":base)).catch(()=>{});
  }
  projectLocation.label="项目文件夹："+path;
  projectLocation.path=path;
}
async function locateProjectFolder(interactive=true){
  const dir=root, id=book.id, token=crypto.randomUUID(), request=++pathRequest;
  if(dir instanceof NativeDirectory) {
    showLocation(dir.nativeRoot);
    if(interactive)await dir.request("show");
    return;
  }
  const key=await digest(new TextEncoder().encode(id));
  await write(dir,".lishun-path-request.json",JSON.stringify({key,token,projectId:id}));
  if (request!==pathRequest) return;
  const a=make("a");a.href="lishun-frame-reveal://"+(interactive?"location":"resolve")+"/"+key+"/"+token+"/"+encodeURIComponent(dir.name);a.click();

  for (let i=0;i<(interactive?120:16) && request===pathRequest;i++) {
    await new Promise(resolve=>setTimeout(resolve,500));
    try {
      const info=await readLocation(dir);
      if (request===pathRequest && info.token===token && info.projectId===id) {showLocation(info.path);return;}
    } catch { /* Wait for the native reply. */ }
  }
  if (interactive && request===pathRequest) message("尚未收到路径。可在项目菜单中重新读取完整路径。");
}
