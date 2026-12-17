# dsy4567 的小站

![浅色主题 / 深色主题](img/readme-cover.webp)

一个 90% 自己造轮子做的个人网站

## 📁 目录结构

```text
.
├── 404.html                    # 404 页面
├── blog.html                   # 博客列表页
├── favicon.ico                 # 网站图标
├── friends.html                # 友链页
├── index.html                  # 首页
├── LICENSE.CC-BY-NC-SA-4.0.txt # CC BY-NC-SA 4.0 许可证全文
├── LICENSE.md                  # 许可证说明
├── LICENSE.MIT.txt             # MIT 许可证全文
├── README.md                   # 项目说明
├── robots.txt                  # 爬虫规则
├── rss.xml                     # RSS 订阅源
├── sitemap.xml                 # 站点地图
├── sw.js                       # Service Worker（仅清理旧缓存，注册已停用）
├── .prettierignore             # Prettier 忽略配置
├── .gitignore                  # Git 忽略配置
├── eslint.config.cjs           # ESLint 配置
├── jsconfig.json               # JS/TS 智能提示配置
├── package.json                # npm 包信息与脚本
├── pnpm-lock.yaml              # pnpm 依赖锁定文件
├── vercel.json                 # Vercel 配置
├── _vercel/                    # Vercel 自动生成的资源（弃用）
├── api/                        # Vercel Serverless 函数
├── blog/*/                     # 博客文章
    ├── article.css             # 文章样式
    ├── article.js              # 文章交互脚本
    ├── index.md                # markdown 源文件
    ├── article.json            # json 元数据
    ├── index.html              # 构建产物
├── css/                        # 样式表
    ├── global-fp.css           # 首屏样式表
    ├── global-nfp.css          # 非首屏样式表
    ├── hl.min.css              # 代码高亮样式
    ├── katex.min.css           # KaTeX 样式（构建时自动同步，勿手改）
├── font/                       # KaTeX 字体（构建时自动同步，勿手改）
├── img/                        # 图片资源
├── js/                         # js脚本
    ├── lib/                    # 第三方库与共用库
        ├── highlight.min.js    # 代码高亮（第三方）
        ├── katex.min.js        # KaTeX 渲染器（构建时自动同步，勿手改）
        ├── lrc-parser.js       # 自研的 LRC 歌词解析器
        ├── marked-math.js      # 自研的 marked LaTeX 数学扩展（构建与浏览器共用）
        ├── marked.min.js       # Markdown 解析（第三方）
        ├── purify.min.js       # HTML 净化（第三方）
    ├── main.js                 # 核心脚本（子模块加载、动态换页、域名迁移、SW 注销等）
    ├── global.js               # 工具函数和变量（DOM 快捷方式、延迟执行、主题与图标渲染等）
    ├── doc-start.js            # 文档开头初始化脚本（主题、事件状态）
    ├── home.js                 # 首页脚本（最近在听）
    ├── blog.js                 # 博客页
    ├── friends.js              # 友链页
    ├── purify-comments.js      # 净化博客评论区 HTML
    ├── analytics.js            # 第三方统计
    ├── ncm.js                  # 网易云音乐组件
    ├── index.d.ts              # 类型定义
├── json/                       # JSON 数据
├── tools/                      # 构建/开发脚本
└── .github/workflows/          # GitHub Actions 工作流
```

> Note: 未提及的文件不是网站的一部分, 它们曾因为无处安放而存储于此

## 🔨 功能和特色

- 坚持非遗古法设计，拒绝 AI 味
- 基本内容不依赖 JavaScript
- 对 IE /老旧 Chrome 有着高达 -114514% 的兼容性
- 网易云音乐
- 博客(预构建 + 交互脚本 + GitHub Issues 评论)
- 多种主题色
- RSS 订阅
- 一丢丢无障碍适配

## 🍱 第三方库/接口/资源

- [ByteDance IconPark](https://github.com/bytedance/IconPark)
- <https://api.github.com>
- [NeteaseCloudMusicApiEnhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced)
- [自托管一言接口](api/hitokoto.js)
- [js/lib/*.min.js](js/lib/)
- 默认封面图
    - [BV1RiNN6DELj/《束花线》 封面](https://bilibili.com/video/BV1RiNN6DELj)
    - [Pixiv ID 63936697](https://www.pixiv.net/artworks/63936697)
    - [Pixiv ID 95681846](https://www.pixiv.net/artworks/95681846)
    - [Pixiv ID 90904448](https://www.pixiv.net/artworks/90904448)

## ⚖️ 许可证

MIT & CC BY-NC-SA 4.0

欢迎在遵守许可证的前提下使用/贡献代码 🎉

> 修改代码时必须保留页脚最后一行的仓库链接和原作者信息, 以及代码顶部的版权信息,
> 可以添加修改后代码的仓库链接及作者信息
>
> ```html
> Powered by <a href="https://github.com/dsy4567/dsy4567.github.io">dsy4567/dsy4567.github.io</a>
> ```
>
> ```js
> /* Copyright (c) 2022-2026 dsy4567, view license at <https://github.com/dsy4567/dsy4567.github.io/blob/main/LICENSE.md> */
> ```
