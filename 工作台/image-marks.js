"use strict";

const tagColors = {
  red:    {name:"红色", bg:"#ffe2df", ink:"#922e30"},
  orange: {name:"橙色", bg:"#ffe6c5", ink:"#844614"},
  green:  {name:"绿色", bg:"#d7efde", ink:"#285d41"},
  blue:   {name:"蓝色", bg:"#dce9ff", ink:"#33588d"},
  purple: {name:"紫色", bg:"#ecdff7", ink:"#6a4382"}
};
const tagCharacters = new Intl.Segmenter("zh", {granularity:"grapheme"});

function imageRating(image) {
  return Number.isInteger(image?.rating) ? Math.max(0, Math.min(5, image.rating)) : (image?.shortlisted ? 1 : 0);
}

function imageTags(image) {
  return Array.isArray(image?.tags) ? image.tags.filter(t => t && typeof t.text === "string" && t.text && Object.hasOwn(tagColors,t.color)) : [];
}

function imageMarks(image) {
  const marks = make("span","imageMarks");
  const rating = imageRating(image);
  if (rating) {
    const badge = make("span","ratingBadge","★".repeat(rating));
    badge.setAttribute("aria-label",rating+" 星");
    marks.append(badge);
  }
  for (const tag of imageTags(image)) {
    const chip = make("span","tagBadge",tag.text);
    chip.style.backgroundColor = tagColors[tag.color].bg;
    chip.style.color = tagColors[tag.color].ink;
    marks.append(chip);
  }
  return marks;
}

// 评分和标签的表单，单张与多张共用。rating 为 null 表示各张不同，保存时不改评分。
function marksForm(rating,tags) {
  const stars = make("div","ratingChoices");
  stars.setAttribute("role","group");
  stars.setAttribute("aria-label","图片评分");
  function showRating() {
    [...stars.children].forEach((b,n) => {
      b.textContent = n ? (rating !== null && n <= rating ? "★" : "☆") : "0 星";
      b.setAttribute("aria-pressed",String(n === rating));
    });
  }
  for (let n=0; n<=5; n++) {
    const b = make("button");
    b.title = n+" 星"; b.setAttribute("aria-label",b.title);
    b.onclick = () => { rating=n; showRating(); };
    stars.append(b);
  }
  showRating();
  const rows = make("div","tagRows");
  function addTag(tag) {
    const row = make("div","tagEdit"), input = make("input"), color = make("select");
    input.value = tag?.text || ""; input.placeholder = "标签文字（最多 10 个字）";
    input.setAttribute("aria-label","标签文字");
    color.setAttribute("aria-label","标签颜色");
    for (const [key,style] of Object.entries(tagColors)) color.add(new Option(style.name,key));
    color.value = tag?.color || "blue";
    color.onchange = () => {color.style.backgroundColor=tagColors[color.value].bg; color.style.color=tagColors[color.value].ink;};
    color.onchange();
    const remove = make("button","","移除"); remove.onclick = () => row.remove();
    row.append(color,input,remove); rows.append(row);
    return input;
  }
  tags.forEach(addTag);
  const add = make("button","","＋ 标签"); add.onclick = () => addTag().focus();
  function read() {
    const tags = [];
    for (const row of rows.children) {
      const input=row.querySelector("input"), text=input.value.trim();
      if (!text) continue;
      if ([...tagCharacters.segment(text)].length > 10) {
        input.focus(); throw Error("每个标签最多 10 个字。");
      }
      tags.push({text,color:row.querySelector("select").value});
    }
    return {rating,tags};
  }
  return {stars,rows,add,read};
}
function setImageMarks(image,rating,tags) {
  if (rating === imageRating(image) && JSON.stringify(tags) === JSON.stringify(imageTags(image))) return false;
  image.rating=rating; image.tags=tags; delete image.shortlisted;
  return true;
}

