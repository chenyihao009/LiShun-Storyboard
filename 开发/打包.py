"""生成发布用的 LiShun-Storyboard-Windows.zip 和这一版的更新说明，放在「发布」文件夹。
python 开发/打包.py [v1.6]    给了标签时，核对它和软件里的版本号、更新日志是否一致。"""
import pathlib, re, shutil, subprocess, sys, zipfile
root = pathlib.Path(__file__).resolve().parent.parent; build = root/'发布'
subprocess.run([sys.executable, str(root/'开发/发布.py')], check=True)
shutil.rmtree(build/'解压验证')
version = re.search(r'version:"V([\d.]+)"', (root/'工作台/app.js').read_text('utf8')).group(1)
if len(sys.argv) > 1 and sys.argv[1] != 'v'+version: sys.exit('标签 %s 和软件里的版本号 V%s 不一致' % (sys.argv[1], version))
note = re.search(r'^## V%s · [\d-]+\n(.*?)(?=^## |\Z)' % re.escape(version), (root/'CHANGELOG.md').read_text('utf8'), re.S | re.M)
if not note: sys.exit('CHANGELOG.md 里没有 V%s 这一节' % version)
(build/'更新说明.md').write_text(note.group(1).strip()+'\n\n---\n\n**下载 `LiShun-Storyboard-Windows.zip`**，不要下载 Source code。解压后双击「理顺分镜」文件夹里的「理顺分镜.exe」。已经装过旧版的，也是双击新版的 exe，按窗口提示更新，项目不受影响。\n', 'utf8')
out = build/'LiShun-Storyboard-Windows.zip'; shutil.move(build/'理顺分镜_Windows完整版.zip', out)
with zipfile.ZipFile(out, 'a', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for p in sorted((root/'视频测试').rglob('*')):
        if p.is_file(): z.write(p, p.relative_to(root).as_posix())
with zipfile.ZipFile(out) as z: assert z.testzip() is None; print('V'+version, out.name, out.stat().st_size >> 20, 'MB', len(z.namelist()), '个文件')
