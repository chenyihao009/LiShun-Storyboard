"""在 Linux 上编译「理顺分镜.exe」。需要 mono-mcs 和 libmono-system-{windows-forms,web,web-extensions}4.0-cil、libmono-microsoft-csharp4.0-cil。图标、清单沿用上一版 exe 里的资源。
python 编译组件.py <输出.exe>；Windows 上用「重建组件.ps1」。"""
import sys,struct,subprocess,pathlib,tempfile
root=pathlib.Path(__file__).resolve().parent.parent/'工作台'; out=pathlib.Path(sys.argv[1]).resolve()
b=(root/'理顺分镜.exe').read_bytes(); u=struct.unpack_from; o=u('<I',b,60)[0]; n=u('<H',b,o+6)[0]; opt=u('<H',b,o+20)[0]
secs=[u('<8sIIII',b,o+24+opt+40*i) for i in range(n)]
at=lambda r: next(r-v+raw for _,vs,v,rs,raw in secs if v<=r<v+max(vs,rs))
base=at(u('<I',b,o+24+96+16)[0]); res=[]
def walk(p,path):
    a,c=u('<HH',b,base+p+12)
    for i in range(a+c):
        k,v=u('<II',b,base+p+16+8*i)
        assert not k>>31
        if v>>31: walk(v&0x7fffffff,path+[k])
        else: r,size=u('<II',b,base+v); res.append((path+[k],b[at(r):at(r)+size]))
walk(0,[]); assert {r[0][0] for r in res}=={3,14,16,24},'资源不全'
head=lambda size,t,name,lang: struct.pack('<IIHHHHIHHII',size,32,0xffff,t,0xffff,name,0,0x30 if t else 0,lang,0,0)
blob=head(0,0,0,0)+b''.join(head(len(d),t,name,lang)+d+b'\0'*(-len(d)%4) for (t,name,lang),d in res)
with tempfile.TemporaryDirectory() as tmp:
    f=pathlib.Path(tmp)/'app.res'; f.write_bytes(blob)
    subprocess.run(['mcs','-nologo','-target:winexe','-platform:anycpu','-optimize+','-codepage:65001','-win32res:'+str(f),
        *['-r:'+r+'.dll' for r in ('System.Windows.Forms','System.Drawing','System.Web.Extensions','System.Web','Microsoft.CSharp')],
        '-main:RevealImage','-out:'+str(out),str(root/'RevealImage.cs'),str(root/'ClipboardFiles.cs'),str(root/'Updater.cs')],check=True)
    # Mono 里有些写法 Windows 的 .NET Framework 没有，例如 "a/b".Split('/')。编译能过，到 Windows 才报错，所以逐个核对。
    ex=pathlib.Path(tmp)/'sig.exe'; here=pathlib.Path(__file__).resolve().parent
    subprocess.run(['mcs','-nologo','-out:'+str(ex),str(here/'列接口.cs')],check=True)
    used=set(subprocess.run(['mono',str(ex),str(out)],check=True,capture_output=True,text=True).stdout.split('\n'))-{''}
    extra=used-set((here/'Windows接口清单.txt').read_text('utf8').split('\n'))
    if extra: out.unlink(); sys.exit('用到了清单外的系统接口，先确认 .NET Framework 4 有没有：\n'+'\n'.join(sorted(extra)))
    print('系统接口',len(used),'个，都在清单里')
print(out.name,out.stat().st_size)
