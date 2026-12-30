"use strict";

// Read only referenced ZIP entries. Bound the decoded stream even if its declared size is wrong.
async function cloudArchive(file) {
  const invalid = () => Error("ZIP 结构不完整，请重新打包下载。");
  const tail = new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer());
  let end = tail.byteLength-22;
  while (end >= 0 && (tail.getUint32(end,true)!==0x06054b50 ||
    end+22+tail.getUint16(end+20,true)!==tail.byteLength)) end--;
  if (end<0) throw invalid();
  const count=tail.getUint16(end+10,true), start=tail.getUint32(end+16,true), size=tail.getUint32(end+12,true);
  if (tail.getUint32(end+4,true) || count!==tail.getUint16(end+8,true) || count>4096 || size>4*1024*1024 ||
      start+size!==file.size-tail.byteLength+end) throw invalid();
  const dir=new DataView(await file.slice(start,start+size).arrayBuffer());
  const entries=new Map(), decoder=new TextDecoder("utf-8",{fatal:true});
  let at=0,total=0;
  for (let i=0;i<count;i++) {
    if (at+46>size || dir.getUint32(at,true)!==0x02014b50) throw invalid();
    const flags=dir.getUint16(at+8,true), method=dir.getUint16(at+10,true);
    const crc=dir.getUint32(at+16,true), packed=dir.getUint32(at+20,true), length=dir.getUint32(at+24,true);
    const namesize=dir.getUint16(at+28,true), offset=dir.getUint32(at+42,true);
    const next=at+46+namesize+dir.getUint16(at+30,true)+dir.getUint16(at+32,true);
    if (next>size || flags&1 || ![0,8].includes(method)) throw Error("请使用无密码的普通 ZIP（存储或 Deflate）。");
    const name=decoder.decode(new Uint8Array(dir.buffer,at+46,namesize));
    assertImagePath(name.replace(/\/$/,""));
    if (entries.has(name)) throw Error("包内路径重复："+name);
    total+=length;
    if (length>64*1024*1024 || total>512*1024*1024) throw Error("单文件限 64 MiB，整包解压后限 512 MiB，请分批交付。");
    entries.set(name,{offset,packed,length,method,crc});
    at=next;
  }
  if (at!==size) throw invalid();
  async function read(name) {
    const e=entries.get(name);
    if (!e) throw Error("包里缺少文件："+name);
    const header=new DataView(await file.slice(e.offset,e.offset+30).arrayBuffer());
    if (header.byteLength!==30 || header.getUint32(0,true)!==0x04034b50) throw invalid();
    const from=e.offset+30+header.getUint16(26,true)+header.getUint16(28,true);
    if (from+e.packed>start) throw invalid();
    let stream=file.slice(from,from+e.packed).stream();
    if (e.method===8) stream=stream.pipeThrough(new DecompressionStream("deflate-raw"));
    const parts=[]; let length=0,crc=0xffffffff;
    for await (const bytes of stream) {
      length+=bytes.length;
      if (length>e.length) throw invalid();
      for (const b of bytes) crc=crcTable[(crc^b)&255]^(crc>>>8);
      parts.push(bytes);
    }
    if (length!==e.length || ((crc^0xffffffff)>>>0)!==e.crc) throw Error("文件损坏："+name);
    return new Blob(parts);
  }
  return {entries,read};
}

async function planCloudZip(file) {
  const archive=await cloudArchive(file);
  const entry="storyboard.json";
  if (!archive.entries.has(entry)) throw Error("ZIP 顶层需要 storyboard.json，请按云端交付规范打包。");
  if (archive.entries.get(entry).length>2*1024*1024) throw Error("清单超过 2 MiB，请拆成多批。");
  const data=JSON.parse(await (await archive.read(entry)).text());
  if (data?.format!=="lishun-cloud/1" || !validId(data.batchId) || !Array.isArray(data.shots) || !data.shots.length)
    throw Error("请检查清单的 format、batchId 和 shots。");
  if (book.aiBatches?.some(b=>b.id===data.batchId)) throw Error("这个批次已经导入。");
  const base=structuredClone(book), paths=new Set(), addedCols=[];
  const batch={format:AI_FORMAT,projectId:book.id,batchId:data.batchId,newShots:[],updates:[]};
  // Only the untouched starter row may be used by the first incoming shot.
  const starter=base.rows.length===1 && base.rows[0].name==="镜01" &&
    boardCells(base.rows[0]).every(c=>!c.locked && !c.text && !c.images.length);
  for (const [i,shot] of data.shots.entries()) {
    if (!shot || typeof shot.name!=="string" || !shot.name.trim() || !Array.isArray(shot.cells) || !shot.cells.length)
      throw Error("第 "+(i+1)+" 镜缺少 name 或 cells。");
    const id=i===0 && starter ? base.rows[0].id : crypto.randomUUID();
    if (i===0 && starter) base.rows[0].name=shot.name;
    else batch.newShots.push({id,name:shot.name});
    for (const cell of shot.cells) {
      const name=cell?.column;
      if (typeof name!=="string" || !name.trim() || name!==name.trim() || name===base.shotColumn.name)
        throw Error(shot.name+" 的 column 需要填写普通栏目的完整名称。");
      if (cell.images!==undefined && !Array.isArray(cell.images)) throw Error(shot.name+" 的 images 应为数组。");
      for (const path of cell.images || []) {
        assertImagePath(path);
        if (!/^images\/.+\.(png|jpe?g|webp)$/i.test(path)) throw Error("不支持的图片路径："+path);
        if (!archive.entries.has(path)) throw Error(shot.name+" 缺少图片："+path);
        paths.add(path);
      }
      const matches=base.cols.filter(c=>c.name===name);
      if (matches.length>1) throw Error("项目中有同名栏目，请先区分："+name);
      let column=matches[0];
      if (!column) {
        column={id:crypto.randomUUID(),name,width:280,visual:!!cell.images?.length};
        base.cols.push(column);addedCols.push(name);
        for (const row of base.rows) row.cells.push(newCell());
      }
      batch.updates.push({shot:id,column:column.id,text:cell.text,images:cell.images});
    }
  }
  for (const name of archive.entries.keys()) {
    if (/^images\/.*\.(png|jpe?g|webp)$/i.test(name) && !paths.has(name)) throw Error("清单未分配图片："+name);
  }
  const plan=await planBatch(JSON.stringify(batch),async path=>{
    const blob=await archive.read(path);
    const ext=path.split(".").at(-1).toLowerCase(), type="image/"+(ext==="jpg"?"jpeg":ext);
    const img=await createImageBitmap(blob).catch(()=>{throw Error("图片无法解码："+path);});
    img.close();
    return new File([blob],path.split("/").at(-1),{type});
  },base);
  plan.summary="导入 "+data.shots.length+" 个镜头。"+(addedCols.length?"新增栏目："+addedCols.join("、")+"。":"")+plan.summary;
  return plan;
}

