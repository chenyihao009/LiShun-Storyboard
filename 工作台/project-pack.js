"use strict";

const previewName = "打开分镜.html";
const editorDir = "工作台";
const runtimeName = "portable-runtime.js";
const emptyEntry = new Blob();

// 当前版本保存在项目顶层，其他版本保存在各自的 content 中。始终按标签顺序打包。
function projectContents(project) {
  function versions(kind) {
    const list=versionList(project,kind);
    return list.items.map(item=>({
      name:item.name, content:item.id===list.active ? project : item.content
    }));
  }
  const scripts=project.versions?.script || project.scriptText?.trim() || project.scriptHtml?.trim()
    ? versions("script") : [];
  const boards=versions("board");
  const shots=boards.reduce((sum,b)=>sum+b.content.rows.length,0);
  const summary=[scripts.length ? scripts.length+" 份文案" : "暂无独立文案",
    boards.length+" 张分镜表", "共 "+shots+" 个镜头"].join(" · ");
  return {scripts,boards,summary};
}

// Generate plain HTML with relative media paths. It can be opened straight
// from disk without a server, directory permission, or the original machine.
function projectPreview(project, contents=projectContents(project)) {
  const doc = document.implementation.createHTMLDocument(project.name + " · 理顺分镜");
  doc.documentElement.lang = "zh-CN";
  const make = (tag,cls,text) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  const charset = doc.createElement("meta");
  charset.setAttribute("charset","utf-8");
  const viewport = doc.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width,initial-scale=1";
  const css = doc.createElement("link");
  css.rel = "stylesheet";
  css.href = editorDir + "/preview.css";
  doc.head.prepend(charset,viewport,css);
  const header = make("header"), title = make("h1","",project.name);
  const edit = make("a","edit","继续编辑");
  edit.setAttribute("href",editorDir + "/index.html?edit=" + encodeURIComponent(project.workingCopyId) + "&name=" + encodeURIComponent(project.name));
  header.id="project-top";
  header.append(title,make("small","",contents.summary),edit);
  const nav=make("nav"), main=make("main");
  nav.setAttribute("aria-label","项目目录");
  doc.body.append(header,nav);
  function versionSections(kind,label,versions,render) {
    if (!versions.length) return;
    const line=make("div"), links=make("div","links");
    line.append(make("strong","",label),links);
    nav.append(line);
    versions.forEach(({name,content},index)=>{
      const section=make("section",kind+"Version");
      section.id=kind+"-"+(index+1);
      const link=make("a","",name);
      link.setAttribute("href","#"+section.id);
      if (kind==="board") link.append(make("small","",content.rows.length+" 镜"));
      links.append(link);
      const heading=make("div","versionHeading"), back=make("a","","返回目录");
      back.setAttribute("href","#project-top");
      heading.append(make("small","",label+" "+(index+1)),make("h2","",name),back);
      section.append(heading,render(content));
      main.append(section);
    });
  }
  const sources=new Map();
  for(const src of project.mediaSources || []) {
    for(const p of src.paths)sources.set(p,src);
  }
  function attachMedia(el,p,link) {
    const src=sources.get(p);
    const url=src ? localMediaUrl(src.folder,p) : p.split("/").map(encodeURIComponent).join("/");
    if(src){el.dataset.source=src.id;el.dataset.mediaPath=p;}
    if(url){
      el.setAttribute("src",url);
      if(link)link.setAttribute("href",url);
    }
  }
  if(sources.size){
    doc.documentElement.dataset.linkedPreview="true";
    const script=make("script");script.src=editorDir+"/media-links.js";script.defer=true;doc.head.append(script);
    const info=make("section");
    info.append(make("h2","","链接素材"),make("p","","如果图片或视频未显示，请选择保存原项目 assets 和 videos 的文件夹。"));
    for(const src of project.mediaSources){
      const line=make("p"),btn=make("button","","关联素材目录");
      btn.dataset.source=src.id;line.append(btn,make("small",""," "+sourceLabel(src)));info.append(line);
    }
    doc.body.append(info);
  }
  doc.body.append(main);
  versionSections("script","文案",contents.scripts,draft=>{
    const content=make("div","scriptText");
    if (draft.scriptHtml) content.append(cleanScript(draft.scriptHtml));
    for (const img of content.querySelectorAll("img[data-script-image]")) {
      attachMedia(img,img.dataset.scriptImage);
      img.loading="lazy";
    }
    if (!content.textContent.trim() && !content.querySelector("img,hr")) {
      if (draft.scriptText?.trim()) content.textContent=draft.scriptText;
      else content.append(make("small","","此文案暂无内容"));
    }
    return content;
  });

  versionSections("board","分镜表",contents.boards,board=>{
    const sheet = make("div","previewSheet"), table = make("table");
    const columns = boardColumns(board);
    columns[0] ??= {name:"镜号",width:180};
    const heading = table.createTHead().insertRow();
    for (const col of columns) {
      const th = make("th","",col.name);
      th.style.width = Math.max(80,Math.min(1600,col.width)) + "px";
      heading.append(th);
    }
    const body = table.createTBody();
    for (const shot of board.rows) {
      const row = body.insertRow();
      boardCells(shot).forEach((cell,index) => {
        const td = row.insertCell();
        if (!index) td.append(make("strong","",shot.name));
        if (!cell) return;
        if (cell.text) {
          const p = make("p");
          renderCellText(p,cellTextRuns(cell)); td.append(p);
        }
        if (cell.locked && !cell.images.length) td.append(make("small","","已定稿"));
        cell.images.forEach((image,n) => {
          const fig = make("figure");
          let shown;
          if (image.video) {
            shown = make("video");
            shown.controls = true;
            shown.preload = "metadata";
            attachMedia(shown,image.video.path);
          } else {
            const img = make("img");
            shown = make("a");
            attachMedia(img,image.path,shown);
            img.loading = "lazy";
            img.alt = image.name;
            shown.append(img);
          }
          const tags = ["V"+(n+1)];
          if (n === cell.pick) tags.push(cell.locked ? "定稿" : "当前");
          fig.append(shown,make("figcaption","",tags.join(" · ")),imageMarks(image));
          td.append(fig);
        });
      });
    }
    sheet.append(table);
    if (!board.rows.length) sheet.append(make("p","hint","此表暂无镜头"));
    return sheet;
  });
  if (project.videos?.length) {
    const section = make("section");
    section.append(make("h2","","视频素材"));
    for (const record of project.videos) {
      const detail = make("details");
      detail.append(make("summary","",videoDisplayName(record)));
      const video = make(recordAudioType(record) ? "audio" : "video");
      video.controls = true;
      video.preload = "none";
      attachMedia(video,record.path);
      detail.append(video);
      if (record.memo) detail.append(make("p","",record.memo));
      if (record.prompt) detail.append(make("strong","","提示词"),make("p","",record.prompt));
      for (const mark of record.marks) {
        const end = mark.end === null ? "" : " – " + timestamp(mark.end);
        detail.append(make("p","",timestamp(mark.start) + end + "　" + mark.status + "　" + mark.text));
      }
      section.append(detail);
    }
    doc.body.append(section);
  }
  if (project.whiteboard?.length) {
    const section=make("section"), scroll=make("div","previewWbScroll"), canvas=make("div","previewWb");
    let w=0,h=0;
    for (const item of project.whiteboard) {
      const el=make("figure","previewWbItem"), img=make("img");
      fitItem(el,item);attachMedia(img,item.path);img.alt=item.name;
      el.append(img,make("figcaption","",item.name),imageMarks(item));canvas.append(el);
      const radius=Math.hypot(item.w,item.h)/2;w=Math.max(w,item.x+radius+60);h=Math.max(h,item.y+radius+60);
    }
    canvas.style.width=Math.ceil(w)+"px";canvas.style.height=Math.ceil(h)+"px";
    scroll.append(canvas);section.append(make("h2","","白板"),scroll);doc.body.append(section);
  }
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}

