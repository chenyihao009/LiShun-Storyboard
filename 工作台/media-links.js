"use strict";
const linkedFolders=new Map();
const sourceByMedia=new Map();

function validMediaPath(path) {
  return typeof path==="string" && /^(assets|videos)\/[^<>:"/\\|?*\x00-\x1f]+$/.test(path) && !/[. ]$/.test(path);
}
async function mediaFileIn(dir,path) {
  if(!validMediaPath(path))throw Error("无效的素材路径："+path);
  const [group,name]=path.split("/");
  return (await (await (await dir.getDirectoryHandle(group)).getFileHandle(name)).getFile());
}
function sourceLabel(source) {return source.folder || source.name;}
function localMediaUrl(folder,path) {
  if(!validMediaPath(path) || typeof folder!=="string")return "";
  const clean=folder.replace(/\\/g,"/").replace(/\/$/,"");
  let base;
  if(/^[a-z]:($|\/)/i.test(clean))base="file:///"+clean.slice(0,2)+clean.slice(2).split("/").map(encodeURIComponent).join("/");
  else if(/^\/\/[\w.-]+\/[^/]+/.test(clean))base="file://"+clean.slice(2).split("/").map(encodeURIComponent).join("/");
  else return "";
  return base+"/"+path.split("/").map(encodeURIComponent).join("/");
}
async function restoreMediaSources(project) {
  sourceByMedia.clear();linkedFolders.clear();
  for(const src of project.mediaSources || []) {
    for(const path of src.paths)sourceByMedia.set(path,src);
    const handle=await recentDirectory(undefined,"media-source:"+src.id).catch(()=>null);
    if(handle && await handle.queryPermission({mode:"read"})==="granted")linkedFolders.set(src.id,handle);
  }
  $("linkMedia").hidden=!sourceByMedia.size;
}
function validMediaSources(sources){
  if(sources===undefined)return true;
  if(!Array.isArray(sources))return false;
  const ids=new Set(),paths=new Set();
  return sources.every(s=>{
    if(!s || typeof s.id!=="string" || ids.has(s.id) || typeof s.name!=="string" || typeof s.folder!=="string" || !Array.isArray(s.paths))return false;
    ids.add(s.id);
    return s.paths.every(path=>{if(!validMediaPath(path)||paths.has(path))return false;paths.add(path);return true;});
  });
}
function mediaRoot(path){
  const src=sourceByMedia.get(path);
  if(!src)return root;
  const dir=linkedFolders.get(src.id);
  if(!dir)throw Error("请点击「关联素材」，选择 "+sourceLabel(src));
  return dir;
}
async function readMedia(path){return mediaFileIn(mediaRoot(path),path);}

async function checkLinkedFiles(dir,paths){
  for(const path of paths) {
    try {await mediaFileIn(dir,path);}
    catch {throw Error("所选目录缺少 "+path+"。请选择包含对应 assets 或 videos 的素材根目录。");}
  }
}
function chooseMediaSources(){
  const paths=collectProjectMedia(book);
  const buttons=(book.mediaSources || []).filter(src=>src.paths.some(p=>paths.has(p))).map(src=>{
    const label=linkedFolders.has(src.id)?"更换目录":"选择素材目录";
    return button(label+" · "+sourceLabel(src),()=>projectAction(async()=>{
      const dir=await showDirectoryPicker({id:"lishun-media",mode:"read"});
      await checkLinkedFiles(dir,src.paths.filter(p=>paths.has(p)));
      linkedFolders.set(src.id,dir);
      await recentDirectory(dir,"media-source:"+src.id).catch(()=>{});
      for(const path of src.paths){
        previews.get(path)?.then(URL.revokeObjectURL,()=>{});previews.delete(path);
      }
      $("dialog").close();
      draw();loadScriptEditor();
      if(!$("whiteboardView").hidden)paintWhiteboard();
      if(!$("videoView").hidden)await showVideo(currentVideoId);
      message("已关联素材目录："+dir.name);
    }));
  });
  modal("关联素材",make("p","hint","选择保存原项目素材的文件夹。新加入的素材保存在当前项目，已有链接继续读取原文件。"),...buttons);
}
function bindPreviewLinks() {
  for(const button of document.querySelectorAll("button[data-source]")) {
    button.onclick=async()=>{
      const status=button.parentElement.querySelector("small");
      const urls=new Map();
      try {
        const dir=await showDirectoryPicker({mode:"read",id:"lishun-media"});
        const elements=[...document.querySelectorAll("[data-media-path]")].filter(el=>el.dataset.source===button.dataset.source);
        for(const el of elements) {
          const path=el.dataset.mediaPath;
          if(!urls.has(path))urls.set(path,URL.createObjectURL(await mediaFileIn(dir,path)));
        }
        for(const el of elements){
          if(el.src.startsWith("blob:"))URL.revokeObjectURL(el.src);
          el.src=urls.get(el.dataset.mediaPath);
          if(el.parentElement.tagName==="A")el.parentElement.href=el.src;
        }
        status.textContent="已关联 "+dir.name;
      } catch(e){
        for(const url of urls.values())URL.revokeObjectURL(url);
        if(e.name!=="AbortError")status.textContent="关联失败："+e.message;
      }
    };
  }
}
if(document.documentElement.dataset.linkedPreview==="true")bindPreviewLinks();
else document.getElementById("linkMedia").onclick=()=>run(chooseMediaSources);
