"use strict";

// The launcher owns the base directory. Keep its temporary key out of project files
// and the persistent list of recent projects. A page refresh can reuse this session.
const nativeSessions=new Map();
// 双击 .lishun 建立的连接会在关掉网页半小时后、重启电脑后失效。项目位置和 ID 都记着，
// 由后台的「理顺分镜.exe」重新连上；只认 ID 一致的项目。
const nativeReconnects=new Map();
async function nativeProjectId(path) {
  const same=folder=>folder?.nativeRoot?.toLowerCase()===path.toLowerCase() && !folder.relative;
  for(const [,record] of await recentDirectory(undefined,null,"history:"))if(same(record?.folder) && record.id)return record.id;
  for(const [id,folder] of await recentDirectory(undefined,null,"entry:"))if(same(folder))return id;
  return "";
}
async function askNativeSession(path,id) {
  const ep=await localCopyEndpoint();
  const res=await fetch("http://127.0.0.1:"+ep.port+"/project",{method:"POST",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(4000),
    headers:{Authorization:"Bearer "+ep.token,"Content-Type":"application/json"},body:JSON.stringify({path,id})});
  if(res.status===404)throw new DOMException("项目不在原来的位置："+path+"。请点「打开项目」重新选择。","NotFoundError");
  if(!res.ok)throw Error("没有响应");
  return (await res.json()).session;
}
async function connectNativeAgain(path,start) {
  const id=await nativeProjectId(path).catch(()=>"");
  if(!id)return "";
  const ask=async()=>{try{return await askNativeSession(path,id);}catch(error){if(error.name==="NotFoundError")throw error;return "";}};
  let session=await ask();
  if(!session && start) {
    // 后台程序没有运行，请系统把它启动起来，再等它写好连接信息。
    message("正在连接项目…");
    const link=make("a");link.href="lishun-copy-images://start";link.click();
    for(const end=Date.now()+20000;!session && Date.now()<end;){await new Promise(r=>setTimeout(r,500));session=await ask();}
    if(session)$("notice").hidden=true;
  }
  return session;
}
function reconnectNative(path,start) {
  const key=path.toLowerCase()+(start?":start":"");
  if(!nativeReconnects.has(key))nativeReconnects.set(key,connectNativeAgain(path,start).finally(()=>nativeReconnects.delete(key)));
  return nativeReconnects.get(key);
}
class NativeDirectory {
  constructor(path,relative="",session="") {
    this.kind="directory";
    this.nativeRoot=path;
    this.relative=relative;
    this.name=(relative || path).split(/[\\/]/).pop();
    if(session) Object.defineProperty(this,"pendingSession",{value:session,configurable:true});
  }
  connect() {
    const session=this.pendingSession;
    if(session) {
      delete this.pendingSession;
      this.keepSession(session);
    }
  }
  keepSession(session) {
    nativeSessions.set(this.nativeRoot,session);
    try {sessionStorage.setItem("lishun-session:"+this.nativeRoot,session);} catch {}
  }
  static revive(record) {
    if(record?.kind==="directory" && record.nativeRoot) return new NativeDirectory(record.nativeRoot,record.relative);
    if(record?.folder?.nativeRoot) record.folder=NativeDirectory.revive(record.folder);
    return record;
  }
  child(name) {
    if(!name || /[\\/:]/.test(name) || name==="." || name==="..") throw Error("文件名无效。");
    return this.relative ? this.relative+"/"+name : name;
  }
  async request(op,path=this.relative,body,original,start=false) {
    let session=this.pendingSession || nativeSessions.get(this.nativeRoot);
    if(!session)try {session=sessionStorage.getItem("lishun-session:"+this.nativeRoot);} catch {}
    const send=async()=>{
      if(!/^\d{1,5}\.[A-F0-9]{64}$/.test(session))return null;
      const [port,key]=session.split(".");
      const headers={Authorization:"Bearer "+key,"X-Path":encodeURIComponent(path)};
      if(original) headers["X-Original"]=encodeURIComponent(original);
      return fetch("http://127.0.0.1:"+port+"/project/"+op,{
        method:"POST",headers,body,redirect:"error",credentials:"omit",referrerPolicy:"no-referrer"
      }).catch(()=>null);
    };
    let response=await send();
    if(!response && !this.pendingSession) {
      session=await reconnectNative(this.nativeRoot,start);
      if(session){this.keepSession(session);response=await send();}
    }
    if(!response)throw Error("项目没有连上。请双击软件目录的「理顺分镜.exe」，再试一次。");
    if(response.status===404 || (op==="read" && response.status===204))throw new DOMException("找不到 "+path,"NotFoundError");
    if(!response.ok) throw Error((await response.json().catch(()=>null))?.error || "项目读写失败。");
    return response;
  }
  async queryPermission(){
    try {await this.request("dir");return "granted";} catch {return "denied";}
  }
  async requestPermission(){await this.request("dir",this.relative,undefined,undefined,true);return "granted";}
  async resolve(other) {
    if(other?.nativeRoot?.toLowerCase()!==this.nativeRoot.toLowerCase())return null;
    if(this.relative===other.relative)return [];
    const base=this.relative ? this.relative+"/" : "";
    return other.relative.startsWith(base) ? other.relative.slice(base.length).split("/") : null;
  }
  async isSameEntry(other) {
    if(other?.nativeRoot)return (await this.resolve(other))?.length===0;
    if(this.relative || other?.kind!=="directory" || other.name.toLowerCase()!==this.name.toLowerCase())return false;
    try {
      if(await other.queryPermission({mode:"read"})!=="granted")return false;
      const [a,b]=await Promise.all([readLocation(this),readLocation(other)]);
      return !!a.token && a.token===b.token && a.projectId===b.projectId;
    } catch {return false;}
  }
  async getDirectoryHandle(name,{create=false}={}) {
    const path=this.child(name);
    await this.request(create?"mkdir":"dir",path);
    return new NativeDirectory(this.nativeRoot,path);
  }
  async getFileHandle(name) {
    const path=this.child(name);
    return {name,kind:"file",getFile:async()=>{
      const res=await this.request("read",path);
      const blob=await res.blob();
      const ext=name.split(".").pop().toLowerCase();
      const type=({mp4:"video/mp4",mov:"video/quicktime",m4v:"video/mp4",webm:"video/webm",webp:"image/webp",avif:"image/avif",m4a:"audio/mp4",mp3:"audio/mpeg",ogg:"audio/ogg",wav:"audio/wav"})[ext] || blob.type;
      return new File([blob],name,{type,lastModified:Number(res.headers.get("X-Time"))});
    }};
  }
  async *entries() {
    for(const {name,directory} of await (await this.request("list")).json()) {
      yield [name,directory ? new NativeDirectory(this.nativeRoot,this.child(name)) : await this.getFileHandle(name)];
    }
  }
  async put(name,data){await this.request("write",this.child(name),data);}
  async removeEntry(name){await this.request("remove",this.child(name));}
}

setInterval(()=>{
  for(const {folder} of openProjects)if(folder instanceof NativeDirectory)folder.queryPermission();
},60000);

