using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

// Build with the Windows .NET Framework C# compiler (no NuGet dependencies).
internal static class RevealImage {
    private const string Scheme = "lishun-frame-reveal";
    private const string VideoScheme = "lishun-video-locate";
    private const string HandlerLabel = "URL:理顺分镜图片定位";
    private const string ProjectsKey = @"Software\LishunStoryboard\RevealProjects";
    private const string VideoSourcesKey = @"Software\LishunStoryboard\VideoSources";

    [STAThread]
    private static int Main(string[] args) {
        try { if (Updater.Forward(AppDomain.CurrentDomain.BaseDirectory,args)) return 0; }
        catch (Exception e) { MessageBox.Show(e.Message,"理顺分镜",MessageBoxButtons.OK,MessageBoxIcon.Information); return 1; }
        // 复制图片和视频到其他软件，由同一个程序在后台常驻处理。
        if (args.Length == 1 && (args[0] == "--enable" || args[0] == "--start")) return ClipboardFiles.Run(args[0] == "--enable");
        try {
            if (args.Length == 1 && args[0] == "--register-video") {
                RegisterVideoProtocol();
                return 0;
            }
            if (args.Length == 1 && args[0] == "--register") {
                Register();
                return 0;
            }
            bool updated = args.Length == 2 && args[0] == "--updated";
            if (args.Length == 0 || updated) {
                string index = Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"index.html");
                if (!File.Exists(index)) throw new FileNotFoundException("请完整解压理顺分镜后再启动，当前目录缺少 index.html。");
                bool register = true;
                string hash = updated ? "#updated="+Uri.EscapeDataString(args[1]) : "";
                if (!updated && Updater.Handle(AppDomain.CurrentDomain.BaseDirectory,out register,out hash)) return 0;
                try { if (register) Register(); }
                catch (Exception e) { MessageBox.Show("素材定位未能启用。"+e.Message,"理顺分镜",MessageBoxButtons.OK,MessageBoxIcon.Information); }
                OpenEditor(hash == "" ? index : new Uri(index).AbsoluteUri+hash);
                return 0;
            }
            if (args.Length == 2 && args[0] == "--open-project") { OpenProjectEntry(args[1]); return 0; }
            if (args.Length != 1) throw new ArgumentException("无效的定位请求。");
            // Explorer's "Open with" may supply only the document path.
            if (Path.IsPathRooted(args[0]) && args[0].EndsWith(".lishun",StringComparison.OrdinalIgnoreCase)) { OpenProjectEntry(args[0]);return 0; }
            bool videoRequest = args[0].StartsWith(VideoScheme+"://video/",StringComparison.OrdinalIgnoreCase);
            if (videoRequest) args[0] = Scheme + args[0].Substring(VideoScheme.Length);
            var revealFolder=Regex.Match(args[0],"^"+Scheme+@"://entry-folder/([a-f0-9]{64})/([a-f0-9-]{36})/?\z");
            if(revealFolder.Success){RevealEntryFolder(revealFolder.Groups[1].Value,revealFolder.Groups[2].Value);return 0;}
            var location = Regex.Match(args[0], "^" + Scheme + @"://(location|resolve)/([a-f0-9]{64})/([a-f0-9-]{36})(?:/([^/]+))?/?\z");
            if (location.Success) {
                LocateProject(location.Groups[2].Value,location.Groups[3].Value,Uri.UnescapeDataString(location.Groups[4].Value),location.Groups[1].Value=="location");
                return 0;
            }
            var match = Regex.Match(args[0], "^" + Scheme + @"://(show|video|choose-video|rename-video)/([a-f0-9]{64})/([a-f0-9-]{36})/?(?:\?folder=([^&#]+))?\z");
            if (!match.Success) throw new ArgumentException("无效的定位请求。");
            string action = match.Groups[1].Value, key = match.Groups[2].Value, token = match.Groups[3].Value;
            bool video = action != "show";
            bool rename = action == "rename-video";
            using (var cache = Registry.CurrentUser.CreateSubKey(ProjectsKey)) {
                string folder = cache.GetValue(key) as string;
                string originalName;
                string asset = Resolve(folder,key,token,video,out originalName,rename,videoRequest);
                if (asset == null && video && match.Groups[4].Success) {
                    string hint = Uri.UnescapeDataString(match.Groups[4].Value);
                    if (Regex.IsMatch(hint,@"^[a-zA-Z]:[\\/]")) {
                        folder = hint;
                        asset = Resolve(folder,key,token,true,out originalName,rename,videoRequest);
                    }
                }
                if (rename) {
                    if (asset != null) ReplyToOldRenameRequest(folder,token);
                    return 0;
                }
                if (asset == null) {
                    using (var picker = new OpenFileDialog()) {
                        picker.Title = "请选择素材所属项目的「分镜项目.json」";
                        picker.Filter = "理顺分镜项目|分镜项目.json";
                        picker.RestoreDirectory = true;
                        if (picker.ShowDialog() != DialogResult.OK) return 0;
                        folder = Path.GetDirectoryName(picker.FileName);
                    }
                    asset = Resolve(folder,key,token,video,out originalName,rename,videoRequest);
                    if (asset == null) throw new IOException("这个文件夹与当前定位请求不匹配，请重新定位素材。");
                }
                cache.SetValue(key,folder);
                if (videoRequest) {
                    RevealRequestedVideo(folder,key,token,asset,originalName);
                    return 0;
                }
                if (video) asset = LocateVideo(asset,originalName,key,action == "choose-video");
                if (asset != null) ShowInExplorer(asset);
            }
            return 0;
        } catch (Exception e) {
            if (args.Length == 1 && args[0] == "--register") return 1;
            MessageBox.Show(e.Message,"理顺分镜",MessageBoxButtons.OK,MessageBoxIcon.Information);
            return 1;
        }
    }

    private static void OpenProjectEntry(string path) {
        path = Path.GetFullPath(path);
        if (!String.Equals(Path.GetExtension(path),".lishun",StringComparison.OrdinalIgnoreCase) || new FileInfo(path).Length > 65536)
            throw new IOException("请选择有效的 .lishun 项目文件。");
        var json = new JavaScriptSerializer();
        var entry = json.Deserialize<Dictionary<string,string>>(File.ReadAllText(path));
        string folder = Path.GetDirectoryName(path), manifest = Path.Combine(folder,"分镜项目.json");
        if (entry["format"] != "lishun-entry/1" || entry["manifest"] != "分镜项目.json" || !File.Exists(manifest))
            throw new IOException("请将项目入口、分镜项目.json 和素材保存在同一个目录。");
        json.MaxJsonLength = Int32.MaxValue;
        var project = json.Deserialize<Dictionary<string,object>>(File.ReadAllText(manifest));
        string id = project["id"] as string;
        if (id != entry["projectId"] || (project["format"] as string) != "lishun-1") throw new IOException("项目入口与本目录的数据不匹配。");
        string token = Guid.NewGuid().ToString();
        string location=Path.Combine(folder,".lishun-location.json");
        string staging=location+"."+token+".tmp";
        try {
            File.WriteAllText(staging,json.Serialize(new {projectId=id,path=folder,token=token}),new UTF8Encoding(false));
            if(File.Exists(location))File.Replace(staging,location,null);else File.Move(staging,location);
        } finally { if(File.Exists(staging))File.Delete(staging); }
        string index = new Uri(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"index.html")).AbsoluteUri;
        string target=index+"#entry="+Uri.EscapeDataString(id)+"&token="+token+"&name="+Uri.EscapeDataString(entry["name"])+"&folder="+Uri.EscapeDataString(folder)+"&locator="+RememberEntryFolder(folder);
        ProjectSession session=null;
        try { session=new ProjectSession(folder,id); target+=session.Fragment; }
        catch (System.Net.HttpListenerException) { /* Browser folder picker remains available. */ }
        using(session) {
            OpenEditor(target);
            if(session!=null) session.Run();
        }
    }

    // 网页关掉以后又点开最近项目：不用再双击 .lishun，核对项目 ID 后重新建立连接。
    static readonly Dictionary<string,ProjectSession> reopened=new Dictionary<string,ProjectSession>(StringComparer.OrdinalIgnoreCase);
    internal static string Connect(string folder,string id) {
        if(String.IsNullOrEmpty(folder) || String.IsNullOrEmpty(id) || !Path.IsPathRooted(folder))throw new ArgumentException();
        folder=Path.GetFullPath(folder);
        string manifest=Path.Combine(folder,"分镜项目.json");
        if(!File.Exists(manifest))throw new FileNotFoundException();
        var project=new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue}.Deserialize<Dictionary<string,object>>(File.ReadAllText(manifest));
        if((project["format"] as string)!="lishun-1")throw new IOException();
        if((project["id"] as string)!=id)throw new FileNotFoundException(); // 这个位置已经换成别的项目
        string key=id+"|"+folder;
        lock(reopened) {
            ProjectSession session;
            if(!reopened.TryGetValue(key,out session)) {
                var made=new ProjectSession(folder,id);
                reopened[key]=session=made;
                var worker=new System.Threading.Thread(delegate() {
                    try {using(made)made.Run();} catch {} finally {lock(reopened)reopened.Remove(key);}
                });
                worker.IsBackground=true;worker.Start();
            }
            session.Touch();
            return session.Fragment.Substring("&session=".Length);
        }
    }

    private const string EntryFoldersKey=@"Software\LishunStoryboard\EntryFolders";
    private static string RememberEntryFolder(string folder) {
        string key;
        using(var sha=SHA256.Create())
            key=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(folder.ToUpperInvariant()))).Replace("-","").ToLowerInvariant();
        using(var dirs=Registry.CurrentUser.CreateSubKey(EntryFoldersKey)) dirs.SetValue(key,folder);
        return key;
    }
    private static void RevealEntryFolder(string key,string token) {
        string folder=Registry.GetValue(@"HKEY_CURRENT_USER\"+EntryFoldersKey,key,null) as string;
        if(String.IsNullOrEmpty(folder) || !Directory.Exists(folder)) throw new IOException("请重新双击项目文件，再点击定位。");
        string file=Path.Combine(folder,".lishun-location.json");
        if(!File.Exists(file) || new FileInfo(file).Length>65536)throw new IOException("项目位置已改变，请重新双击项目文件。");
        var data=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(File.ReadAllText(file));
        string t,path;
        if(data==null || !data.TryGetValue("token",out t) || t!=token || !data.TryGetValue("path",out path) || !String.Equals(path,folder,StringComparison.OrdinalIgnoreCase))
            throw new IOException("项目位置已更新，请重新双击项目文件。");
        ShowInExplorer(folder);
    }
    private static void OpenEditor(string target) {
        try{Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location,"--enable"){UseShellExecute=false,CreateNoWindow=true});}catch{}
        const string relative = @"Google\Chrome\Application\chrome.exe";
        foreach (string variable in new[]{"ProgramW6432","ProgramFiles","ProgramFiles(x86)","LocalAppData"}) {
            string dir = Environment.GetEnvironmentVariable(variable);
            if (String.IsNullOrEmpty(dir)) continue;
            string path = Path.Combine(dir,relative);
            if (File.Exists(path)) {
                Process.Start(new ProcessStartInfo(path,"\""+target+"\""){UseShellExecute=false});
                return;
            }
        }
        throw new FileNotFoundException("打开理顺分镜需要 Google Chrome，请先安装 Chrome。");
    }

    private static bool WriteLocation(string folder,string key,string token) {
        if (String.IsNullOrEmpty(folder) || !File.Exists(Path.Combine(folder,"分镜项目.json"))) return false;
        var request = new FileInfo(Path.Combine(folder,".lishun-path-request.json"));
        if (!request.Exists || request.Length > 16384) return false;
        var json = new JavaScriptSerializer();
        var data = json.Deserialize<Dictionary<string,string>>(File.ReadAllText(request.FullName));
        string k,t,id;
        if (data == null || !data.TryGetValue("key",out k) || k!=key || !data.TryGetValue("token",out t) || t!=token ||
            !data.TryGetValue("projectId",out id)) return false;
        File.WriteAllText(Path.Combine(folder,".lishun-location.json"),json.Serialize(new {projectId=id,path=folder,token=token}),new UTF8Encoding(false));
        return true;
    }
    private static void LocateProject(string key,string token,string name,bool interactive) {
        using (var cache=Registry.CurrentUser.CreateSubKey(ProjectsKey)) {
            if (WriteLocation(cache.GetValue(key) as string,key,token)) return;
            // Try known project folders, their siblings, and children using the live ticket.
            if (!String.IsNullOrEmpty(name) && name!="." && name!=".." && name.IndexOfAny(Path.GetInvalidFileNameChars())<0) {
                var candidates=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (string entry in cache.GetValueNames()) {
                    string known=cache.GetValue(entry) as string;
                    if(String.IsNullOrEmpty(known))continue;
                    candidates.Add(Path.Combine(known,name));
                    string parent=Path.GetDirectoryName(known);
                    if(!String.IsNullOrEmpty(parent)) candidates.Add(Path.Combine(parent,name));
                }
                foreach(string candidate in candidates) {
                    if(!WriteLocation(candidate,key,token))continue;
                    cache.SetValue(key,candidate);
                    return;
                }
            }
            if (!interactive) return;
            using (var picker=new OpenFileDialog()) {
                picker.Title="请选择当前项目的分镜项目.json，确认文件夹路径";
                picker.Filter="理顺分镜项目|分镜项目.json";
                if (picker.ShowDialog()!=DialogResult.OK) return;
                string folder=Path.GetDirectoryName(picker.FileName);
                if (!WriteLocation(folder,key,token)) throw new IOException("所选目录与当前项目不符，请重新选择。");
                cache.SetValue(key,folder);
            }
        }
    }
    [DllImport("shell32.dll")]
    private static extern void SHChangeNotify(uint eventId,uint flags,IntPtr item1,IntPtr item2);
    private static void RegisterVideoProtocol() {
        using(var protocol=Registry.CurrentUser.CreateSubKey(@"Software\Classes\"+VideoScheme)){
            protocol.SetValue("","URL:理顺分镜视频定位");
            protocol.SetValue("URL Protocol","");
            using(var command=protocol.CreateSubKey(@"shell\open\command"))
                command.SetValue("","\""+Assembly.GetExecutingAssembly().Location+"\" \"%1\"");
        }
        SHChangeNotify(0x08000000,0,IntPtr.Zero,IntPtr.Zero);
    }
    private static void Register() {
        RegisterVideoProtocol();
        string exe = Assembly.GetExecutingAssembly().Location;
        using (var classes = Registry.CurrentUser.CreateSubKey(@"Software\Classes")) {
            const string progId = "LishunStoryboard.Project";
            using (var ext = classes.CreateSubKey(".lishun")) {
                string previous = ext.GetValue("") as string;
                if (String.IsNullOrEmpty(previous) || previous == progId) ext.SetValue("",progId);
                using(var choices=ext.CreateSubKey("OpenWithProgids"))choices.SetValue(progId,new byte[0],RegistryValueKind.None);
            }
            string command="\""+exe+"\" --open-project \"%1\"";
            using(var app=classes.CreateSubKey(@"Applications\"+Path.GetFileName(exe))){
                app.SetValue("FriendlyAppName","理顺分镜（Chrome）");
                using(var types=app.CreateSubKey("SupportedTypes"))types.SetValue(".lishun","");
                using(var open=app.CreateSubKey(@"shell\open\command"))open.SetValue("",command);
            }
            using (var project = classes.CreateSubKey(progId)) {
                project.SetValue("","理顺分镜项目");
                using(var app=project.CreateSubKey("Application"))app.SetValue("ApplicationName","理顺分镜（Chrome）");
                using(var shell=project.CreateSubKey("shell"))shell.SetValue("","open");
                using (var icon = project.CreateSubKey("DefaultIcon")) icon.SetValue("","\""+Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"理顺分镜项目.ico")+"\",0");
                using (var open = project.CreateSubKey(@"shell\open\command")) open.SetValue("","\""+exe+"\" --open-project \"%1\"");
            }
        }
        const string capPath=@"Software\LishunStoryboard\Capabilities";
        using(var cap=Registry.CurrentUser.CreateSubKey(capPath)){
            cap.SetValue("ApplicationName","理顺分镜（Chrome）");
            cap.SetValue("ApplicationDescription","用 Google Chrome 打开本地理顺分镜项目");
            using(var assoc=cap.CreateSubKey("FileAssociations"))assoc.SetValue(".lishun","LishunStoryboard.Project");
        }
        using(var apps=Registry.CurrentUser.CreateSubKey(@"Software\RegisteredApplications"))apps.SetValue("理顺分镜",capPath);
        SHChangeNotify(0x08000000,0,IntPtr.Zero,IntPtr.Zero);
        using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + Scheme)) {
            var previous = key.GetValue("") as string;
            if (previous != null && previous != HandlerLabel) throw new IOException("定位协议已由其他程序使用。");
            key.SetValue("",HandlerLabel);
            key.SetValue("URL Protocol","");
            using (var command = key.CreateSubKey(@"shell\open\command")) {
                command.SetValue("","\""+exe+"\" \"%1\"");
            }
        }
    }

    private static bool PlainName(string name) {
        return !String.IsNullOrWhiteSpace(name) && name != "." && name != ".." && name.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 && Path.GetFileName(name) == name;
    }

    private static string Resolve(string folder,string key,string token,bool video,out string originalName,bool rename=false,bool videoRequest=false) {
        originalName = null;
        if (String.IsNullOrEmpty(folder) || !File.Exists(Path.Combine(folder,"分镜项目.json"))) return null;
        var ticket = new FileInfo(Path.Combine(folder,rename ? ".lishun-rename-"+token+".json" : videoRequest ? ".lishun-video-"+token+".json" : ".lishun-reveal.json"));
        if (!ticket.Exists || ticket.Length > 16384) return null;
        Dictionary<string,string> request;
        try { request = new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(File.ReadAllText(ticket.FullName, Encoding.UTF8)); }
        catch (ArgumentException) { return null; }
        string k,t,name;
        if (request == null || !request.TryGetValue("key",out k) || k != key ||
            !request.TryGetValue("token",out t) || t != token ||
            !request.TryGetValue("name",out name) || !PlainName(name)) return null;
        if (video && (!request.TryGetValue("originalName",out originalName) || !PlainName(originalName))) return null;
        string path = Path.Combine(folder,video ? "videos" : "assets",name);
        return File.Exists(path) ? path : null;
    }

    [DllImport("shell32.dll")]
    private static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id,uint flags,IntPtr token,out IntPtr path);
    private static string DownloadsDirectory() {
        IntPtr path;
        if (SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"),0,IntPtr.Zero,out path) != 0) return null;
        try { return Marshal.PtrToStringUni(path); } finally { Marshal.FreeCoTaskMem(path); }
    }

    private static bool SameVideo(string copy,string candidate) {
        if (String.IsNullOrEmpty(candidate) || !File.Exists(candidate)) return false;
        try {
            if (new FileInfo(candidate).Length != new FileInfo(copy).Length) return false;
            using (var a = File.OpenRead(copy))
            using (var b = File.OpenRead(candidate))
            using (var sha = SHA256.Create()) {
                return Convert.ToBase64String(sha.ComputeHash(a)) == Convert.ToBase64String(sha.ComputeHash(b));
            }
        } catch (IOException) { return false; }
          catch (UnauthorizedAccessException) { return false; }
    }

    private static bool MediaName(string name) {
        return PlainName(name) && name.Length<=255 &&
            !Regex.IsMatch(name,@"^(CON|AUX|PRN|NUL|COM[0-9¹²³]|LPT[0-9¹²³]) *(\.|\z)",RegexOptions.IgnoreCase) &&
            Regex.IsMatch(name,@"\.(mp4|mov|webm|mkv|m4v|avi|mpg|mpeg|ogv|mts|m2ts|wmv|mp3|wav|m4a|aac|flac|ogg|oga|opus|aif|aiff|wma|weba|3gp|3g2|ts|mxf|flv|vob|m2v|m4b|mka|amr|ac3|caf|av1|hevc)\z",RegexOptions.IgnoreCase);
    }
    private static void RememberVideo(RegistryKey cache,string asset,string path) {
        cache.SetValue(asset,path,RegistryValueKind.String);
        cache.SetValue("@lastFolder",Path.GetDirectoryName(path),RegistryValueKind.String);
    }
    private static string VideoSource(RegistryKey cache,string asset,string original,string copy,Func<string,bool> matches,bool choose) {
        string previous=cache.GetValue(asset) as string;
        if(!choose) {
            if(matches(previous))return previous;
            var dirs=new[]{cache.GetValue("@lastFolder") as string, DownloadsDirectory(),
                copy==null?null:Path.GetDirectoryName(Path.GetDirectoryName(copy))};
            foreach(string dir in dirs) {
                if(String.IsNullOrEmpty(dir) || !MediaName(original))continue;
                string path=Path.Combine(dir,original);
                if(matches(path))return path;
            }
            return null;
        }
        using(var picker=new OpenFileDialog()) {
            picker.Title="选择导入时的音视频原文件，软件会核对内容";
            picker.Filter="音视频文件|*.mp4;*.mov;*.webm;*.mkv;*.m4v;*.avi;*.mpg;*.mpeg;*.ogv;*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg;*.opus|所有文件|*.*";
            if(MediaName(original))picker.FileName=original;
            picker.RestoreDirectory=true;
            if(File.Exists(previous))picker.InitialDirectory=Path.GetDirectoryName(previous);
            if(picker.ShowDialog()!=DialogResult.OK)return null;
            if(!matches(picker.FileName))throw new IOException("所选文件和导入的素材不一致，未操作文件。");
            return picker.FileName;
        }
    }
    private static string LocateVideo(string copy,string originalName,string key,bool choose) {
        using(var cache=Registry.CurrentUser.CreateSubKey(VideoSourcesKey+"\\"+key)) {
            string asset=Path.GetFileName(copy);
            string source=VideoSource(cache,asset,originalName,copy,p=>SameVideo(copy,p),choose);
            if(source!=null)RememberVideo(cache,asset,source);
            return source ?? (choose?null:copy);
        }
    }

    // 浏览器文件夹模式没有绝对路径。只接收逐块摘要的 SHA-256，音视频本身不离开本机。
    private static string VideoFingerprint(string path) {
        using(var file=File.OpenRead(path))return VideoFingerprint(file);
    }
    private static string VideoFingerprint(Stream file) {
        using(var sha=SHA256.Create()) {
            var hashes=new StringBuilder();
            var buffer=new byte[8*1024*1024];
            while(file.Position<file.Length) {
                int count=0,read;
                while(count<buffer.Length && (read=file.Read(buffer,count,buffer.Length-count))>0)count+=read;
                if(count==0)throw new EndOfStreamException();
                hashes.Append(BitConverter.ToString(sha.ComputeHash(buffer,0,count)).Replace("-","").ToLowerInvariant());
            }
            return BitConverter.ToString(sha.ComputeHash(Encoding.ASCII.GetBytes(hashes.ToString()))).Replace("-","").ToLowerInvariant();
        }
    }
    // 按已核对的句柄删除，避免校验与按路径删除之间，原位置被换成别的文件。
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    private static extern SafeFileHandle CreateFile(string path,uint access,FileShare share,IntPtr security,
        FileMode mode,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)]
    private static extern bool SetFileInformationByHandle(SafeFileHandle file,int infoClass,ref byte info,uint size);

    private static void CopyVideoAndRetireOriginal(string source,string dest,string fingerprint) {
        const uint readAndDelete=0x80000000 | 0x10000, openReparsePoint=0x00200000;
        const int fileDispositionInfo=4;
        string temp=Path.Combine(Path.GetDirectoryName(source),".lishun-"+Guid.NewGuid().ToString("N")+".tmp");
        bool published=false;
        if((File.GetAttributes(source)&(FileAttributes.ReadOnly|FileAttributes.ReparsePoint))!=0)
            throw new IOException("原文件为只读或链接，已取消操作。");
        try {
            // 先复制到同目录的独立文件，保留 Windows 文件属性和附加数据流。
            File.Copy(source,temp,false);
            using(var staged=new FileStream(temp,FileMode.Open,FileAccess.ReadWrite,FileShare.None)) {
                staged.Flush(true);
                if(VideoFingerprint(staged)!=fingerprint)throw new IOException("副本校验失败，已保留旧文件。");
            }
            using(var handle=CreateFile(source,readAndDelete,FileShare.Read,IntPtr.Zero,FileMode.Open,openReparsePoint,IntPtr.Zero)) {
                if(handle.IsInvalid)throw new IOException("原文件正在使用或没有删除权限，请关闭占用它的程序后重试。");
                using(var original=new FileStream(handle,FileAccess.Read)) {
                    if(VideoFingerprint(original)!=fingerprint)throw new IOException("原文件内容已变化，操作已取消。");
                    File.Move(temp,dest); // 只发布副本，不覆盖刚出现的同名文件。
                    published=true;
                    using(var saved=File.OpenRead(dest)) {
                        if((File.GetAttributes(dest)&FileAttributes.ReparsePoint)!=0)
                            throw new IOException("新文件路径已变成链接。");
                        if(saved.Length!=original.Length || VideoFingerprint(saved)!=fingerprint)
                            throw new IOException("新文件内容校验失败。");
                        byte remove=1;
                        if(!SetFileInformationByHandle(handle,fileDispositionInfo,ref remove,1))
                            throw new IOException("旧文件无法删除。");
                        original.Close(); // 在释放新文件的写入和删除保护前，先关闭旧文件。
                    }
                }
            }
        } catch(Exception ex) {
            if(published)throw new IOException(ex.Message+" 已保留旧文件，请检查新文件「"+Path.GetFileName(dest)+"」。",ex);
            throw;
        } finally {
            if(!published && File.Exists(temp))File.Delete(temp);
        }
    }
    internal static object VideoCommand(string json,string copy=null,string projectId=null) {
        var data=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(json);
        string action=data["action"], original=data["original"], asset=data["asset"], key=data["key"];
        bool choose=data.ContainsKey("pick") && data["pick"]=="yes";
        if((action!="show" && action!="copyRename" && action!="rename") || !PlainName(asset) || !Regex.IsMatch(key,@"^[0-9a-f]{64}\z"))
            throw new IOException("请重新选择一条音视频素材。");
        long size;
        string fingerprint=null;
        if(copy!=null) {
            if(Path.GetFileName(copy)!=asset || !File.Exists(copy))throw new FileNotFoundException("找不到项目内的素材。");
            using(var sha=SHA256.Create())key=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(projectId))).Replace("-","").ToLowerInvariant();
            size=new FileInfo(copy).Length;
            fingerprint=VideoFingerprint(copy);
        } else {
            fingerprint=data["hash"];
            if(!long.TryParse(data["size"],out size) || !Regex.IsMatch(fingerprint,@"^[a-f0-9]{64}\z"))
                throw new IOException("无法核对素材，请重新导入。");
        }
        if(size<=0)throw new IOException("素材为空。");
        Func<string,bool> matches=delegate(string path) {
            try {
                if(!File.Exists(path) || !MediaName(Path.GetFileName(path)) ||
                    String.Equals(path,copy,StringComparison.OrdinalIgnoreCase) ||
                    (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0 || new FileInfo(path).Length!=size)return false;
                return VideoFingerprint(path)==fingerprint;
            } catch(IOException){return false;}catch(UnauthorizedAccessException){return false;}
        };
        using(var cache=Registry.CurrentUser.CreateSubKey(VideoSourcesKey+"\\"+key)) {
            string source=VideoSource(cache,asset,original,copy,matches,choose);
            if(source==null) {
                if(choose)return new {cancelled=true};
                if(action!="show" || copy==null)return new {missing=true};
                ShowInExplorer(copy);
                return new {copy=true,name=asset};
            }
            if(action=="show")ShowInExplorer(source);
            else {
                string name=data["newName"];
                var directory=new FileInfo(source).Directory;
                if(directory!=null && directory.Parent!=null && directory.Name.Equals("videos",StringComparison.OrdinalIgnoreCase) &&
                    (Path.GetFileName(source).Equals(asset,StringComparison.OrdinalIgnoreCase) ||
                     File.Exists(Path.Combine(directory.Parent.FullName,"分镜项目.json"))))
                    throw new IOException("这是项目管理的副本，不能直接改名。请用「下载」保存按备注命名的文件。");
                if(!MediaName(name) || !String.Equals(Path.GetExtension(source),Path.GetExtension(name),StringComparison.OrdinalIgnoreCase) ||
                    Regex.IsMatch(name,@"[\u202a-\u202e\u2066-\u2069]"))throw new IOException("文件名或后缀无效，请检查整段备注。");
                string dest=Path.Combine(Path.GetDirectoryName(source),name);
                if(!String.Equals(source,dest,StringComparison.Ordinal)) {
                    if(File.Exists(dest) || Directory.Exists(dest))throw new IOException("原目录已有同名文件，请修改备注再试。");
                    CopyVideoAndRetireOriginal(source,dest,fingerprint);
                    source=dest;
                }
            }
            // 已完成的文件操作不应因本机位置缓存暂时不可写而丢失新文件名。
            try {RememberVideo(cache,asset,source);}
            catch(UnauthorizedAccessException){} catch(IOException){}
            return new {name=Path.GetFileName(source)};
        }
    }


    private static void RevealRequestedVideo(string folder,string key,string token,string copy,string originalName) {
        string selected=null,error=null;
        try {
            selected=LocateVideo(copy,originalName,key,false);
            ShowInExplorer(selected);
        } catch(Exception e) { error=e.Message; }
        var json=new JavaScriptSerializer();
        string reply=Path.Combine(folder,".lishun-video-"+token+".result.json");
        string tmp=reply+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            File.WriteAllText(tmp,json.Serialize(new {token=token,error=error,copy=String.Equals(selected,copy,StringComparison.OrdinalIgnoreCase),name=Path.GetFileName(selected)}),new UTF8Encoding(false));
            if(!File.Exists(reply)) File.Move(tmp,reply);
        } finally { if(File.Exists(tmp))File.Delete(tmp); }
    }

    private static void ReplyToOldRenameRequest(string folder,string token) {
        string result=Path.Combine(folder,".lishun-rename-"+token+".result.json");
        if(File.Exists(result)) return;
        string tmp=result+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            var reply=new {token=token,error="当前页面是旧版。请保存项目并刷新，再点「重命名」。"};
            File.WriteAllText(tmp,new JavaScriptSerializer().Serialize(reply),new UTF8Encoding(false));
            File.Move(tmp,result);
        } finally { if(File.Exists(tmp)) File.Delete(tmp); }
    }

    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    private static extern int SHParseDisplayName(string path,IntPtr context,out IntPtr item,uint attributes,IntPtr result);
    [DllImport("shell32.dll")]
    private static extern int SHOpenFolderAndSelectItems(IntPtr folder,uint count,IntPtr[] children,uint flags);
    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);
    private static bool EnsureSelected(string path) {
        // Windows 11 有时只聚焦文件却没有选中。等待对应窗口就绪再查实际选区。
        string parent=Path.GetDirectoryName(path);
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
        try {
            dynamic windows=shell.Windows();
            for(int retry=0;retry<50;retry++) {
                System.Threading.Thread.Sleep(120);
                for(int i=0;i<windows.Count;i++) {
                    try {
                        dynamic window=windows.Item(i), view=window.Document, folder=view.Folder;
                        if(!String.Equals((string)folder.Self.Path,parent,StringComparison.OrdinalIgnoreCase))continue;
                        dynamic item=folder.ParseName(Path.GetFileName(path));
                        if(item==null || !String.Equals((string)item.Path,path,StringComparison.OrdinalIgnoreCase))continue;
                        // SVSI_SELECT | DESELECTOTHERS | ENSUREVISIBLE | FOCUSED
                        view.SelectItem(item,29);
                        dynamic selected=view.SelectedItems();
                        if(selected.Count==1 && String.Equals((string)selected.Item(0).Path,path,StringComparison.OrdinalIgnoreCase)) {
                            SetForegroundWindow(new IntPtr((long)window.HWND));
                            return true;
                        }
                    } catch(COMException){} catch(Microsoft.CSharp.RuntimeBinder.RuntimeBinderException){}
                }
            }
            return false;
        } finally {Marshal.FinalReleaseComObject(shell);}
    }
    private static void ShowInExplorer(string path) {
        if(!File.Exists(path) && !Directory.Exists(path))throw new FileNotFoundException("文件已移动或删除。");
        try { SelectInExplorer(path); }
        catch(Exception error) {
            if(!(error is COMException || error is EntryPointNotFoundException || error is InvalidCastException))throw;
            string explorer=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
            Process.Start(new ProcessStartInfo(explorer,"/select,\""+path+"\""){UseShellExecute=false});
        }
        if(MediaName(Path.GetFileName(path)) && File.Exists(path) && !EnsureSelected(path))
            throw new IOException("资源管理器未选中文件，请在该目录中查找 "+path);
    }
    private static void SelectInExplorer(string path) {
        IntPtr file;
        Marshal.ThrowExceptionForHR(SHParseDisplayName(path,IntPtr.Zero,out file,0,IntPtr.Zero));
        try {
            Marshal.ThrowExceptionForHR(SHOpenFolderAndSelectItems(file,0,null,0));
        } finally { Marshal.FreeCoTaskMem(file); }
    }

    // Each launcher serves only the project it validated. No caller supplies a base path.
    private sealed class ProjectSession : IDisposable {
        readonly System.Net.HttpListener http = new System.Net.HttpListener();
        readonly string root, projectId, host, secret;
        readonly object writes = new object();
        readonly HashSet<string> stagedMedia = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long touched = DateTime.UtcNow.Ticks;
        public readonly string Fragment;

        public ProjectSession(string folder, string id) {
            root = folder;
            projectId = id;
            var bytes = new byte[32];
            using(var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            secret = BitConverter.ToString(bytes).Replace("-","");
            var socket = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback,0);
            socket.Start();
            int port = ((System.Net.IPEndPoint)socket.LocalEndpoint).Port;
            socket.Stop();
            host = "127.0.0.1:"+port;
            http.Prefixes.Add("http://"+host+"/project/");
            http.Start();
            Fragment = "&session="+port+"."+secret;
        }
        public void Dispose() { http.Close(); }
        public void Touch() { System.Threading.Interlocked.Exchange(ref touched,DateTime.UtcNow.Ticks); }
        public void Run() {
            while(http.IsListening) {
                var pending = http.GetContextAsync();
                while(!pending.Wait(60000)) {
                    if(DateTime.UtcNow.Ticks-System.Threading.Interlocked.Read(ref touched) > TimeSpan.FromMinutes(30).Ticks) return;
                }
                var context = pending.Result;
                System.Threading.ThreadPool.QueueUserWorkItem(delegate { Serve(context); });
            }
        }
        static void Require(bool ok) { if(!ok) throw new UnauthorizedAccessException("此操作超出项目范围。"); }
        static bool Allowed(string relative) {
            return relative=="" || relative=="分镜项目.json" || relative=="给AI的说明.md" ||
                relative=="打开分镜.html" || relative==".lishun-location.json" ||
                Regex.IsMatch(relative,@"^[^/]+\.lishun\z",RegexOptions.IgnoreCase) ||
                Regex.IsMatch(relative,@"^(assets|videos|AI交付)(/|\z)");
        }
        static void CheckPart(string part) {
            Require(PlainName(part) && !part.EndsWith(".") && !part.EndsWith(" ") &&
                !Regex.IsMatch(part,@"^(CON|AUX|PRN|NUL|COM[0-9¹²³]|LPT[0-9¹²³]) *(\.|\z)",RegexOptions.IgnoreCase));
        }
        string CheckedPath(string relative) {
            Require(Allowed(relative));
            string path = root;
            if(relative!="") foreach(string part in relative.Split(new[]{'/'})) {
                CheckPart(part);
                path = Path.Combine(path,part);
                if(File.Exists(path) || Directory.Exists(path)) Require((File.GetAttributes(path)&FileAttributes.ReparsePoint)==0);
            }
            return path;
        }
        void VerifyJson(string path,bool entry) {
            var js = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue };
            var obj = js.Deserialize<Dictionary<string,object>>(File.ReadAllText(path));
            Require(obj!=null && (string)obj["format"]==(entry?"lishun-entry/1":"lishun-1") &&
                (string)obj[entry?"projectId":"id"]==projectId);
        }
        void Change(string op,string rel,string path,System.Net.HttpListenerRequest req) {
            bool media = Regex.IsMatch(rel,@"^(assets|videos)/[a-f0-9-]{36}(\.(png|jpg|jpeg|webp|gif|bmp|avif|svg|ico|tiff?|jfif|heic|mp4|mov|webm|mkv|m4v|avi|mpg|mpeg|ogv|mts|m2ts|wmv|mp3|wav|m4a|aac|flac|ogg|oga|opus|aif|aiff|wma|weba))?\z",RegexOptions.IgnoreCase);
            bool entry = !rel.Contains("/") && rel.EndsWith(".lishun",StringComparison.OrdinalIgnoreCase);
            bool manifest = rel=="分镜项目.json";
            if(entry && File.Exists(path)) VerifyJson(path,true);
            if(op=="remove") { Require(entry || (media && stagedMedia.Remove(path))); File.Delete(path); return; }
            Require(op=="write" && (entry || manifest || media || rel=="给AI的说明.md" || rel=="打开分镜.html" ||
                Regex.IsMatch(rel,@"^AI交付/([^/]+/)?已忽略\.txt\z")));
            string tmp = path+"."+Guid.NewGuid().ToString("N")+".tmp";
            try {
                using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                    req.InputStream.CopyTo(stream);
                    if(req.ContentLength64<0 || stream.Length!=req.ContentLength64) throw new IOException("文件写入不完整。");
                    stream.Flush(true);
                }
                if(entry || manifest) VerifyJson(tmp,entry);
                if(manifest) VerifyJson(path,false);
                if(File.Exists(path)) { Require(!media); File.Replace(tmp,path,null); }
                else File.Move(tmp,path);
                if(media) stagedMedia.Add(path);
                if(manifest) stagedMedia.Clear();
            } finally { if(File.Exists(tmp)) File.Delete(tmp); }
        }
        static void Json(System.Net.HttpListenerResponse res,object value) {
            var bytes=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(value));
            res.ContentType="application/json; charset=utf-8";
            res.ContentLength64=bytes.Length;
            res.OutputStream.Write(bytes,0,bytes.Length);
        }
        void Serve(System.Net.HttpListenerContext ctx) {
            var req=ctx.Request;
            var res=ctx.Response;
            try {
                Require(req.Headers["Host"]==host && req.Headers["Origin"]=="null");
                res.AddHeader("Access-Control-Allow-Origin","null");
                res.AddHeader("Cache-Control","no-store");
                if(req.HttpMethod=="OPTIONS") {
                    res.AddHeader("Access-Control-Allow-Methods","POST");
                    res.AddHeader("Access-Control-Allow-Headers","Authorization,X-Path,X-Original,Content-Type");
                    res.AddHeader("Access-Control-Allow-Private-Network","true");
                    res.AddHeader("Access-Control-Max-Age","600");
                    res.StatusCode=204; return;
                }
                Require(req.HttpMethod=="POST" && req.Headers["Authorization"]=="Bearer "+secret);
                System.Threading.Interlocked.Exchange(ref touched,DateTime.UtcNow.Ticks);
                string op=req.Url.AbsolutePath.Substring("/project/".Length);
                string rel=Uri.UnescapeDataString(req.Headers["X-Path"]??""), path=CheckedPath(rel);
                if(op=="dir" || op=="mkdir") {
                    if(op=="mkdir") { Require(rel=="assets"||rel=="videos"||rel=="AI交付");Directory.CreateDirectory(path); }
                    if(!Directory.Exists(path)) throw new DirectoryNotFoundException();
                } else if(op=="list") {
                    var items=new List<object>();
                    foreach(var item in new DirectoryInfo(path).EnumerateFileSystemInfos()) {
                        if((item.Attributes&FileAttributes.ReparsePoint)!=0 || !Allowed(rel==""?item.Name:rel+"/"+item.Name))continue;
                        items.Add(new {name=item.Name, directory=item is DirectoryInfo});
                    }
                    Json(res,items); return;
                } else if(op=="read") {
                    if(!File.Exists(path)) {res.StatusCode=204;return;}
                    using(var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete)) {
                        res.ContentType=System.Web.MimeMapping.GetMimeMapping(path);
                        res.AddHeader("Access-Control-Expose-Headers","Last-Modified,X-Time");
                        res.AddHeader("X-Time",((File.GetLastWriteTimeUtc(path).Ticks-621355968000000000L)/10000L).ToString());
                        res.ContentLength64=stream.Length;
                        stream.CopyTo(res.OutputStream);
                    }
                    return;
                } else if(op=="video") {
                    Require(Regex.IsMatch(rel,@"^videos/[^/]+\z") && req.ContentLength64>0 && req.ContentLength64<=16384);
                    string body;
                    using(var reader=new StreamReader(req.InputStream,Encoding.UTF8))body=reader.ReadToEnd();
                    object result=null;
                    Exception error=null;
                    var worker=new System.Threading.Thread(delegate() {
                        try {result=VideoCommand(body,path,projectId);}catch(Exception e){error=e;}
                    });
                    worker.SetApartmentState(System.Threading.ApartmentState.STA);
                    worker.Start(); worker.Join();
                    if(error!=null)throw error;
                    Json(res,result);return;
                } else if(op=="show") {
                    Require(rel=="" || Regex.IsMatch(rel,@"^(videos|assets)/[^/]+\z"));
                    string selected=path;
                    if(rel.StartsWith("videos/")) {
                        string original=Uri.UnescapeDataString(req.Headers["X-Original"]??"");
                        CheckPart(original);
                        string key;
                        using(var sha=SHA256.Create())key=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(projectId))).Replace("-","").ToLowerInvariant();
                        selected=LocateVideo(path,original,key,false);
                    }
                    ShowInExplorer(selected);
                    Json(res,new {copy=selected==path,name=Path.GetFileName(selected)}); return;
                } else lock(writes) Change(op,rel,path,req);
                res.StatusCode=204;
            } catch(Exception ex) {
                try {
                    res.StatusCode=(ex is FileNotFoundException || ex is DirectoryNotFoundException)?404:(ex is UnauthorizedAccessException?403:500);
                    Json(res,new {error=ex.Message});
                } catch {}
            } finally { try {res.Close();} catch {} }
        }
    }

}
