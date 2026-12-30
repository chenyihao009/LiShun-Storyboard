using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

// 双击新版的「理顺分镜.exe」时，找到本机原来的那一份，问过以后更新。两种位置由用户选：
// 用新版的位置：以后从新版的文件夹运行，原来的文件夹只留一个转接，旧的快捷方式、收藏和标签页都会转到新位置。
// 换到原来的位置：替换原文件夹里的软件文件。
// 只动「软件文件.txt」里列出的文件；软件文件夹里用户自己放的东西不碰。
internal static class Updater {
    const string ListName="软件文件.txt", Exe="理顺分镜.exe", MovedName="新位置.txt";
    static readonly string[] Retired={"多图复制.exe","启用图片定位.exe"};

    static string Clean(string dir){return Path.GetFullPath(dir).TrimEnd(new[]{'\\','/'});}
    internal static string VersionOf(string dir) {
        string app=Path.Combine(dir,"app.js");
        if(!File.Exists(app) || !File.Exists(Path.Combine(dir,"index.html")))return null;
        var m=Regex.Match(File.ReadAllText(app,Encoding.UTF8),"version:\"V(\\d+(?:\\.\\d+)*)\"");
        return m.Success ? m.Groups[1].Value : "0"; // 测试版没有写版本号
    }
    internal static int Compare(string a,string b) {
        var x=a.Split(new[]{'.'});var y=b.Split(new[]{'.'});
        for(int i=0;i<Math.Max(x.Length,y.Length);i++) {
            int p=i<x.Length?Int32.Parse(x[i]):0, q=i<y.Length?Int32.Parse(y[i]):0;
            if(p!=q)return p<q?-1:1;
        }
        return 0;
    }
    static string Label(string v){return v=="0" ? "旧版" : "V"+v;}
    static string Installed() {
        string command=Registry.GetValue(@"HKEY_CURRENT_USER\Software\Classes\LishunStoryboard.Project\shell\open\command","",null) as string;
        var m=Regex.Match(command ?? "","^\"([^\"]+)\"");
        if(!m.Success)return null;
        string dir=Path.GetDirectoryName(m.Groups[1].Value);
        return Directory.Exists(dir) ? Clean(dir) : null;
    }

    // 这一份已经搬走、只剩转接时，把请求原样交给新位置的程序。
    internal static bool Forward(string home,string[] args) {
        string note=Path.Combine(home,MovedName);
        if(!File.Exists(note) || File.Exists(Path.Combine(home,"app.js")))return false;
        string target=File.ReadAllText(note,Encoding.UTF8).Trim();
        if(!File.Exists(Path.Combine(target,Exe)))throw new FileNotFoundException("理顺分镜已改用这个位置，但那里找不到软件：\n"+target+"\n\n原来的软件文件在「旧版本」文件夹。");
        string line="";
        foreach(string a in args)line+=" \""+a+"\"";
        Start(target,line.Trim());
        return true;
    }

