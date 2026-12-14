# 词芽 · 单词复习站

一个纯静态的英语单词复习网站，无需后端，直接部署到 GitHub Pages、Gitee Pages 或任意静态托管服务。

## 功能

- 内置四级 4544 词、六级 3991 词，可搜索和浏览。
- 单词卡：支持四级、六级、我的单词、今日计划四种来源，翻卡记忆、朗读、标记已掌握。
- 每日计划：按日期从词库或自定义单词生成计划，勾选掌握进度。
- 小测：支持今日计划、四级模拟、六级模拟、我的单词四种题源。
- 三种题型自由选择：
  - 给中文，填英文
  - 给首字母，填英文
  - 给英文，填中文
- 自定义单词：单个新增、批量录入、四六级词库自动补中文释义、词库外手动补释义、编辑、删除、搜索、导出/导入 JSON。
- 学习记录、计划、自定义单词均保存在浏览器 `localStorage` 中。

## 本地运行

在项目目录执行：

```bash
python -m http.server 4173
```

然后打开 <http://localhost:4173>。

> 不建议直接双击 `index.html` 打开，部分浏览器会限制本地脚本加载。

## 部署到 Gitee Pages

1. 将本项目上传到 Gitee 仓库。
2. 进入仓库的「服务」→「Gitee Pages」。
3. 部署分支选择 `master`（或你的默认分支），部署目录选择根目录 `/`。
4. 点击启动/更新，稍后用生成的链接访问。

GitHub Pages 的部署方式相同：仓库 Settings → Pages → Deploy from a branch。

## 数据说明

内置词库来自 [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary)，遵循 BSD-3-Clause 许可证。上游许可证全文见 `upstream-license.txt`。原词库经过精简，仅保留单词、词性和中文释义，以减小页面体积。
