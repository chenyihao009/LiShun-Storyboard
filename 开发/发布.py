from pathlib import Path
from base64 import b64encode,b64decode
import hashlib,json,zipfile,shutil,sys,re
root=Path(__file__).resolve().parent
app=root.parent/'工作台'
build=root.parent/'发布'
build.mkdir(exist_ok=True)
contentStub = (root/'占位文件.txt').read_bytes()
runtime=app/'portable-runtime.js'
prefix='globalThis.lishunEditorFiles='
old=json.loads(runtime.read_text(encoding='utf-8-sig').strip()[len(prefix):].rstrip(';'))
assert len(old) in (41,44,45,46)
names=list(dict.fromkeys([*(k for k in old if k!='多图复制.exe'),'selection-actions.js','export-panel.js','sample-project.js','cell-video.js','project-sync.js','video-clipboard.js']))
assert len(names)==46
assert b'no credentials' in contentStub.lower()
assert contentStub==b64decode(old['clipboard-session.js'])
def get(name):return contentStub if name=='clipboard-session.js' else (app/name).read_bytes()
content={name:b64encode(get(name)).decode() for name in names}
runtime.write_bytes((prefix+json.dumps(content,separators=(',',':'),ensure_ascii=False)+';\n').encode())
scripts=re.findall(r'<script src="([^"?]+)',(app/'index.html').read_text('utf8'))
assert all(k in content for k in scripts)
names+=['先读我.txt','改动说明.md','ClipboardFiles.cs','RevealImage.cs','Updater.cs','portable-runtime.js']
# 更新功能按这份清单核对和替换文件，见 Updater.cs。连接信息是每台电脑自己写的，不列进去
(app/'软件文件.txt').write_bytes(''.join(hashlib.sha256((app/k).read_bytes()).hexdigest()+'  '+k+'\n' for k in sorted(names) if k!='clipboard-session.js').encode())
names+=['软件文件.txt']
assert set(names)<={p.name for p in app.iterdir() if p.is_file()}
send=build/'理顺分镜_Windows完整版.zip'
with zipfile.ZipFile(send,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for k in sorted(names):
  z.writestr('理顺分镜/'+k,get(k))
with zipfile.ZipFile(send) as z:
 assert z.testzip() is None and len(z.namelist())==53
 z.extractall(build/'解压验证')
 for k in names:assert get(k)==(build/'解压验证'/'理顺分镜'/k).read_bytes()
 print('release verified',send.stat().st_size,'53 files;',len(scripts),'scripts;',len(content),'embedded')
print(hashlib.sha256(send.read_bytes()).hexdigest())
