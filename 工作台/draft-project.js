"use strict";

// file:// pages cannot use origin-private file storage. Keep imported Blobs
// available to the normal project readers until the first user-selected save.
class DraftFolder {
  kind = "directory";
  children = new Map();
  constructor(name) { this.name = name; }
  async isSameEntry(other) { return other === this; }
  async queryPermission() { return "denied"; }
  async resolve() { return null; }
  entries() { return this.children.entries(); }
  put(name,data) {
    const file = new File([data],name,{type:data.type || ""});
    this.children.set(name,{name,kind:"file",getFile:async()=>file});
  }
  async getFileHandle(name) {
    const handle=this.children.get(name);
    if (handle?.kind==="file") return handle;
    throw new DOMException(name,"NotFoundError");
  }
  async getDirectoryHandle(name,options={}) {
    if (!this.children.has(name) && options.create) this.children.set(name,new DraftFolder(name));
    const handle=this.children.get(name);
    if (handle?.kind==="directory") return handle;
    throw new DOMException(name,"NotFoundError");
  }
  async removeEntry(name) { this.children.delete(name); }
}

function blankProject(title,preset) {
  const project={format:"lishun-1",id:crypto.randomUUID(),name:title,originalFolderName:title,modifiedAt:Date.now(),
    cols:presets[preset].map(([name,width,visual])=>({name,width,visual:!!visual})),rows:[]};
  if(title==="我的分镜") project.projectNameConfirmed=true;
  project.rows.push(row(project));
  ensureBoardLayout(project);
  return project;
}

async function copyDraftFolder(source,dest,created) {
  for (const [name,handle] of source.entries()) {
    if (handle.kind==="directory") {
      const dir=await dest.getDirectoryHandle(name,{create:true});
      created.push([dest,name]);
      await copyDraftFolder(handle,dir,created);
    } else {
      created.push([dest,name]);
      await write(dest,name,await handle.getFile());
    }
  }
}

async function firstSave(parent,title,project,draftAssets=null,draftVideos=null) {
  const create=()=>createSavedFolder(parent,title,project,draftAssets,draftVideos);
  return navigator.locks ? navigator.locks.request("lishun-first-save-"+title.toLowerCase(),create) : create();
}

async function createSavedFolder(parent,title,project,draftAssets,draftVideos) {
  try {
    await parent.getDirectoryHandle(title);
    throw Error("同名项目文件夹已存在，请换一个文件名或存放位置。");
  } catch (e) { if (e.name!=="NotFoundError") throw e; }
  const dest=await parent.getDirectoryHandle(title,{create:true});
  const created=[[parent,title]];
  try {
    const assetFolder=await dest.getDirectoryHandle("assets",{create:true});
    created.push([dest,"assets"]);
    if (draftAssets) await copyDraftFolder(draftAssets,assetFolder,created);
    if (draftVideos) {
      const videos=await dest.getDirectoryHandle("videos",{create:true});
      created.push([dest,"videos"]);
      await copyDraftFolder(draftVideos,videos,created);
    }
    const saved={...project,name:title,originalFolderName:title};
    if(title==="我的分镜") saved.projectNameConfirmed=true;
    created.push([dest,bookFile]);
    const text = JSON.stringify(saved,null,2);
    await write(dest,bookFile,text);
    diskText.set(dest,text);
    created.push([dest,projectEntryName(saved)]);
    await syncProjectEntry(dest,saved);
    return {dest,assetFolder,saved};
  } catch (error) {
    // Only unwind our new files and empty directories. Preserve other entries.
    for (const [dir,name] of created.reverse()) await dir.removeEntry(name).catch(()=>{});
    throw error;
  }
}

function saveAsDraft(onSaved) {
  const input=make("input");
  input.value=book.name==="我的分镜" && !book.projectNameConfirmed ? "" : projectEntryName(book);
  input.placeholder="输入项目名称";
  const go=button("选择存放位置并保存",()=>projectAction(async()=>{
    const title=input.value.trim().replace(/\.lishun$/i,"");
    validateProjectName(title);
    const parent=await picker();
    await save();
    const {dest,assetFolder,saved}=await firstSave(parent,title,book,assets,root.children.get("videos"));
    root=dest; assets=assetFolder;
    book.name=saved.name; book.originalFolderName=saved.originalFolderName;
    if(saved.projectNameConfirmed) book.projectNameConfirmed=true;
    for (const steps of [undoSteps,redoSteps]) for (let i=0;i<steps.length;i++) {
      const previous=JSON.parse(steps[i]);
      previous.name=title;previous.originalFolderName=title;
      if(saved.projectNameConfirmed) previous.projectNameConfirmed=true;
      steps[i]=JSON.stringify(previous);
    }
    currentSnapshot=contentSnapshot();
    Object.assign(activeProjectTab,{folder:dest,project:book,assets,name:title});
    $("dialog").close();
    lastGuide=null;
    showProjectName(); loadProjectLocation(parent); startInbox(); state("已保存");
    await storeRecentProject(dest).catch(()=>{});
    if (onSaved) await onSaved();
  }),"primary");
  go.dataset.firstSave="true";
  modal("另存为 .lishun",field("项目文件名",input),
    make("p","hint","在所选位置创建同名文件夹，把 .lishun 入口、分镜和素材一起保存。"),go);
  input.focus();input.setSelectionRange(0,book.name.length);
}

function manualSave() {
  if (projectBusy) return;
  if ($("dialog").open) {
    const first=$("dialogBody").querySelector("[data-first-save]");
    if (first) { first.click(); return; }
    if (!book || root instanceof DraftFolder) return;
  }
  if (!book) return newProject(true);
  if (imports) return message("正在复制素材，完成后即可保存。");
  if (document.activeElement?.matches("#grid .rowtag input,#grid .colRename")) document.activeElement.blur();
  if (root instanceof DraftFolder) return saveAsDraft();
  if (book.name==="我的分镜" && !book.projectNameConfirmed && !$("dialog").open) return renameProject();
  return run(async()=>{
    await save();
    await syncProjectEntry(root,book,true);
    if (!dirty) state("已保存");
  });
}

document.addEventListener("keydown",event=>{
  if (event.key.toLowerCase()!=="s" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  event.preventDefault();
  if (!event.repeat && !event.isComposing) manualSave();
},true);