function editImageMarks(cell,image,returnToCompare=false,refresh=draw) {
  if (!image || cell.locked) return;
  const form = marksForm(imageRating(image),imageTags(image));
  const finish = () => returnToCompare ? compare(cell) : $("dialog").close();
  const save = button("保存", () => {
    if (cell.locked || !cell.images.includes(image)) return finish();
    const {rating,tags} = form.read();
    if (setImageMarks(image,rating,tags)) { changed(); refresh(); }
    finish();
  },"primary");
  const actions=make("div","actions"); actions.append(form.add,save);
  modal("评分与标签",make("p","hint",image.name),form.stars,form.rows,actions);
}

// 一次改多张：评分没点过就不动；只列出每张都有的标签，各张自己的标签保留。
function editManyMarks(images,note,refresh) {
  if (!images.length) return;
  const same = (a,b) => a.text===b.text && a.color===b.color;
  const has = (image,tag) => imageTags(image).some(t => same(t,tag));
  const first = imageRating(images[0]);
  const shared = imageTags(images[0]).filter(tag => images.every(image => has(image,tag)));
  const form = marksForm(images.every(image => imageRating(image)===first) ? first : null,shared);
  const save = button("保存", () => {
    const {rating,tags} = form.read();
    let edited = false;
    for (const image of images) {
      // 原来的先后顺序不动，去掉删掉的，新加的排在后面。
      const kept = imageTags(image).filter(tag => !shared.some(t => same(t,tag)) || tags.some(t => same(t,tag)));
      const next = [...kept,...tags.filter(tag => !kept.some(t => same(t,tag)))];
      if (setImageMarks(image,rating ?? imageRating(image),next)) edited = true;
    }
    $("dialog").close();
    if (edited) refresh();
  },"primary");
  const actions=make("div","actions"); actions.append(form.add,save);
  modal("评分与标签",make("p","hint",note),form.stars,form.rows,actions);
}

// Use the same wrapping and positions to reserve space and paint the PNG.
function layoutImageMarks(ctx, image, width) {
  if (!image) return {chips:[],height:0};
  ctx.save();
  ctx.font="bold 13px Microsoft YaHei, sans-serif";
  const chips=[];
  let x=0, y=0, rowHeight=0;
  function add(chip,w,h) {
    if (x && x+w>width) { y+=rowHeight+4; x=0; rowHeight=0; }
    chips.push({...chip,x,y,w,h}); x+=w+4; rowHeight=Math.max(rowHeight,h);
  }
  const rating=imageRating(image);
  if (rating) add({rating},Math.min(width,10+12*rating),20);
  for (const tag of imageTags(image)) {
    const text=lines(ctx,tag.text,Math.max(1,width-10));
    const w=Math.min(width,10+Math.ceil(Math.max(...text.map(s=>ctx.measureText(s).width))));
    add({color:tagColors[tag.color],text},w,4+16*text.length);
  }
  ctx.restore();
  return {chips,height:chips.length ? y+rowHeight+6 : 0};
}

function paintImageMarks(ctx, marks, left, top) {
  ctx.save();
  ctx.font="bold 13px Microsoft YaHei, sans-serif";
  for (const chip of marks.chips) {
    const x=left+chip.x, y=top+chip.y;
    ctx.fillStyle=chip.rating ? "#292923" : chip.color.bg;
    ctx.beginPath(); ctx.roundRect(x,y,chip.w,chip.h,4); ctx.fill();
    if (chip.rating) {
      ctx.fillStyle="#ffd25b";
      const step=(chip.w-10)/chip.rating;
      for (let n=0;n<chip.rating;n++) {
        const cx=x+5+(n+.5)*step, cy=y+chip.h/2;
        ctx.beginPath();
        for(let i=0;i<10;i++) {
          const angle=-Math.PI/2+i*Math.PI/5, radius=Math.min(6,step/2)*(i%2 ? .44 : 1);
          const px=cx+Math.cos(angle)*radius, py=cy+Math.sin(angle)*radius;
          if(i) ctx.lineTo(px,py); else ctx.moveTo(px,py);
        }
        ctx.closePath(); ctx.fill();
      }
    } else {
      ctx.fillStyle=chip.color.ink;
      chip.text.forEach((s,i)=>ctx.fillText(s,x+5,y+15+i*16));
    }
  }
  ctx.restore();
}

