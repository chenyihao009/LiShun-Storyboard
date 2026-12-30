"use strict";
const entryFormat="lishun-entry/1";
const entryNames=new WeakMap();
function projectEntryName(project) {
  let stem=project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").replace(/[. ]+$/,"").slice(0,240) || "分镜";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(stem)) stem="_"+stem;
  return stem+".lishun";
}
function projectEntry(project) {
  return {format:entryFormat,projectId:project.id,name:project.name,manifest:bookFile};
}
async function readProjectEntry(handle) {
  const file=await handle.getFile();
  if(file.size>65536) throw Error("这个文件不是理顺分镜项目入口。");
  const e=JSON.parse(await file.text());
  if(e?.format!==entryFormat || typeof e.projectId!=="string" || typeof e.name!=="string" || e.manifest!==bookFile)
    throw Error("这个文件不是理顺分镜项目入口。");
  return e;
}
async function syncProjectEntry(dir,project,verify=false) {
  const name=projectEntryName(project);
  if(!verify && entryNames.get(dir)===name) return;
  const obsolete=[];
  let present=false;
  for await(const [file,handle] of dir.entries()){
    if(handle.kind!=="file" || !file.toLowerCase().endsWith(".lishun"))continue;
    const entry=await readProjectEntry(handle).catch(()=>null);
    if(file.toLowerCase()===name.toLowerCase()){
      if(entry?.projectId!==project.id)throw Error("同名入口已被其他文件占用："+file);
      present=entry.name===project.name;
    } else if(entry?.projectId===project.id && (projectEntryName(entry)===file || file==="我的分镜.lishun")){
      obsolete.push(file);
    }
  }
  if(!present)await write(dir,name,JSON.stringify(projectEntry(project),null,2));
  for(const file of obsolete)await dir.removeEntry(file);
  entryNames.set(dir,name);
}
async function openEntryFile() {
  const [handle]=await showOpenFilePicker({id:"lishun-entry",types:[{description:"理顺分镜项目",accept:{"application/json":[".lishun"]}}]});
  const entry=await readProjectEntry(handle);
  async function openFrom(dir) {
    const relative=await dir.resolve(handle);
    if(relative?.length!==1) throw Error("请选择包含刚才那个 .lishun 文件的文件夹。");
    const project=JSON.parse(await (await (await dir.getFileHandle(bookFile)).getFile()).text());
    if(project.id!==entry.projectId) throw Error("项目入口与此目录的分镜数据不匹配。");
    await loadProjectFolder(dir);
  }
  const known=await recentDirectory(undefined,"entry:"+entry.projectId).catch(()=>null);
  if(known && await known.queryPermission({mode:"readwrite"})==="granted" && (await known.resolve(handle))?.length===1) return openFrom(known);
  modal("打开「"+entry.name+"」",make("p","hint","请授权包含 "+handle.name+" 的文件夹，以读取分镜和素材。"),
    button("打开所在文件夹",()=>projectAction(async()=>{const dir=await showDirectoryPicker({mode:"readwrite",startIn:handle});await openFrom(dir);if($("dialog").open)$("dialog").close();}),"primary"));
}