let runtimeLoading;
async function bundledEditor() {
  if (!globalThis.lishunEditorFiles) {
    if (!runtimeLoading) runtimeLoading = new Promise((resolve,reject) => {
      const script = make("script");
      script.src = runtimeName;
      script.onload = resolve;
      script.onerror = () => reject(Error("程序缺少打包组件，请完整解压最新版理顺分镜。"));
      document.head.append(script);
    }).finally(() => { runtimeLoading = null; });
    await runtimeLoading;
  }
  const files = globalThis.lishunEditorFiles;
  if (!files) throw Error("打包组件未能读取。");
  const entries = Object.entries(files).map(([name,encoded]) => {
    const bytes = Uint8Array.from(atob(encoded),char => char.charCodeAt(0));
    return [editorDir+"/"+name,new Blob([bytes])];
  });
  // Keep packaging available when running the editor from a previous package.
  entries.push([editorDir+"/"+runtimeName,new Blob(["globalThis.lishunEditorFiles=",JSON.stringify(files),";\n"])]);
  return entries;
}

async function addInboxEntries(dir, prefix, entries) {
  entries.push([prefix+"/",emptyEntry]);
  for await (const [name,handle] of dir.entries()) {
    const path = prefix + "/" + name;
    if (handle.kind === "directory") await addInboxEntries(handle,path,entries);
    else {
      let file = await handle.getFile();
      // ZIP extractors round file timestamps. Preserve a legacy ignore marker
      // by binding it to the same manifest contents in the portable copy.
      if (name === IGNORE_FILE) {
        let manifest;
        try { manifest = await (await dir.getFileHandle(manifestName)).getFile(); }
        catch (error) { if (error.name !== "NotFoundError") throw error; }
        if (manifest) {
          const text = await file.text(), stamp = manifest.lastModified + ":" + manifest.size;
          if (text.split("\n")[0] === stamp) {
            const hash = await digest(await manifest.arrayBuffer());
            file = new Blob(["sha256:"+hash,text.slice(stamp.length)]);
          }
        }
      }
      entries.push([path,file]);
    }
  }
}

