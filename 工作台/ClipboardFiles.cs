using System;
using System.IO;
using System.Text;
using System.Net;
using System.Net.Sockets;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Win32;

// Local file-page bridge. Authenticated image writes and verified video actions only.
internal class ClipboardFiles {
    const int Cap=128*1024*1024;
    const int VideoCap=1024*1024*1024+8388608;
    // 和 RevealImage 的 MediaName 是同一份名单，「视频」页里的音频也能复制出去。
    const string VideoTypes=@"\.(mp4|mov|webm|mkv|m4v|avi|mpg|mpeg|ogv|mts|m2ts|wmv|mp3|wav|m4a|aac|flac|ogg|oga|opus|aif|aiff|wma|weba|3gp|3g2|ts|mxf|flv|vob|m2v|m4b|mka|amr|ac3|caf|av1|hevc)$";
    static string home=AppDomain.CurrentDomain.BaseDirectory, secret, cache;
    static int busy, clients;
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
    static void Register(){
        using(var k=Registry.CurrentUser.CreateSubKey(@"Software\Classes\lishun-copy-images")){
            k.SetValue("","URL:理顺分镜多图复制");k.SetValue("URL Protocol","");
            using(var c=k.CreateSubKey(@"shell\open\command")) c.SetValue("","\""+System.Reflection.Assembly.GetExecutingAssembly().Location+"\" --start");
        }
    }
    // 理顺分镜.exe 带 --enable 或 --start 启动时进入这里，常驻到关机。
    internal static int Run(bool register){
        try{
            if(register)Register();
            string key=KeyOf(home);
            // 名字和单独的「多图复制.exe」不同，旧程序还没退出时，新的也能接手。
            bool first;using(var mutex=new Mutex(true,@"Local\LishunCopy-"+key,out first)){
                if(!first)return 0;
                cache=Path.Combine(home,".lishun-clipboard");
                var app=new DirectoryInfo(home);
                if(app.Parent!=null && app.Parent.Name=="工具" && app.Parent.Parent!=null && File.Exists(Path.Combine(app.Parent.Parent.FullName,"AGENTS.md")))cache=Path.Combine(app.Parent.Parent.FullName,"work","理顺剪贴板图片");
                byte[] token=new byte[32];using(var rng=RandomNumberGenerator.Create())rng.GetBytes(token);secret=Hex(token);
                var server=new TcpListener(IPAddress.Loopback,0);server.Start();
                string session="globalThis.lishunClipboardBridge="+new JavaScriptSerializer().Serialize(new {port=((IPEndPoint)server.LocalEndpoint).Port,token=secret,video=true})+";";
                WriteSession(session);
                var keep=new Thread(()=>KeepSession(session));keep.IsBackground=true;keep.Start();
                for(;;){var client=server.AcceptTcpClient();if(Interlocked.Increment(ref clients)>12){client.Close();Interlocked.Decrement(ref clients);continue;}
                    var th=new Thread(()=>{try{Serve(client);}catch{}finally{client.Close();Interlocked.Decrement(ref clients);}});th.IsBackground=true;th.SetApartmentState(ApartmentState.STA);th.Start();}
            }
        }catch{return 1;}
    }
    static string KeyOf(string dir){using(var hash=SHA256.Create())return Hex(hash.ComputeHash(Encoding.UTF8.GetBytes((dir.TrimEnd(new[]{'\\','/'})+Path.DirectorySeparatorChar).ToUpperInvariant())));}
    // 更新软件时，新版把连接文件换成这句话，后台的复制服务看到就退出，并写上回执。
    const string QuitText="// 更新软件，请退出", GoneText="// 已退出";
    internal static void Quit(string dir){
        var cfg=Path.Combine(dir,"clipboard-session.js");
        if(!File.Exists(cfg)||!File.ReadAllText(cfg).Contains("lishunClipboardBridge="))return;
        File.WriteAllText(cfg,QuitText,new UTF8Encoding(false));
        for(int i=0;i<25;i++){Thread.Sleep(200);try{if(File.ReadAllText(cfg)==GoneText){Thread.Sleep(200);return;}}catch(IOException){}}
    }
    static void WriteSession(string text){
        var cfg=Path.Combine(home,"clipboard-session.js");var tmp=cfg+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{File.WriteAllText(tmp,text,new UTF8Encoding(false));if(File.Exists(cfg))File.Replace(tmp,cfg,null);else File.Move(tmp,cfg);}
        finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    // 覆盖解压新版时，这个文件会被包里的空文件盖掉。发现变了就写回来，不用重启电脑。
    static void KeepSession(string text){
        for(;;){Thread.Sleep(1000);
            try{
                var cfg=Path.Combine(home,"clipboard-session.js");string now=File.Exists(cfg)?File.ReadAllText(cfg):"";
                if(now==QuitText){WriteSession(GoneText);Environment.Exit(0);}
                if(now!=text)WriteSession(text);
            }catch{}}
    }
    static void Reply(Stream s,int status,string body,bool cors){
        byte[] b=Encoding.UTF8.GetBytes(body);
        var h="HTTP/1.1 "+status+(status==200?" OK":" Error")+"\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: "+b.Length+"\r\n";
        if(cors)h+="Access-Control-Allow-Origin: null\r\nAccess-Control-Allow-Methods: POST\r\nAccess-Control-Allow-Headers: authorization, content-type\r\nAccess-Control-Allow-Private-Network: true\r\n";
        var hb=Encoding.ASCII.GetBytes(h+"\r\n");s.Write(hb,0,hb.Length);s.Write(b,0,b.Length);
    }
    static void Serve(TcpClient c){
        c.ReceiveTimeout=10000;c.SendTimeout=5000;var s=c.GetStream();var line=new StringBuilder();int ch;
        while(line.Length<8192 && (ch=s.ReadByte())>=0){line.Append((char)ch);int l=line.Length;if(l>=4 && line[l-4]=='\r' && line[l-3]=='\n' && line[l-2]=='\r' && line[l-1]=='\n')break;}
        var h=line.ToString().Split(new[]{"\r\n"},StringSplitOptions.None);var headers=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        for(int i=1;i<h.Length;i++){int p=h[i].IndexOf(':');if(p>0)headers[h[i].Substring(0,p)]=h[i].Substring(p+1).Trim();}
        string origin,auth,n,host;
        if(!headers.TryGetValue("Origin",out origin)||origin!="null"||!headers.TryGetValue("Host",out host)||host!=c.Client.LocalEndPoint.ToString()){Reply(s,403,"本机文件页面专用",false);return;}
        if(h[0]=="OPTIONS /images HTTP/1.1"||h[0]=="OPTIONS /video HTTP/1.1"||h[0]=="OPTIONS /videos HTTP/1.1"||h[0]=="OPTIONS /project HTTP/1.1"){Reply(s,200,"",true);return;}
        bool video=h[0]=="POST /video HTTP/1.1", videos=h[0]=="POST /videos HTTP/1.1", project=h[0]=="POST /project HTTP/1.1";
        if((!video&&!videos&&!project&&h[0]!="POST /images HTTP/1.1")||!headers.TryGetValue("Authorization",out auth)||auth!="Bearer "+secret){Reply(s,403,"无效的连接",true);return;}
        int len;if(!headers.TryGetValue("Content-Length",out n)||!int.TryParse(n,out len)||len<12||len>(videos?VideoCap:Cap)){Reply(s,413,videos?"所选视频过大，请分批复制":"所选图片过大，请分批复制",true);return;}
        if(project){
            // 重新连上以前打开过的项目。要同时说对位置和项目 ID，并且只能读写这个项目自己的文件。
            if(len>16384){Reply(s,413,"请求过长",true);return;}
            try {
                var bytes=new BinaryReader(s).ReadBytes(len);
                if(bytes.Length!=len)throw new EndOfStreamException();
                var ask=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(bytes));
                Reply(s,200,new JavaScriptSerializer().Serialize(new {session=RevealImage.Connect(ask["path"],ask["id"])}),true);
            } catch(FileNotFoundException){Reply(s,404,"找不到项目",true);}
              catch(Exception){Reply(s,400,"无法连接项目",true);}
            return;
        }
        if(video){
            if(len>16384){Reply(s,413,"请求过长",true);return;}
            var json=new JavaScriptSerializer();
            try {
                var bytes=new BinaryReader(s).ReadBytes(len);
                if(bytes.Length!=len)throw new EndOfStreamException();
                var result=RevealImage.VideoCommand(Encoding.UTF8.GetString(bytes));
                Reply(s,200,json.Serialize(result),true);
            } catch(Exception e){Reply(s,400,json.Serialize(new {error=e.Message}),true);}
            return;
        }
        if(Interlocked.CompareExchange(ref busy,1,0)!=0){Reply(s,409,"上一次复制仍在处理中",true);return;}
        if(videos){try{ServeVideos(s,len);}finally{Interlocked.Exchange(ref busy,0);}return;}
        uint sequence=GetClipboardSequenceNumber();string dir=null;bool published=false;
        try{
            using(var reader=new BinaryReader(s,Encoding.UTF8,true)){
                var hl=reader.ReadInt32();if(hl<2||hl>Math.Min(len-8,4194304))throw new InvalidDataException();
                var hdr=new JavaScriptSerializer{MaxJsonLength=4194304}.Deserialize<Batch>(Encoding.UTF8.GetString(reader.ReadBytes(hl)));
                if(hdr==null||hdr.images==null||hdr.images.Length<1||hdr.images.Length>512||hdr.group==null)throw new InvalidDataException();
                long sum=4L+hl;foreach(var im in hdr.images){if(im==null||im.size<8||String.IsNullOrEmpty(im.name))throw new InvalidDataException();sum+=im.size;}if(sum!=len)throw new InvalidDataException();
                Directory.CreateDirectory(cache);var id=Guid.NewGuid().ToString("N");dir=Path.Combine(cache,id);Directory.CreateDirectory(dir);
                var paths=new StringCollection();int j=0;
                foreach(var im in hdr.images){byte[] data=reader.ReadBytes(im.size);if(data.Length!=im.size)throw new EndOfStreamException();
                    string ext=data[0]==137&&data[1]==80&&data[2]==78&&data[3]==71?".png":data[0]==255&&data[1]==216&&data[2]==255?".jpg":null;
                    if(ext==null)throw new InvalidDataException();string name=im.name;foreach(char bad in Path.GetInvalidFileNameChars())name=name.Replace(bad,'_');name=Path.GetFileNameWithoutExtension(name);if(name.Length>55)name=name.Substring(0,55);
                    string f=Path.Combine(dir,(++j).ToString("D3")+"_"+name+"_"+id.Substring(0,12)+ext);File.WriteAllBytes(f,data);paths.Add(f);
                }
                var obj=new DataObject();obj.SetFileDropList(paths);
                // Keep structured data private to the editor. External paste targets see files alone.
                obj.SetData("Lishun.CellGroup.v1",false,hdr.group);
                if(GetClipboardSequenceNumber()!=sequence){Reply(s,409,"剪贴板已更新，请重新复制",true);return;}
                Clipboard.SetDataObject(obj,true,10,50);published=true;
                Reply(s,200,new JavaScriptSerializer().Serialize(new {names=Names(paths)}),true);
            }
            Cleanup();
        }catch{try{Reply(s,400,"未能完整复制，请重试",true);}catch{}}
        finally{if(!published && dir!=null)CleanDir(dir);Interlocked.Exchange(ref busy,0);}
    }
    // 视频和图片混着复制。边收边写进独立的临时文件夹，不整段放进内存，文件名保持原样。
    static void ServeVideos(Stream s,int len){
        uint sequence=GetClipboardSequenceNumber();string dir=null;bool published=false;
        try{
            using(var reader=new BinaryReader(s,Encoding.UTF8,true)){
                var hl=reader.ReadInt32();if(hl<2||hl>Math.Min(len-8,4194304))throw new InvalidDataException();
                var hdr=new JavaScriptSerializer{MaxJsonLength=4194304}.Deserialize<Batch>(Encoding.UTF8.GetString(reader.ReadBytes(hl)));
                if(hdr==null||hdr.images==null||hdr.images.Length<1||hdr.images.Length>512||hdr.group==null)throw new InvalidDataException();
                long sum=4L+hl;foreach(var im in hdr.images){if(im==null||im.size<16||String.IsNullOrEmpty(im.name))throw new InvalidDataException();sum+=im.size;}if(sum!=len)throw new InvalidDataException();
                Directory.CreateDirectory(cache);dir=Path.Combine(cache,Guid.NewGuid().ToString("N"));Directory.CreateDirectory(dir);
                var paths=new StringCollection();var used=new Dictionary<string,bool>(StringComparer.OrdinalIgnoreCase);var buffer=new byte[1048576];
                foreach(var im in hdr.images){
                    byte[] head=reader.ReadBytes(16);if(head.Length!=16)throw new EndOfStreamException();
                    string ext=head[0]==137&&head[1]==80&&head[2]==78&&head[3]==71?".png":head[0]==255&&head[1]==216&&head[2]==255?".jpg":null;
                    string plain=im.name;foreach(char bad in Path.GetInvalidFileNameChars())plain=plain.Replace(bad,'_');
                    if(ext==null){
                        // 只收视频后缀，内容按原样写入，不会带出可执行文件。
                        ext=Path.GetExtension(plain).ToLowerInvariant();
                        if(!System.Text.RegularExpressions.Regex.IsMatch(ext,"^"+VideoTypes)||(head[0]==77&&head[1]==90))throw new InvalidDataException();
                    }
                    string stem=Path.GetFileNameWithoutExtension(plain).Trim(' ','.');if(stem.Length>120)stem=stem.Substring(0,120);
                    // Windows 保留的设备名（CON、NUL、COM1…）不能直接当文件名。
                    if(stem.Length==0||System.Text.RegularExpressions.Regex.IsMatch(stem,@"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)",System.Text.RegularExpressions.RegexOptions.IgnoreCase))stem="视频_"+stem;
                    string name=stem+ext;for(int n=2;used.ContainsKey(name);n++)name=stem+"_"+n+ext;used[name]=true;
                    string f=Path.Combine(dir,name);
                    using(var file=new FileStream(f,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        file.Write(head,0,16);
                        for(int left=im.size-16;left>0;){int got=reader.Read(buffer,0,Math.Min(left,buffer.Length));if(got<=0)throw new EndOfStreamException();file.Write(buffer,0,got);left-=got;}
                    }
                    paths.Add(f);
                }
                var obj=new DataObject();obj.SetFileDropList(paths);
                obj.SetData("Lishun.CellGroup.v1",false,hdr.group);
                if(GetClipboardSequenceNumber()!=sequence){Reply(s,409,"剪贴板已更新，请重新复制",true);return;}
                Clipboard.SetDataObject(obj,true,10,50);published=true;
                Reply(s,200,new JavaScriptSerializer{MaxJsonLength=4194304}.Serialize(new {names=Names(paths)}),true);
            }
            Cleanup();
        }catch{try{Reply(s,400,"未能完整复制，请重试",true);}catch{}}
        finally{if(!published && dir!=null)CleanDir(dir,true);}
    }
    static string[] Names(StringCollection p){var a=new string[p.Count];for(int i=0;i<a.Length;i++)a[i]=Path.GetFileName(p[i]);return a;}
    static void CleanDir(string dir,bool all=false){try{if((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)return;foreach(var f in Directory.GetFiles(dir)){string n=Path.GetFileName(f);if(System.Text.RegularExpressions.Regex.IsMatch(n,@"^\d{3}_.*_[0-9a-f]{12}\.(png|jpg)$")||all)File.Delete(f);}Directory.Delete(dir,false);}catch{}}
    // 只会对自己建的、以 GUID 命名的临时文件夹调用。带视频的占地方，留一天；图片照旧留七天。
    static bool HasVideo(string dir){foreach(var f in Directory.GetFiles(dir))if(System.Text.RegularExpressions.Regex.IsMatch(f,VideoTypes,System.Text.RegularExpressions.RegexOptions.IgnoreCase))return true;return false;}
    static void Cleanup(){try{foreach(var d in Directory.GetDirectories(cache)){Guid g;if(Guid.TryParseExact(Path.GetFileName(d),"N",out g)&&Directory.GetCreationTimeUtc(d)<DateTime.UtcNow.AddDays(HasVideo(d)?-1:-7))CleanDir(d,HasVideo(d));}}catch{}}
    public class Batch{public string group{get;set;} public Img[] images{get;set;}}
    public class Img{public string name{get;set;} public int size{get;set;}}
}
