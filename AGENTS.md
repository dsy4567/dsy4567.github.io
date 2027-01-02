> Warning: 除了避坑指南，此文件其他部分未经授权不得修改。

## 项目描述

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
├── todo.txt                    # 待办事项 (不入库)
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
    ├── main.js                 # 核心脚本（子模块加载、动态换页、非关键模块调度）
    ├── main/                   # main.js 拆出的非关键模块（「关键任务完成」之后加载，recaptcha 按需加载）
        ├── theme.js            # 主题（颜色计算、快照读写、主题切换控件）
        ├── interactions.js     # 全局交互（侧边栏、左栏、导航栏高亮、图片/代码复制等）
        ├── footer-info.js      # 页脚信息（一言、GitHub 个人信息）
        ├── recaptcha.js        # 人机验证卡片（点击电子邮箱/TG 时按需加载）
        ├── domain-migration.js # 域名迁移（仅适用于本仓库主域名）
        ├── cleanup.js          # 旧 localStorage 键清理与 Service Worker 注销
    ├── global.js               # 工具函数和变量（DOM 快捷方式、延迟执行、图标渲染等）
    ├── doc-start.js            # 文档开头初始化脚本（应用预计算的主题快照、事件状态）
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

> Note: 未提及的文件不是网站的一部分, 它们曾因为无处安放而存储于此。

## 编码规范

### `_global` 对象

`_global` 是 `js/global.js` 中的全局模块注册表（[global.js](js/global.js)）。

背景：`global.js` 以经典脚本加载，顶层声明天然全局；`main.js`、`blog.js`、`ncm.js` 等是 ES 模块，顶层声明互相隔离，且子模块由 `main.js` 动态 `import()` 加载，彼此没有静态 import 通道。

1. 用途
    - 跨模块调用：子模块通过 `_global["foo.js"]().bar(arg)` 调用 foo.js 的函数
    - 控制台调试：ES 模块顶层变量在 DevTools 控制台不可见，通过 `_global["foo.js"]()` 可查看模块私有变量
    - 注意区分：`global.js` 顶层声明的函数（如 `渲染图标`）本身就对所有页面和子模块可见，直接调用即可，不要绕道 `_global` 间接访问

2. 注册规范
    - 各模块在自身末尾以工厂函数注册：`_global["<文件名>"] = () => ({ 变量, 函数 })`
    - 必须使用工厂函数而非一次性对象：模块级变量（如 `路径`、`正在动态加载`）会被重新赋值，每次调用工厂重新求值才能读到当前值，一次性导出只是注册时的快照
    - key 与文件名一致（如 `"main.js"`、`"blog.js"`），重命名文件时必须同步修改
    - `_global` 是只读句柄：只用于读取和调用，外部不应通过它修改变量值

3. 时序保证
    - 各页面子模块的加载由 `main.js` 全权负责（`加载清单` + 动态 `import()`）
    - 子模块内 `main` 入口函数调用 `_global["main.js"]()` 不会失败
    - 如需绕过 main.js 直接加载子模块，应该谨慎使用 `_global` 对象，因为此时上述时序保证失效
        - `global.js` 顶层声明的函数（如 `渲染图标`）不受此限制：`global.js` 是 `defer` 经典脚本，先于所有模块脚本执行，子模块可直接调用
        - 示例：`blog.html` 为尽快渲染文章内容，绕过 `main.js` 直接以 `<script src="/js/blog.js" type="module" defer></script>` 加载 `blog.js`，并在模块顶层自调 `_main()`。此时模块求值可能早于 `main.js` 注册 `_global["main.js"]`（`main.js` 同为 defer 脚本，注册发生在其模块求值时），跨模块调用必须写成可选调用，接受降级而非抛错：

            ```javascript
            // blog.js: 用 ?.() 防御性调用, main.js 未注册时静默跳过, 不会抛错
            _global["main.js"]?.()?.动态加载(a);

            // 反例: 模块求值早于 main.js 注册时会直接抛出 TypeError
            // _global["main.js"]().动态加载(a);
            ```

### 浏览器兼容基线

分为三级，按「必须可用」、「完美体验」、「极致体验」区分：

- 最低支持 Chrome 86（360 极速浏览器 13.0 的内核版本）：核心功能必须可用，允许样式降级
- Chrome 109（Windows 7 可用的最后一个 Chromium 大版本）及以上：全部功能完美
- 最新 Chrome 版本：在不新增实质性功能、保证兼容性的前提下，通过渐进式增强提供极致体验
- JavaScript 语法基线为 ES2021（与 `jsconfig.json` 的 `lib` 一致），Chrome 86 已完整支持