function collectProjectMedia(project, contents=projectContents(project)) {
  const media = new Map();
  for (const {content:draft} of contents.scripts) if (draft.scriptHtml) {
    for (const img of cleanScript(draft.scriptHtml).querySelectorAll("img[data-script-image]"))
      media.set(img.dataset.scriptImage,img.alt);
  }
  for (const {content:board} of contents.boards) for (const shot of board.rows)
    for (const cell of boardCells(shot))
      for (const image of cell?.images || []) {
        media.set(image.path,image.name);
        if (image.video) media.set(image.video.path,image.video.name);
      }
  for (const video of project.videos || []) media.set(video.path,video.name);
  for (const image of project.whiteboard || []) media.set(image.path,image.name);
  return media;
}
async function linkSources(media) {
  const groups=new Map(), local={id:crypto.randomUUID(),name:root.name,folder:projectLocation.path || ""};
  for(const path of media.keys()){
    const src=sourceByMedia.get(path) || local;
    if(!groups.has(src.id))groups.set(src.id,{id:src.id,name:src.name,folder:src.folder,paths:[]});
    groups.get(src.id).paths.push(path);
  }
  if(groups.has(local.id))await recentDirectory(root,"media-source:"+local.id).catch(()=>{});
  return [...groups.values()];
}
async function projectEntries(linkOnly=false) {
  const project = {...book,portableVersion:1,workingCopyId:crypto.randomUUID()};
  const contents=projectContents(project);
  const media=collectProjectMedia(project,contents);
  delete project.mediaSources;
  if(linkOnly)project.mediaSources=await linkSources(media);
  const entries = [
    [bookFile,new Blob([JSON.stringify(project,null,2)])],
    [projectEntryName(project),new Blob([JSON.stringify(projectEntry(project),null,2)])],
    [previewName,new Blob([projectPreview(project,contents)])],
    ["assets/",emptyEntry],
    ["videos/",emptyEntry]
  ];
  if(!linkOnly)for (const [path,name] of media) {
    try {
      entries.push([path,await readMedia(path)]);
    } catch (error) {
      throw Error("无法打包「"+name+"」("+path+")："+error.message);
    }
  }
  await inboxStartup;
  let inbox;
  try { inbox = await root.getDirectoryHandle(INBOX_DIR); }
  catch (error) { if (error.name !== "NotFoundError") throw error; }
  if (!linkOnly && inbox) await addInboxEntries(inbox,INBOX_DIR,entries);
  entries.push([GUIDE_FILE,new Blob([aiGuideText(editorDir+"/lishun.mjs",inboxTaken)])]);
  entries.push(...await bundledEditor());
  return entries;
}

