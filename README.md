<div align="center">

<img src="docs/images/logo.png" width="96" alt="理顺分镜的图标：一把笑着的小梳子">

# 理顺分镜 LiShun Storyboard

文案、分镜、视频放进一个软件，改过的每一版都找得到。

[![最新版本](https://img.shields.io/github/v/release/chenyihao009/LiShun-Storyboard?label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC&color=232321)](https://github.com/chenyihao009/LiShun-Storyboard/releases/latest)
[![许可证 MIT](https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-MIT-232321)](LICENSE)

<a href="https://github.com/chenyihao009/LiShun-Storyboard/releases/latest/download/LiShun-Storyboard-Windows.zip"><img src="docs/images/download.png" height="56" alt="下载 Windows 版"></a>

免费开源 · 离线使用 · 不用注册

[下载使用教程（3 分 45 秒 · MP4）](https://github.com/chenyihao009/LiShun-Storyboard/releases/download/v1.6/LiShun-Storyboard-Tutorial.mp4) · [安装](#安装) · [更新](#更新) · [常见问题](#常见问题) · [更新日志](CHANGELOG.md) · [反馈问题](https://github.com/chenyihao009/LiShun-Storyboard/issues/new/choose)

</div>

![分镜表：每一行是一个镜头，格子里可以放文字、图片和视频](docs/images/storyboard.jpg)

理顺分镜给做视频的人用：写文案、排分镜、挑图、审片，都在一个项目里完成。项目就是你电脑上的一个普通文件夹。

## 功能

### 分镜表

- 每个格子都能放文字、图片和视频，拖进来或按 Ctrl + V。
- 一个格子可以放多张候选图，选一张采用，其他的都留着。可以打星、贴标签、定稿。
- 双击画面，把候选图放在一起比较。
- 选中后按 Ctrl + C，可以粘到文件夹和其他软件，粘出来是图片或视频文件。
- 分镜表可以存多个版本，随时切换。

![比较候选图：两张图并排，下面可以选用、评分](docs/images/compare.jpg)

### 视频

逐条看素材，边看边记：按 G 记下可用的一段，按 B 记下不可用的一段，时间码自动写好。可以按备注给文件改名。

![视频：左边是素材列表，中间播放，右边是带时间码的备注](docs/images/video.jpg)

### 文案和白板

文案支持标题、颜色和表格，也能存多个版本。白板用来摆放参考图。

<table>
<tr>
<td width="50%"><img src="docs/images/script.jpg" alt="文案"></td>
<td width="50%"><img src="docs/images/whiteboard.jpg" alt="白板"></td>
</tr>
</table>

### 导出和交接

- 分镜表和文案导出为图片，原图按镜号命名导出。
- 整个项目打包成一个 ZIP。对方没有装这个软件，也能用浏览器打开里面的「打开分镜.html」查看。

### 和 AI 配合

把零散的分镜总表整理成标准表格：复制软件里的整理指令，交给能读写文件夹的 AI（例如 Codex、Claude Code）。整理好以后点「刷新分镜」，结果另开一版，不改动原来的内容。不用 AI 也能使用全部编辑功能。

## 安装

需要 Windows 10 或 11，以及 [Google Chrome](https://www.google.com/chrome/)。

1. 下载 **[LiShun-Storyboard-Windows.zip](https://github.com/chenyihao009/LiShun-Storyboard/releases/latest/download/LiShun-Storyboard-Windows.zip)**，完整解压到一个固定的位置，例如 `D:\`。
2. 打开「理顺分镜」文件夹，双击「理顺分镜.exe」。
3. 第一次用，可以点首页的「打开示例」看一个完整的项目。

> **出现「Windows 已保护你的电脑」？** 这个程序没有购买数字签名，Windows 会提醒一次。点「更多信息」，再点「仍要运行」。全部源代码都在这个页面，可以自己检查。

> 请下载上面的 ZIP。发布页里的 Source code 是源代码，给开发者用。

## 更新

1. 下载新版 ZIP，解压。
2. 双击新版的「理顺分镜.exe」，它会找到电脑里的旧版。
3. 选择用原来的位置，或者用新版的位置。

旧版会自动备份，项目和最近列表都不变。每一版改了什么，见[更新日志](CHANGELOG.md)。想第一时间知道新版本，点页面右上角的 **Watch → Custom → Releases**。

## 你的文件

- 软件不联网，没有账号，不上传任何内容。
- 项目保存在你自己选的文件夹里：一个 `分镜项目.json`，加上图片和视频。备份或换电脑时，复制整个文件夹就行。

## 常见问题

**双击后提示缺少 index.html**

压缩包要先完整解压，不能在压缩软件里直接双击。

**支持 Mac 吗？**

目前只有 Windows 版。

**一定要用 Chrome 吗？**

是的，界面在 Chrome 里运行，但不需要网络。

**怎么卸载？**

重启电脑，然后删除「理顺分镜」文件夹。项目在你自己选的位置，不受影响。

## 反馈

遇到问题或者有想要的功能，[在这里告诉我](https://github.com/chenyihao009/LiShun-Storyboard/issues/new/choose)。请写上右上角的版本号和操作步骤。

## 参与开发

运行方式、目录结构和发布步骤见 [开发说明](开发/开发说明.md)。

## 许可证

[MIT](LICENSE)，作者 YIHAO。可以免费使用、修改和转发，也可以商用，转发时请保留许可证文件。

用到的开源组件：[marked](https://github.com/markedjs/marked)、[html2canvas](https://github.com/niklasvh/html2canvas)。

---

<sub>LiShun Storyboard is a free, offline storyboard workbench for video creators: script, shot list, footage review and whiteboard in one local project folder. Windows + Chrome. The interface is in Simplified Chinese.</sub>