Chrome 86 可放心使用：自定义属性、`calc()`、`min()` / `max()` / `clamp()`、`hsl()` / `rgb()` / `rgba()` 逗号语法、`#rrggbbaa` 十六进制透明度、`color-scheme`、`prefers-color-scheme`、`@property`、`:focus-visible`、单一复合选择器的 `:not()`、`@supports selector()`、`Mark` / `MarkText` 系统色

Chrome 86 不支持，且**不得与旧特性写进同一个逗号选择器列表**（列表中有任一无效选择器则整条规则被忽略）：
`:has()`（105+）、`:is()` / `:where()`（88+）、`:not()` 的选择器列表形式（88+）

- 既要保留新特性、又要在 86 上不失效时：把原规则原样包进 `@supports selector(...)` 正向守卫，紧随其后写一份 `@supports not selector(...)` 兜底副本（如 `:has(*:focus-visible)` → `:focus-within`，`body:has(...)` 前缀选择器只能丢弃）
- JS 侧写选择器前必须运行时能力检测（如 `CSS.supports("selector(:has(*))")`），否则 `matches` / `querySelector` 在 86 上抛 `SyntaxError`
- 属性/声明级的新特性（87+ 的含线宽 `text-decoration` 简写、`text-underline-offset`、`scrollbar-gutter` 等）不影响同规则的其他声明，86 只忽略该行，无等价物时可直接保留

CSS 禁止使用（均为 Chrome 111+ 至 123+ 特性）：`color-mix()`、`oklch()` / `oklab()`、相对颜色语法（如 `hsl(from var(--x) ...)`）、`light-dark()`、CSS 嵌套
- 颜色需要「按明暗选方向」的逻辑（叠层色、选区色、`color-scheme`、代码高亮主题等）一律由 JS 在写入主题变量时计算好，CSS 只做与方向无关的派生，不得依赖上述禁用特性

#### 例外

- 如果可接受功能降级并做好兼容性测试，则允许有限使用新特性（仅限装饰性样式）
- JavaScript 可通过实现简单 polyfill，有限使用新特性

### 变量名

> Note: 本准则仅适用于 `js/*` `css/*` `**/*.html` 内的 JavaScript/TypeScript 标识符、HTML class/id 等。

编写代码时必须严格遵守以下命名规范，除非触发第 2 条例外，否则必须使用中文命名。

1. 默认优先使用中文命名
    - 变量、函数、参数、常量、类名、接口名、属性名等，一律优先使用中文。
    - 命名应清晰表达含义，例如：用户列表、获取用户信息、计算平均分。
    - 中文命名可包含数字，但不能以数字开头。
    - 所有命名以可读性为最高优先级。

2. 允许使用英文驼峰命名的例外情况
   仅在以下场景才允许使用英文驼峰：
    - 文件内大多数命名已经使用英语
    - 国际通用技术缩写或协议词：id、url、uri、json、xml、http、https、api、sql、dom、html、css 等，可单独或与中文组合使用
    - 与第三方接口、库、数据库字段完全一致时，为保持一致可使用英文驼峰，如 responseData、createdAt、userName。
    - 目标语言或运行环境不支持中文标识符时，全部使用英文驼峰。

3. 英文驼峰命名规则
    - 变量、函数、参数、属性：小驼峰，如 getUserList、apiBaseUrl。
    - 类、构造函数、组件、接口：大驼峰，如 UserService、OrderDetail。
    - 常量：可使用 UPPER_SNAKE_CASE，如 MAX_RETRY_COUNT；也允许中文全大写，如 最大重试次数。

4. 禁止事项
    - 禁止使用拼音、拼音缩写或中英混用：如 shuJu、yongHuList、用户Info。
    - 禁止无意义命名：如 a、b、temp1、data2、foo。
    - 禁止同一含义在代码库内中英文混用，例如同时出现 用户列表 和 userList 表示同一概念。

5. 注释与文档
    - 注释、文档字符串、提交说明等一律使用中文。
    - 若变量使用英文驼峰，必要时应通过中文注释说明含义。

示例（JavaScript/TypeScript）：

```javascript
// 推荐
const 用户列表 = await 获取用户列表();

function 计算平均分(分数数组) {
	const 总分 = 分数数组.reduce((累加, 当前) => 累加 + 当前, 0);
	return 总分 / 分数数组.length;
}

// 外部接口字段保持一致，允许英文驼峰
const { userId, createdAt } = 响应数据;

// 不推荐
const shuJu = [];
function get用户() {}
const a1 = 计算();
```

## Agents 行为约束

### Git 提交规范