function projectPackOptions(){
  const {scripts,boards,summary}=projectContents(book);
  const scope=make("div","packScope");
  scope.append(make("strong","","全部版本"),make("span","",summary));
  const list=make("div","packVersions");
  for (const [title,items] of [["文案",scripts],["分镜表",boards]]) {
    if (items.length) list.append(make("small","",title),make("span","",items.map(v=>v.name).join("、")));
  }
  scope.append(list);
  const choices=[
    ["完整便携包","包含所有文案、分镜表、引用素材、AI 交付箱和离线工作台。",false],
    ["素材链接包","包含所有文案、分镜表和离线工作台。图片和视频从原目录读取。",true]
  ].map(([title,detail,linkOnly])=>{
    const b=button("",()=>exportProjectZip(linkOnly),"option");
    b.append(make("strong","",title+" · ZIP"),make("small","",detail));return b;
  });
  return [scope,...choices];
}
function packProject(){modal("打包「"+book.name+"」",...projectPackOptions());}
function exportProjectZip(linkOnly) {
  if (linkOnly && root instanceof DraftFolder) throw Error("素材链接包要从项目文件夹读图片。先按 Ctrl+S 保存项目，或改选「完整便携包」。");
  const filename=exportName(linkOnly ? "素材链接包" : "完整便携包","zip",{wholeProject:true});
  return exportZipArchive("打包「"+book.name+"」",filename,"lishun-pack",async target => {
    const inside = target && await root.resolve(target);
    if (inside?.[0] === INBOX_DIR) throw Error("AI 交付箱也会被打包，请在交付箱以外的位置保存 ZIP。");
    const entries = await projectEntries(linkOnly);
    if (inside && entries.some(([name]) => name === inside.join("/")))
      throw Error("这个文件属于项目内容，请换一个 ZIP 文件名。");
    return entries;
  },"项目包已生成。解压后双击「打开分镜.html」查看全部版本。");
}

function exportZipArchive(title,suggestedName,pickerId,collectEntries,success) {
  return projectAction(async () => {
    let target;
    if (pickerId && window.showSaveFilePicker) {
      target = await window.showSaveFilePicker({id:pickerId,suggestedName,
        types:[{description:title,accept:{"application/zip":[".zip"]}}]});
      if (!target.name.toLowerCase().endsWith(".zip")) throw Error("请使用 .zip 扩展名保存项目包。");
    }
    const status = make("p","hint","正在读取素材…");
    status.setAttribute("role","status");
    modal(title,status);
    let writer;
    try {
      await save();
      const entries = await collectEntries(target);
      const total = entries.reduce((sum,[,file])=>sum+file.size,0);
      let done = 0, previous = -1;
      const progress = bytes => {
        done += bytes;
        const percent = Math.floor(done/total*100);
        if (percent !== previous) status.textContent = "正在打包 " + percent + "%";
        previous = percent;
      };
      if (target) writer = await target.createWritable();
      const archive = await zip(entries,writer,progress);
      if (writer) await writer.close();
      else download(archive,suggestedName);
    } catch (error) {
      if (writer) await writer.abort().catch(()=>{});
      throw error;
    } finally { $("dialog").close(); }
    message(success);
  });
}
