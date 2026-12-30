# 给 AI 的说明 · 格子视频

这个文件由「理顺分镜」自动更新，写的是项目当前的状态。请不要修改它。

## 你要做的事

1. 按下面的「交付约定」生成这一轮的内容。
2. 在本文件夹的 `AI交付/` 里新建一个子文件夹（建议直接用 batchId 作文件夹名），放进 `分镜导入.json` 和它引用的图片。
3. 交付前在本文件夹下运行自检，有错就改到通过为止：

       node "lishun.mjs" check . "AI交付/round-01"

4. 自检通过后，整张新表请提示用户在「分镜表」点「刷新分镜」。局部修改请提示用户在「分镜表」点「核对交付」。

（`lishun.mjs` 在理顺分镜的程序文件夹里，和 `index.html` 放在一起，需要 Node 18 或更新版本。）

## 不要做的事

- 不要修改 `分镜项目.json`、`assets/`、`videos/`，也不要改动 `AI交付/` 里已有的其他批次。只有软件可以写项目文件。
- 不要复用 batchId。已用过：无。这一批建议用：round-01。
- 已定稿（locked 为 true）的格子不会被改动，不用为它们生成内容。
- 批次文件夹里出现 `已忽略.txt`，表示用户没有采用这一批。要重交请用新的 batchId 另建文件夹。

## 整理一张新的分镜总表

整理总表、另开一版时用下方格式。保留 newBoard，自行按原材料设定 columns，id 唯一，图片列标 visual 为 true。镜号列自动建立。用 newShots 按顺序列出全部镜头，updates 只填这些镜头和新栏目的 ID。不要把示例文字或图片当成素材，没给图就省略 images。图片放在该批 images 子目录。先写完所有图片，最后写清单。表名重复时会自动编号。

{
  "format": "lishun-ai/1",
  "projectId": "02ca9ec3-e150-4074-abb6-2bbae60cfc96",
  "batchId": "round-01",
  "newBoard": {
    "name": "整理版",
    "columns": [
      {
        "id": "A",
        "name": "画面",
        "visual": true
      },
      {
        "id": "B",
        "name": "旁白"
      }
    ]
  },
  "newShots": [
    {
      "id": "S1",
      "name": "镜01"
    }
  ],
  "updates": [
    {
      "shot": "S1",
      "column": "A",
      "text": "全景，船驶出港口。",
      "images": [
        "images/01.jpg"
      ]
    },
    {
      "shot": "S1",
      "column": "B",
      "text": "第一班船出发了。"
    }
  ]
}

## 修改当前分镜表的交付约定

只有用户明确要更新当前表时才使用下面的局部修改格式，不加 newBoard。下面的项目内容仅供参考。

请按理顺分镜 v1 格式交付这轮分镜修改。返回可直接粘贴的 JSON，或将 JSON 命名为“分镜导入.json”，与实际生成的图片放在同一交付文件夹。只提交本轮涉及的格子。

每批用新的 batchId，原批重试沿用原 ID。projectId 原样保留。用 shot 和 column 的固定 ID 分配。新增镜头先在 newShots 声明唯一 id 和 name。ID 使用英文字母、数字、下划线或短横线。每格只写一条 update。

text 可省略，提供时替换该格文字，空字符串表示清空。images 可省略，其顺序即候选顺序。填写实际随包交付的文件相对路径，以 / 分隔；粘贴 JSON 并多选散图时只填文件名。纯文字任务省略 images。定稿格会跳过。

当前项目

{
  "project": "格子视频",
  "columns": [
    {
      "id": "SHOT",
      "name": "镜号"
    },
    {
      "id": "C001",
      "name": "画面描述"
    },
    {
      "id": "C002",
      "name": "分镜图"
    },
    {
      "id": "C003",
      "name": "视频"
    },
    {
      "id": "C004",
      "name": "备注"
    }
  ],
  "shots": [
    {
      "id": "S001",
      "name": "镜01",
      "cells": [
        {
          "column": "SHOT",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C001",
          "text": "灯塔全景。",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C002",
          "text": "",
          "locked": false,
          "candidates": [
            "6.jpg"
          ],
          "selected": "6.jpg"
        },
        {
          "column": "C003",
          "text": "",
          "locked": false,
          "candidates": [
            "测试视频.jpg"
          ],
          "selected": "测试视频.jpg"
        },
        {
          "column": "C004",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        }
      ]
    },
    {
      "id": "S002",
      "name": "镜02",
      "cells": [
        {
          "column": "SHOT",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C001",
          "text": "小船靠近礁石。",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C002",
          "text": "",
          "locked": false,
          "candidates": [
            "02.jpg"
          ],
          "selected": "02.jpg"
        },
        {
          "column": "C003",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C004",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        }
      ]
    },
    {
      "id": "S003",
      "name": "镜03",
      "cells": [
        {
          "column": "SHOT",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C001",
          "text": "灯塔顶部。",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C002",
          "text": "",
          "locked": false,
          "candidates": [
            "03.jpg"
          ],
          "selected": "03.jpg"
        },
        {
          "column": "C003",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C004",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        }
      ]
    },
    {
      "id": "S004",
      "name": "镜04",
      "cells": [
        {
          "column": "SHOT",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C001",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C002",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C003",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        },
        {
          "column": "C004",
          "text": "",
          "locked": false,
          "candidates": [],
          "selected": null
        }
      ]
    }
  ]
}

格式示例（按任务替换内容）

{
  "format": "lishun-ai/1",
  "projectId": "02ca9ec3-e150-4074-abb6-2bbae60cfc96",
  "batchId": "round-01",
  "newShots": [],
  "updates": [
    {
      "shot": "S001",
      "column": "C002",
      "text": "画面说明",
      "images": [
        "images/候选图.png"
      ]
    }
  ]
}