- 提交信息格式参考如下：

    ```text
    <符合 gitmoji 规范的 emoji 字符> <简要描述>

    - <对更改的详细说明>
    - ...
    ```

    - emoji 和简要描述间隔一个空格
    - 如果更改非常简单，允许不编写详细说明
    - 如果选择编写详细说明，注意包含空行和 markdown 无序列表
    - 使用简体中文

### 全局工具函数

- 本项目频繁使用 `js/global.js` 中的工具函数，任务涉及 `js/` 下的文件时，应当首先读取 `js/global.js`。

### 执行构建脚本

未经允许，不得运行构建命令。
任务涉及修改 `blog.html`、`build.js`、`blog/` 下的文件时（修改其他文件不涉及构建），可在完成任务后询问用户是否需要运行。

### 编辑 html 文件

`blog/` 下的 html 文件由构建脚本，基于 `blog.html` 模板自动生成，仅可用于参考渲染效果，不得直接编辑。

没有明确授权，仅可查看和编辑 `目录结构` 部分列出的 html 文件。

`目录结构` 部分未列出的 html 文件不依赖本项目的任何代码，也不需要编辑。

## 避坑指南

> Note: 允许随时编辑`AGENTS.md`文件的此部分，以完善避坑指南。

### 页面子模块：不要在 `main()` 外随便执行函数

**场景**：在页面子模块（`home.js`、`blog.js`、`friends.js` 等）的模块顶层直接执行任务注册、DOM 操作、fetch 等有副作用的逻辑，而不是放进 `main()`。

**现象**：

- 首次进入页面看似正常，但经动态加载换页再回到该页时模块行为异常——正文（`main .右`）已被整体重建，而模块顶层的逻辑只在 import 时执行过一次，不会重跑。
- 模块求值时机早于 `main()`，顶层直接操作页面元素可能拿到 null 或踩到未就绪的全局状态，问题偶发、难复现。
- 若顶层注册过延迟任务、`main()` 里又注册一次，会重复执行。

**根本原因**：`main.js` 通过 `加载清单` + 动态 `import()` 加载子模块，模块求值只发生一次；而 `main()` 在每次进入页面（含动态加载换页）时都会被重新调用，且换页会重建正文。模块顶层代码的生命周期是「整个会话一次」，`main()` 的生命周期是「每次进入页面一次」，二者不匹配。

**错误示例**：

```javascript
// home.js 模块顶层直接注册延迟任务
延迟执行("关键任务完成", 获取并渲染最近在听, 3);

export function main() {
	// 只处理滚动等每次进入页面都要做的事
}
```

**正确做法**：

```javascript
let 已注册排行加载 = false; // main() 会被反复调用，延迟任务只在首次 main() 注册一次

export function main() {
	if (!已注册排行加载) {
		已注册排行加载 = true;
		延迟执行("关键任务完成", 获取并渲染最近在听, 3);
	}
	// 每次进入页面都要执行的逻辑（如用缓存重渲染）直接放在这里
	渲染最近在听();
}
```

例外：

- 幂等的静态资源预载（如 `blog.js` 顶部的 `添加脚本` / `添加样式`）允许放在模块顶层。

### 正文迟到写入：不要用换页计数器判断正文是否已就绪

**场景**：需要缓存或监听正文（`main > .右`）内的元素（标题列表、锚点、目录等），于是拿 `动态加载自增计数器`（每次 `动态加载` 换页时自增）当缓存失效的依据。

**现象**：

- 直接刷新看似正常，经动态加载换页到文章页时正文里明明有标题，高亮却迟迟不生效，或干脆一直不生效。
- 表现随刷新时机漂移：是否踩中取决于「缓存失效后」到「正文真正写入」之间有没有发生过滚动、鼠标移动等触发读取的操作，偶发、难复现。

**根本原因**：计数器只能表示「换页动作发生过」，不能表示「正文已写入」。正文常常由子模块异步写入：

- `blog.js` 的 `渲染文章()` 先 `await fetch(文章.url)`、再 `marked.parse`，很久之后才用 `gd("正在加载文章提示")?.replaceWith(sect)` 把正文替换进 `main > .右`；
- `blog.js` 的 `渲染文章列表()`、评论区、以及 `home.js` 等也都在异步追加（如 `右.append(sect)`）。

于是时序变成：换页 → 计数器自增 → 此时正文还是「正在加载文章提示」占位符 → 期间一次滚动/鼠标移动就按空正文把列表缓存下来，且代次已经匹配 → 正文随后写入 → 计数器不再变化，缓存**永久过期**。

**错误示例**：

