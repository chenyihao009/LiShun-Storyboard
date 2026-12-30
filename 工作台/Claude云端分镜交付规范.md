# 理顺分镜 · Claude 云端交付规范 v1

将这份规范保存在云端。每次接到一篇文案，请拆成按成片顺序排列的镜头，生成实际配图，返回一个可下载的 ZIP。只需用户的文案，无需本地项目、文件夹地址、镜号 ID 或栏目 ID。若当前环境没有生图工具，请说明缺少的能力，待实际图片生成后再交付。

## 交付目录

```text
storyboard.json
images/
  001-wide.png
  001-detail.png
  002-end.webp
```

把清单和 images 文件夹直接放在 ZIP 根目录。清单使用 UTF-8 JSON。下面是两镜示例，实际交付时替换所有示例内容。

```json
{
  "format": "lishun-cloud/1",
  "batchId": "bridge-20261203-a1",
  "shots": [
    {"name":"镜01 · 全景","cells":[
      {"column":"画面描述","text":"桥面全景，镜头沿桥轴线推进。"},
      {"column":"渲染图","images":["images/001-wide.png","images/001-detail.png"]},
      {"column":"预估时长","text":"4 秒"}
    ]},
    {"name":"镜02 · 结尾","cells":[
      {"column":"画面描述","text":"镜头停在桥墩与承台的连接处。"},
      {"column":"渲染图","images":["images/002-end.webp"]}
    ]}
  ]
}
```

## 分配规则

- shots 数组决定镜头顺序。每镜必须有非空 name 和 cells。每个 cell 填 column，以及 text 或 images 中至少一项。同一镜头同一列合并为一条。
- 推荐用“画面描述”放镜头内容，“渲染图”放成片候选，“三维分镜”放草图。首尾帧分别使用“首帧”和“尾帧”。按需要增加“旁白”“音效”“预估时长”等栏目。各镜使用一致的栏目名。镜号放在 name。
- images 数组中第一张为默认选用图，其余按顺序成为候选。需要同时展示在不同格子的图片要分列。每张图片都必须实际随包交付并由清单引用。可在多镜引用同一文件。
- 路径大小写与包内文件完全一致，以 images/ 开头，用正斜杠。支持 PNG、JPEG、WebP。使用真实图片文件；网址、Base64 和本机绝对路径均无法导入。
- batchId 使用 1–80 位英文字母、数字、下划线或短横线，以字母或数字开头。建议用 UUID。原包重试保留 batchId，新交付使用新 ID。新批次会追加镜头，已有内容保留。
- 采用普通 ZIP（存储或 Deflate），UTF-8 文件名，不加密，不分卷。每个文件最多 64 MiB，清单最多 2 MiB，解压后总量最多 512 MiB，最多 4096 个条目。超过限制时按连续镜头拆包并分别编号。

## 云端打包与自检

在含 storyboard.json 和 images 的目录运行以下 Python 3 脚本。脚本检查清单引用并生成可导入的压缩包。

```python
from pathlib import Path
import json
from zipfile import ZipFile, ZIP_DEFLATED

manifest = Path("storyboard.json")
data = json.loads(manifest.read_text(encoding="utf-8"))
assert data["format"] == "lishun-cloud/1" and data["shots"]
paths = {
    p for shot in data["shots"] for cell in shot["cells"]
    for p in cell.get("images", [])
}
for p in paths:
    assert p.startswith("images/") and ".." not in Path(p).parts
    assert Path(p).is_file(), p
with ZipFile("云端分镜.zip", "w", ZIP_DEFLATED) as out:
    out.write(manifest, "storyboard.json")
    for p in sorted(paths):
        out.write(p, p)
with ZipFile("云端分镜.zip") as out:
    assert out.testzip() is None
```

本地接收时，在目标项目打开“使用说明 → 全部说明 → AI 整理 → 导入交付文件”，选择“导入云端分镜 ZIP”，核对分配结果后确认整批导入。已有同名栏目按名称匹配，缺少的栏目自动创建。新建空表复用第一行，有内容的表追加镜头。

