"use strict";

// Store original media bytes. With a file writer, only the central directory
// and one input chunk are kept in memory, even for a multi-gigabyte video.
const zip32Limit = 0xffffffff;
const crcTable = Uint32Array.from({length:256}, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n >>> 0;
});

function zipFields(...fields) {
  const bytes = new Uint8Array(fields.reduce((sum,[width]) => sum + width, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [width,value] of fields) {
    if (width === 2) view.setUint16(at,value,true);
    else if (width === 4) view.setUint32(at,value,true);
    else view.setBigUint64(at,BigInt(value),true);
    at += width;
  }
  return bytes;
}

function zipExtra(values) {
  return values.length ? zipFields([2,1],[2,8*values.length],...values.map(n=>[8,n])) : new Uint8Array();
}

async function zip(entries, writer, progress) {
  const chunks = [], directory = [];
  const put = writer ? part => writer.write(part) : part => { chunks.push(part); };
  let offset = 0, dirSize = 0;
  for (const [path,blob] of entries) {
    const name = new TextEncoder().encode(path);
    if (name.length > 65535) throw Error("文件名太长，无法写入 ZIP：" + path);
    const big = blob.size >= zip32Limit, distant = offset >= zip32Limit;
    const size = big ? zip32Limit : blob.size;
    const localExtra = zipExtra(big ? [blob.size,blob.size] : []);
    const extra = zipExtra([...(big ? [blob.size,blob.size] : []), ...(distant ? [offset] : [])]);
    const version = big || distant ? 45 : 20;
    const flags = 0x800 | (blob.size ? 8 : 0);
    const stamp = new Date(blob.lastModified || Date.now());
    const time = (stamp.getHours()<<11) | (stamp.getMinutes()<<5) | (stamp.getSeconds()>>1);
    const date = ((Math.min(2107,Math.max(1980,stamp.getFullYear()))-1980)<<9) | ((stamp.getMonth()+1)<<5) | stamp.getDate();
    const common = [[2,version],[2,flags],[2,0],[2,time],[2,date]];
    const header = zipFields([4,0x04034b50],...common,[4,0],[4,size],[4,size],[2,name.length],[2,localExtra.length]);
    await put(new Blob([header,name,localExtra]));
    let crc = 0xffffffff;
    if (blob.size) {
      for await (const bytes of blob.stream()) {
        for (let i=0; i<bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
        if (writer) await put(bytes);
        progress?.(bytes.length,path);
      }
      if (!writer) await put(blob);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const trailer = blob.size ? zipFields([4,0x08074b50],[4,crc],[big?8:4,blob.size],[big?8:4,blob.size]) : new Uint8Array();
    if (trailer.length) await put(trailer);
    const central = zipFields([4,0x02014b50],[2,version],...common,[4,crc],[4,size],[4,size],
      [2,name.length],[2,extra.length],[2,0],[2,0],[2,0],[4,path.endsWith("/") ? 16 : 0],[4,distant ? zip32Limit : offset]);
    directory.push(central,name,extra);
    dirSize += central.length + name.length + extra.length;
    offset += header.length + name.length + localExtra.length + blob.size + trailer.length;
  }
  const count = entries.length;
  if (count >= 65535 || dirSize >= zip32Limit || offset >= zip32Limit) {
    directory.push(zipFields([4,0x06064b50],[8,44],[2,45],[2,45],[4,0],[4,0],[8,count],[8,count],[8,dirSize],[8,offset]),
      zipFields([4,0x07064b50],[4,0],[8,offset+dirSize],[4,1]));
  }
  directory.push(zipFields([4,0x06054b50],[2,0],[2,0],[2,Math.min(count,65535)],[2,Math.min(count,65535)],
    [4,Math.min(dirSize,zip32Limit)],[4,Math.min(offset,zip32Limit)],[2,0]));
  await put(new Blob(directory));
  if (!writer) return new Blob(chunks,{type:"application/zip"});
}