```javascript
// 以换页计数器为代次：计数器不再变化，缓存就永远不会失效
const 取标题元素列表 = () => {
	if (标题列表代次 === 动态加载自增计数器) return 标题元素列表;
	标题列表代次 = 动态加载自增计数器;
	标题元素列表 = Array.from(
		qs("main > .右", true)?.querySelectorAll("h1, h2, h3") || []
	);
	return 标题元素列表;
};
```

**正确做法**：改为观察正文自身的子节点变化，与写入方、写入时机解耦（`main.js` 的标题高亮即如此实现）：

```javascript
const 正文元素 = qs("main > .右", true);
if (正文元素)
	new MutationObserver(() => {
		标题列表有效 = false; // 失效只是一个布尔标志，重新查询按需推迟到帧回调
		排队更新(); // 补一次更新：正文刚写入时用户未必会滚动或移动鼠标
		// 正文元素本身不随换页替换（动态换页只替换其 innerHTML），故可长期观察
	}).observe(正文元素, { childList: true, subtree: true });
```

要点：

- 失效只置布尔标志，真正的 `querySelectorAll` 推迟到 `requestAnimationFrame` 里按需执行，天然完成防抖/节流，无需再加定时器。
- 观察 `childList`（+ `subtree`）即可，**不要**带上 `attributes`：否则自己增删的高亮类名会反过来触发观察器。
- 失效时不要顺手把旧元素引用置空：正文可能是局部追加而非整体替换（如评论区 `右.append`），旧高亮节点仍在文档中，保留引用才能把残留在它身上的类名摘掉。

例外：

- 若某个模块的写入与换页一一对应（换页时同步替换、之后不再有异步写入），用计数器判断仍然成立。

### 新控件不要使用 id，只允许 class

**规则**：为减少潜在冲突（id 全局唯一、重复 id 会导致选择器与锚点行为不可预期），从现在开始，新增控件一律不使用 `id`，只允许使用 `class` 选择器定位。

**例外**：

- 需要通过 URL hash 定位的元素（如文章标题锚点、跳转目标）仍然可以使用 `id`。

**存量处理**：

- 已有的带 `id` 控件不作强制清理；当任务需要修改这类控件时，先提醒用户该控件可以重构为 `class`，由用户决定是否顺带重构，不要擅自改名。

### global-fp.css 只写最低限度的注释

**场景**：给 `css/global-fp.css` 新增或修改规则时，习惯为每条规则补一行说明「这是什么」的注释（如 `/* 独占一行并靠右 */`、`/* 标签靠左、时间靠右 */`）。

**原因**：

- `global-fp.css` 是阻塞首屏渲染的关键样式表，且当前源码直接部署、不做构建压缩，注释会原样计入首屏下载体积（gzip 前）并增加维护同步成本。
- 选择器与声明本身已经很直观时，注释只是复述代码，属于冗余；改动样式后若忘了同步注释，还会产生误导。

**规则**：`global-fp.css` 只写最低限度的注释，**能一眼看出来干什么的就不要写注释**。

- 不写：复述选择器或声明含义的「是什么」注释，包括简单的 `display` / `margin` / 颜色 / 间距 / 圆角等视觉描述。
- 保留（只写「为什么」，一句话说清即可）：
    - 浏览器兼容性取舍或兜底原因（如某选择器在 Chrome 86 整条失效需降级）。
    - 跨文件或 JS/CSS 必须同步的硬编码数值（如 `/* 此数值同时存在于 global-nfp.css */`）。
    - 非显而易见的 hack 或防坑原因（如 `pointer-events: none` 是为了防止伪元素成为悬停区来回抖动、某个负 margin 的具体来源）。
    - 优先级覆盖的非直觉原因（如为什么要专门提高特异性去覆盖通用 `a:hover`）；仅写「盖过下划线」这类看选择器就能推断的说明则省略。
- 小节标题 `/* ==================== xxx ==================== */` 仅用于大区块分隔，不为单条或两三条简单规则单独加标题。

**对比示例**：

```css
/* 不推荐：纯复述代码，一眼就能看出 */
/* 博客列表「阅读更多」：独占一行并靠右 */
.博客列表项 > .阅读更多链接 {
	display: flex;
	width: fit-content;
	margin-left: auto;
}

/* 推荐：不写多余注释，直接用代码表达 */
.博客列表项 > .阅读更多链接 {
	display: flex;
	width: fit-content;
	margin-left: auto;
}

/* 推荐保留：解释了不写就会改错的非直觉原因 */
.示例链接::after {
	pointer-events: none; /* 否则箭头自己成为悬停区，位移时来回抖动 */
}
```

## 参考资源

[网易云api文档](node_modules/@neteasecloudmusicapienhanced/api/public/docs/home.md)
[Gitmoji 规范](/.trae/rules/git-commit-message.md)