    // 返回 true：已经处理完，这一份不用再打开。register 说明这一份要不要登记成默认打开方式。
    // hash 是打开网页时带的说明：从哪一版、哪个位置更新来的。
    internal static bool Handle(string home,out bool register,out string hash) {
        register=true;hash="";
        home=Clean(home);
        string old=Installed();
        if(old==null || String.Equals(old,home,StringComparison.OrdinalIgnoreCase))return false;
        string mine=VersionOf(home), theirs=VersionOf(old);
        if(mine==null || theirs==null)return false;
        int order=Compare(mine,theirs);
        if(order>0 && File.Exists(Path.Combine(home,ListName))) {
            // 直接在压缩包里双击时，这一份在临时文件夹，随时会被清掉，不能当成以后的位置。
            bool temporary=(home+Path.DirectorySeparatorChar).StartsWith(Clean(Path.GetTempPath())+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase);
            string both="项目和最近列表不变。旧版的软件文件备份在原文件夹的「旧版本」里。\n\n更新前请关闭理顺分镜的网页。";
            int answer=temporary
                ? Ask("更新到 "+Label(mine),"本机的"+Label(theirs)+"：\n"+old+"\n\n更新会替换这个文件夹里的软件文件。\n"+both,"更新","不更新，直接打开 "+Label(mine))
                : Ask("更新到 "+Label(mine),"新版的位置：\n"+home+"\n\n原来的位置（"+Label(theirs)+"）：\n"+old+"\n\n选择以后使用的位置，它会显示在浏览器的地址栏里。\n"+both,"用新版的位置","用原来的位置");
            if(answer==0)return true;
            if(temporary && answer==2)return false;
            bool move=!temporary && answer==1;
            Update(home,old,theirs,Path.Combine(old,"旧版本",Label(theirs)+"_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")),move);
            if(move){hash="#updated="+Uri.EscapeDataString(Label(theirs))+"&from="+Uri.EscapeDataString(old);return false;}
            Start(old,"--updated "+Label(theirs));
            return true;
        }
        if(order<0) {
            int answer=Ask("本机已有 "+Label(theirs),"这一份是 "+Label(mine)+"，比本机的 "+Label(theirs)+" 旧。\n"+Label(theirs)+" 的位置：\n"+old,
                "打开 "+Label(theirs),"仍然打开 "+Label(mine));
            if(answer==0)return true;
            if(answer==2){register=false;return false;}
            Start(old,"");
            return true;
        }
        return false;
    }
    static void Start(string dir,string args) {
        Process.Start(new ProcessStartInfo(Path.Combine(dir,Exe),args){UseShellExecute=false,WorkingDirectory=dir});
    }

    static string Hash(string file) {
        using(var s=File.OpenRead(file))using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(s)).Replace("-","").ToLowerInvariant();
    }
    static Dictionary<string,string> ReadList(string home) {
        var list=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        foreach(string line in File.ReadAllLines(Path.Combine(home,ListName),Encoding.UTF8)) {
            var m=Regex.Match(line,@"^([0-9a-f]{64})  ([^\\/:*?""<>|]+)$");
            if(m.Success && m.Groups[2].Value!="..")list[m.Groups[2].Value]=m.Groups[1].Value;
        }
        if(!list.ContainsKey(Exe) || !list.ContainsKey("index.html") || !list.ContainsKey("app.js"))throw new IOException("新版的文件清单不完整，请重新解压后再试。");
        return list;
    }
    // 旧位置的 index.html：旧标签页和收藏打开它时，带着原来的参数转到新位置。
    static string MovedPage(string home) {
        return "<!doctype html>\n<html lang=\"zh-CN\">\n<meta charset=\"utf-8\">\n<title>理顺分镜</title>\n<a href=\""+new Uri(Path.Combine(home,"index.html")).AbsoluteUri+"\">打开理顺分镜</a>\n<script>const a=document.querySelector(\"a\");a.href+=location.search+location.hash;location.replace(a.href);</script>\n</html>\n";
    }
    internal static void Update(string home,string old,string theirs,string backup,bool move) {
        var list=ReadList(home);
        foreach(var item in list) {
            string file=Path.Combine(home,item.Key);
            if(!File.Exists(file) || Hash(file)!=item.Value)throw new IOException("新版的「"+item.Key+"」不完整，请重新解压后再试。旧版没有改动。");
        }
        // 先把新文件完整放到旁边，核对过再换上去，换的时候只改名，很快。
        string staging=Path.Combine(old,".更新中_"+Guid.NewGuid().ToString("N"));
        var names=new List<string>(list.Keys);names.Add(ListName);
        var put=move ? new List<string>{Exe,"index.html",MovedName} : names;
        var moved=new List<string>();var placed=new List<string>();
        try {
            Directory.CreateDirectory(staging);
            foreach(string name in put) {
                if(move && name!=Exe){File.WriteAllText(Path.Combine(staging,name),name==MovedName ? home : MovedPage(home),new UTF8Encoding(false));continue;}
                File.Copy(Path.Combine(home,name),Path.Combine(staging,name));
                if(name!=ListName && Hash(Path.Combine(staging,name))!=list[name])throw new IOException("复制「"+name+"」时出错。");
            }
            StopService(old,theirs);
            Directory.CreateDirectory(backup);
            foreach(string name in new List<string>(names){Retired[0],Retired[1],MovedName}) {
                string file=Path.Combine(old,name);
                if(!File.Exists(file))continue;
                File.SetAttributes(file,FileAttributes.Normal);
                Retry(()=>File.Move(file,Path.Combine(backup,name)));
                moved.Add(name);
            }
            foreach(string name in put) {
                File.Move(Path.Combine(staging,name),Path.Combine(old,name));
                placed.Add(name);
            }
        } catch(Exception e) {
            foreach(string name in placed)try{File.Delete(Path.Combine(old,name));}catch{}
            bool whole=true;
            foreach(string name in moved)try{File.Move(Path.Combine(backup,name),Path.Combine(old,name));}catch{whole=false;}
            throw new IOException("更新没有完成。"+e.Message+(whole ? "\n已还原成原来的版本。" : "\n旧版的文件在："+backup),e);
        } finally {
            try{if(Directory.Exists(staging))Directory.Delete(staging,true);}catch{}
        }
    }
    static void Retry(Action act) {
        for(int i=0;;i++)try{act();return;}catch(IOException){if(i>=10)throw;Thread.Sleep(200);}
    }
    // 只停旧版自己的程序。V1.4 起的复制服务听得懂退出信号，正在保存项目的程序不受影响。
    static void StopService(string old,string theirs) {
        if(Compare(theirs,"1.4")>=0){ClipboardFiles.Quit(old);return;}
        foreach(string name in new[]{"理顺分镜","多图复制","启用图片定位"})
            foreach(var p in Process.GetProcessesByName(name))
                try {
                    if(p.Id!=Process.GetCurrentProcess().Id && String.Equals(Clean(Path.GetDirectoryName(p.MainModule.FileName)),old,StringComparison.OrdinalIgnoreCase)){p.Kill();p.WaitForExit(3000);}
                } catch{} finally{p.Dispose();}
    }

    // 0 关闭，1 第一个按钮，2 第二个按钮
    static int Ask(string title,string text,string first,string second) {
        using(var form=new Form()) {
            int answer=0;
            form.Text="理顺分镜";
            form.Font=new Font("Microsoft YaHei UI",10f);
            form.BackColor=Color.White;
            form.FormBorderStyle=FormBorderStyle.FixedDialog;
            form.MaximizeBox=false;form.MinimizeBox=false;
            form.StartPosition=FormStartPosition.CenterScreen;
            try{form.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);}catch{}
            var head=new Label{Text=title,AutoSize=true,MaximumSize=new Size(480,0),Location=new Point(28,24),Font=new Font("Microsoft YaHei UI",15f,FontStyle.Bold)};
            form.Controls.Add(head);
            var body=new Label{Text=text,Location=new Point(30,head.Top+head.PreferredHeight+14)};
            form.Controls.Add(body);
            body.Size=new Size(480,body.GetPreferredSize(new Size(480,0)).Height+12);
            int top=body.Top+body.Size.Height+16;
            var go=new Button{Text=first,AutoSize=true,MinimumSize=new Size(120,38),Location=new Point(30,top),FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(35,35,33),ForeColor=Color.White};
            form.Controls.Add(go);
            var other=new Button{Text=second,AutoSize=true,MinimumSize=new Size(120,38),Location=new Point(30+Math.Max(120,go.PreferredSize.Width)+12,top),FlatStyle=FlatStyle.Flat};
            form.Controls.Add(other);
            go.Click+=(s,e)=>{answer=1;form.Close();};
            other.Click+=(s,e)=>{answer=2;form.Close();};
            form.AcceptButton=go;
            form.ClientSize=new Size(540,top+38+24);
            form.ShowDialog();
            return answer;
        }
    }
}
