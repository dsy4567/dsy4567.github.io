/* Copyright (c) 2026 dsy4567, view license at <https://github.com/dsy4567/dsy4567.github.io/blob/main/LICENSE.md> */
// @ts-check

const cheerio = require("cheerio");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const jsonfile = require("jsonfile");
const { marked } = require("marked");
const katex = require("katex");
const { 注册数学扩展, 渲染KaTeX公式 } = require("../js/lib/marked-math.js");
const { 优化博文图片 } = require("./optimize-images.js");
const { 是否保留文章 } = require("./reserved-articles.js");

// 与浏览器端共用同一份公式语法规则；构建期直接产出静态公式 HTML，文章页无需再加载 KaTeX
注册数学扩展(marked, {
	渲染公式: (tex, 是否块级) => 渲染KaTeX公式(katex, tex, 是否块级),
});

const projectRoot = path.resolve(__dirname, "../");

// ==================== 配置 ====================

/**
 * 全局构建配置（路径均相对于项目根目录）
 */
const CONFIG = {
	// 面子工程：对外展示、SEO、社交分享
	primaryDomain: "dsy4567.icu",
	// 兜底工程：GitHub Pages 保险
	fallbackDomain: "dsy4567.github.io",

	blogDir: "./blog",
	templatePath: "./blog.html",
	outputJsonPath: "./json/blog.json",
	rssPath: "./rss.xml",
	sitemapPath: "./sitemap.xml",
	blogIndexPath: "./blog/index.html",
	ncmPlaylistId: 9123680760,
	ncmOutputPath: "./json/ncm.json",
	// 博文内嵌小组件（<x-163music>）的歌曲缓存：内容为歌单数组，构建时命中缓存可省去重复请求
	ncmSongCachePath: "./tools/ncm-song-cache.json",
	fileStatesPath: "./tools/file-states.json",
	// 需追踪内容 hash 与「内容修改时间」的静态页面（相对项目根目录）
	staticTrackedFiles: ["index.html", "blog.html", "friends.html"],
	// 顶部大图基线图：HTML 里写死的兜底层（优先级见 js/global.js 的 顶部大图优先级）
	// 只有顶部大图能用 avif：它是 <img>，加载失败可由 js/global.js 按 data-回退src 换用备用图；
	// og:image、列表封面等其余场景拿不到该回退（爬虫与社交平台的 avif 支持不可靠），必须继续用 webp
	baselineCoverPath: "/img/bg.avif",
	// 基线图备用图：浏览器不支持 avif 时由 js/global.js 换用，写入基线层的 data-回退src
	baselineCoverFallbackPath: "/img/bg.webp",
	/** 无封面文章的默认封面池：以文章 id 为种子稳定挑选（需与 [/js/blog.js](../js/blog.js) 的 博客默认封面 保持同步） */
	defaultCovers: [
		"https://qwq.dsy4567.icu/files-2/63936697_p0.webp",
		"/img/bg.webp",
		"https://qwq.dsy4567.icu/files-2/95681846.webp",
		"https://qwq.dsy4567.icu/files-2/90904448_p0.webp",
	],
	timezone: "Asia/Shanghai",
	githubUserName: "dsy4567",
	githubRepo: "dsy4567/dsy4567.github.io",
	defaultTitle: "dsy4567 的小站",
	defaultBlogDesc: "dsy4567 的博客 - 记录 dsy4567 的折腾经验、技术分享、编程笔记",
	// KaTeX 静态资源：构建时从 node_modules 同步到站点，避免手动拷贝与版本漂移
	katexDistPath: "./node_modules/katex/dist",
	katexScriptPath: "./js/lib/katex.min.js",
	katexStylesheetPath: "./css/katex.min.css",
	// 字体放在站点根目录：katex.min.css 里的 url(fonts/…) 会在同步时改写为 /font/…
	katexFontDir: "./font",
};

// ncm.json 在 file-states 中的键（统一为不含 "./" 前缀的相对路径）
const ncmStateKey = path.posix.normalize(CONFIG.ncmOutputPath);

// 顶部大图优先级梯度：数值越小越优先，需与 js/global.js 的 顶部大图优先级 保持同步
const 顶部大图优先级 = {
	/** 文章自带的封面 */
	文章封面: 100,
	/** 无封面文章随机挑出的默认封面 */
	文章随机封面: 1001,
	/** 基线图，始终兜底 */
	基线: 9999,
};

// ==================== 类型定义 ====================

/**
 * 文章元数据（article.json 原始字段 + 构建时补全的字段）
 * @typedef {object} 文章元数据
 * @property {string} id - 文章目录名，同时作为 URL 标识
 * @property {string} title - 文章标题（取自 Markdown 首个 h1）
 * @property {string} desc - 描述 Markdown 原文（`<!-- more -->` 之前的内容）
 * @property {string} desc_text - 描述纯文本（去除 HTML 标签后）
 * @property {Date|string} date - 发表时间
 * @property {Date|string} updated - 更新时间
 * @property {string} [cover] - 封面图 URL
 * @property {string} [_originalCover] - 原始封面图 URL
 * @property {string|null} issue - 关联的 GitHub Issue 链接，无则为 null
 * @property {string[]} tags - 标签列表
 * @property {string} [url] - 外链文章地址（存在时页面仅显示加载提示）
 * @property {string[]} [scripts] - 文章级交互脚本（构建期规范化为站点绝对路径）
 * @property {string[]} [styles] - 文章级交互样式（构建期规范化为站点绝对路径）
 * @property {string} [html] - 渲染后的文章 HTML（仅存在于聚合数据中，输出 JSON 时剔除）
 */

/**
 * 博文内嵌小组件展示的歌曲结构（字段与 js/ncm.js 的 歌单 保持一致，ncm.js 会直接并入歌单使用）
 * @typedef {object} 歌单
 * @property {string} 完整歌名 - 「歌手 - 歌名」，用于 title 与提示
 * @property {string} 歌名
 * @property {string} 歌手 - 多个歌手以 " / " 连接
 * @property {string} 专辑
 * @property {string} 封面 - 封面图 URL
 * @property {number} mv - mv id，0 表示无 mv
 * @property {number} id - 音乐 id
 */

/**
 * 单篇文章的构建结果
 * @typedef {object} 构建结果
 * @property {文章元数据} meta - 补全后的文章元数据
 * @property {string} processedHtml - 处理后的文章 HTML
 * @property {boolean} 含公式 - 正文是否含公式，供 renderPage 决定是否引入 KaTeX 样式
 * @property {number[]} 歌单ids - 文章内 <x-163music> 引用的歌曲 id（去重且保持出现顺序）
 */

/**
 * 文件状态记录项（file-states.json 单条结构）
 * @typedef {object} 文件状态
 * @property {string} hash - 内容去空白后计算的 SHA-256 十六进制（静态页面取 <main> 元素，blog.html 取 json/blog.json 聚合数据，ncm.json 为歌曲关键元数据）
 * @property {string} updated - 内容修改时间（ISO 8601 + Z 后缀，UTC）
 * @property {string} [resourcesHash] - 文章声明的交互脚本与样式的内容 hash（仅有交互资源的文章才有）
 */

/**
 * 文件状态表（file-states.json 顶层结构：路径 → 状态）
 * @typedef {Record<string, 文件状态>} 文件状态表
 */

/**
 * 统一域名入口
 * @param {"public"|"infra"} [type="public"] - 域名类型："public" 主域名，"infra" 兜底域名
 * @returns {string} 对应域名
 */
function getDomain(type = "public") {
	if (type === "public") return CONFIG.primaryDomain;
	if (type === "infra") return CONFIG.fallbackDomain;
	return CONFIG.fallbackDomain;
}

// ==================== 工具函数 ====================

/**
 * 转义 HTML 特殊字符（< > & "）
 * @param {string} str - 待转义字符串
 * @returns {string} 转义后的字符串
 */
function escapeHtml(str) {
	/** @type {Record<string, string>} HTML 实体映射表 */
	const map = { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" };
	return str.replace(/[<>&"]/g, c => map[c]);
}

/**
 * 以文章 id 为种子挑选默认封面：同一篇文章始终得到同一张图，不同文章尽量落在不同的图上
 * 与 js/blog.js 的 获取默认封面 保持同步（两边改动需一致）
 * @param {string} 文章id - 文章 id
 * @returns {string} 默认封面地址
 */
function 获取默认封面(文章id) {
	let 哈希 = 0;
	for (let i = 0; i < 文章id.length; i++) 哈希 = (哈希 * 31 + 文章id.charCodeAt(i)) >>> 0;
	return CONFIG.defaultCovers[哈希 % CONFIG.defaultCovers.length];
}

/**
 * 读取博客页面模板
 * @returns {string} 模板 HTML 内容
 */
function loadTemplate() {
	return fs.readFileSync(CONFIG.templatePath, "utf-8");
}

/**
 * 规范化文章声明的交互资源路径：只接受相对文章目录的同源相对路径，
 * 扩展名与磁盘上的文件都必须符合要求，返回站点绝对路径（如 /blog/<id>/article.js）。
 * 校验失败直接抛错：交互资源缺失在浏览器端只会静默失效，构建期报错才能及时暴露
 * @param {string} 文章id - 文章目录名
 * @param {unknown} 列表 - article.json 中的 scripts / styles 字段
 * @param {".js" | ".css"} 扩展名 - 允许的扩展名
 * @param {string} 字段名 - 字段名，用于报错提示
 * @returns {string[]} 规范化后的站点绝对路径（去重且保持声明顺序）
 */
function 规范化交互资源(文章id, 列表, 扩展名, 字段名) {
	if (列表 === undefined) return [];
	if (!Array.isArray(列表)) throw new Error(`${文章id}: ${字段名} 必须是字符串数组`);
	/** @type {string[]} */
	const 结果 = [];
	for (const 原始路径 of 列表) {
		if (typeof 原始路径 !== "string" || !原始路径)
			throw new Error(`${文章id}: ${字段名} 含有无效路径 ${JSON.stringify(原始路径)}`);
		// 绝对路径、协议地址、协议相对地址都不属于「文章目录内的资源」
		if (原始路径.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(原始路径))
			throw new Error(`${文章id}: ${字段名} 只支持相对文章目录的路径，收到 ${原始路径}`);
		const 相对路径 = path.posix.normalize(原始路径);
		if (相对路径.split("/").includes(".."))
			throw new Error(`${文章id}: ${字段名} 不能跳出文章目录，收到 ${原始路径}`);
		if (path.posix.extname(相对路径) !== 扩展名)
			throw new Error(`${文章id}: ${字段名} 只支持 ${扩展名} 文件，收到 ${原始路径}`);
		if (!fs.existsSync(path.join(CONFIG.blogDir, 文章id, 相对路径)))
			throw new Error(`${文章id}: ${字段名} 引用的文件不存在：${原始路径}`);
		const 站点路径 = `/blog/${文章id}/${相对路径}`;
		if (!结果.includes(站点路径)) 结果.push(站点路径);
	}
	return 结果;
}

/**
 * 从图片 alt 文本解析尺寸信息（格式：s:宽x高，如 s:800x600）
 * @param {string} altText - 图片 alt 文本
 * @returns {{ width: number, height: number, cleanAlt: string }|null} 尺寸与清理后的 alt，无匹配时返回 null
 */
function parseImageSize(altText) {
	const match = altText.match(/^s:[0-9]+(?:\.[0-9]+)?x[0-9]+(?:\.[0-9]+)?/i);
	if (!match) return null;
	const [w, h] = match[0].replace("s:", "").split("x").map(Number);
	return { width: w, height: h, cleanAlt: altText.replace(match[0] + " ", "") };
}

/**
 * 处理文章内图片：解析 alt 中的尺寸写入 width/height 属性，并开启懒加载
 * @param {string} html - 文章 HTML
 * @returns {string} 处理后的 HTML
 */
function processArticleImages(html) {
	const $ = cheerio.load(html);
	$("img").each((_, el) => {
		const img = $(el);
		const alt = img.attr("alt") || "";
		const sizeInfo = parseImageSize(alt);
		if (sizeInfo) {
			img.attr("width", String(sizeInfo.width));
			img.attr("height", String(sizeInfo.height));
		}
		// 去掉源文件里的尺寸前缀与跳过压缩标记（n:），渲染出的 alt 不暴露内部语法
		const cleanAlt = (sizeInfo ? sizeInfo.cleanAlt : alt).replace(/^n:\s*/i, "");
		if (cleanAlt !== alt) img.attr("alt", cleanAlt);
		img.attr("loading", "lazy");
	});
	return /** @type {string} */ ($("body").html());
}

/**
 * 处理文章内表格：构建期包进 .表格滚动 容器（幂等），与运行时 js/global.js 的 包裹表格 保持一致，
 * 避免首屏先渲染裸表格、JS 再包裹改变表格高度造成 CLS
 * @param {string} html - 文章 HTML
 * @returns {string} 处理后的 HTML
 */
function processArticleTables(html) {
	const $ = cheerio.load(html);
	$("table").each((_, el) => {
		const table = $(el);
		if (table.parent().hasClass("表格滚动")) return;
		table.wrap('<div class="表格滚动"></div>');
	});
	return /** @type {string} */ ($("body").html());
}

/**
 * 补全文章 HTML 中的站内相对链接：把 href/src 以 / 开头的地址加上站点域名
 * 只处理真正的元素属性，代码块中形如 href="/..." 的示例文本不受影响
 * @param {string} html - 文章 HTML
 * @param {string} 域名 - 站点域名
 * @returns {string} 补全后的 HTML
 */
function 补全相对链接(html, 域名) {
	const $ = cheerio.load(html);
	$("[href^='/'], [src^='/']").each((_, el) => {
		const $el = $(el);
		for (const 属性 of ["href", "src"]) {
			const 值 = $el.attr(属性);
			// 跳过 // 开头的协议相对地址，它本就是绝对地址
			if (值?.startsWith("/") && !值.startsWith("//")) $el.attr(属性, `https://${域名}${值}`);
		}
	});
	return /** @type {string} */ ($("body").html());
}

/**
 * 把渲染结果里的公式节点还原成 TeX 原文。
 * RSS 阅读器没有 KaTeX 的样式与字体，直接给渲染后的 HTML 会显示成乱码，TeX 原文至少人能读懂
 * @param {string} html - 含公式节点的 HTML
 * @returns {string} 公式已还原为 $…$ / $$…$$ 的 HTML
 */
function 数学还原为TeX(html) {
	const $ = cheerio.load(`<body>${html}</body>`);
	$(".数学").each((_, el) => {
		const $el = $(el),
			tex = $el.attr("data-tex") || "";
		$el.replaceWith($el.hasClass("块级") ? `\n$$${tex}$$\n` : `$${tex}$`);
	});
	return /** @type {string} */ ($("body").html());
}

/**
 * 生成文章摘要：去除 h1 与 HTML 标签后的纯文本
 * @param {string} descMarkdown - 描述 Markdown 原文
 * @returns {string} 摘要文本（以 ... 结尾）
 */
function generateSummary(descMarkdown) {
	const html = marked(descMarkdown);
	const $ = cheerio.load(html);
	$("h1").remove();
	// 公式节点同时含 MathML 与视觉 HTML 两份文本，直接取 .text() 会得到重复的乱码，
	// 统一换成 data-tex 里的 TeX 原文
	$(".数学").each((_, el) => {
		const $el = $(el);
		$el.replaceWith($el.attr("data-tex") || "");
	});
	const text = $.text()
		.replace(/\n/g, " ")
		.replace(/(^ | $)/g, "")
		.trim();
	return (text || "此文章无法提供描述") + "...";
}

/**
 * 格式化日期为中文本地时间文本
 * @param {Date|string} date - 日期对象或可被 Date 解析的字符串
 * @returns {string} 格式化后的日期文本
 */
function formatDate(date) {
	return new Date(date).toLocaleString("zh-CN", { timeZone: CONFIG.timezone });
}

/**
 * 替换模板中 BEGIN/END 标记的区块内容
 * @param {string} template - 模板 HTML
 * @param {string} blockName - 区块名（对应 <!-- BEGIN xxx --> 与 <!-- END xxx -->）
 * @param {string} content - 新的区块内容
 * @returns {string} 替换后的模板
 */
function replaceTemplateBlock(template, blockName, content) {
	const regex = new RegExp(`<!-- BEGIN ${blockName} -->.+<!-- END ${blockName} -->`, "s");
	return template.replace(
		regex,
		`<!-- BEGIN ${blockName} -->\n${content}\n\t\t<!-- END ${blockName} -->`
	);
}

/**
 * 计算文件内容 hash：移除所有空白字符后取 SHA-256 十六进制
 * @param {string} content - 文件原文
 * @returns {string} SHA-256 十六进制（小写）
 */
function computeFileHash(content) {
	const stripped = content.replace(/\s/g, "");
	return crypto.createHash("sha256").update(stripped, "utf8").digest("hex");
}

/**
 * 计算静态页面 hash：仅对去除空白的 <main> 元素计算，找不到时回退到整个文件
 * （哈希应反映主要内容的变化，页头页脚、脚本等外围改动不应触发内容更新）
 * @param {string} content - 页面 HTML 原文
 * @returns {string} SHA-256 十六进制（小写）
 */
function computeStaticPageHash(content) {
	const match = content.match(/<main[^>]*>[\s\S]*?<\/main>/i);
	return computeFileHash(match ? match[0] : content);
}

/**
 * 计算 blog.html 的内容 hash：读取 json/blog.json，先 parse 再 stringify 以忽略格式差异，
 * 最后对序列化结果计算 hash（博客页主要内容由客户端根据聚合数据渲染，聚合数据变化才算内容变化）
 * @returns {string|null} SHA-256 十六进制（小写）；blog.json 缺失或损坏时返回 null
 */
function computeBlogPageHash() {
	try {
		const data = JSON.parse(
			fs.readFileSync(path.join(projectRoot, CONFIG.outputJsonPath), "utf-8")
		);
		return crypto.createHash("sha256").update(JSON.stringify(data), "utf8").digest("hex");
	} catch (_err) {
		return null;
	}
}

/**
 * 计算网易云歌单 hash：仅提取歌曲关键元数据（id、歌名、歌手、专辑名、mv、时长），
 * 不含封面地址等易变字段，用于判断歌单内容是否真正变化
 * @param {any[]} songs - 网易云 API 返回的歌曲列表
 * @returns {string} SHA-256 十六进制（小写）
 */
function computeNcmHash(songs) {
	const metadata = songs.map(song => ({
		id: song.id,
		name: song.name,
		dt: song.dt,
		mv: song.mv,
		ar: (song.ar || []).map((/** @type {any} */ artist) => ({
			id: artist.id,
			name: artist.name,
		})),
		al: song.al?.name ?? null,
	}));
	return crypto.createHash("sha256").update(JSON.stringify(metadata), "utf8").digest("hex");
}

/**
 * 统一网易云图片 CDN 节点：递归把字符串中的 p<n>.music.126.net 替换为 p1.music.126.net。
 * 接口返回的封面地址会在 p1~p4 节点间随机漂移，固定到 p1 可避免无意义的文件变更
 * @param {any} value - 待处理的 JSON 值
 * @returns {any} 处理后的新值（不修改原值）
 */
function normalizeNcmImageHost(value) {
	if (typeof value === "string")
		return value.replace(/p\d+\.music\.126\.net/g, "p1.music.126.net");
	if (Array.isArray(value)) return value.map(normalizeNcmImageHost);
	if (value && typeof value === "object")
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [key, normalizeNcmImageHost(item)])
		);
	return value;
}

/**
 * 读取 file-states.json；文件不存在或解析失败时返回空状态表
 * @returns {文件状态表}
 */
function readFileStates() {
	try {
		const data = jsonfile.readFileSync(CONFIG.fileStatesPath);
		return data && typeof data === "object" ? data : {};
	} catch (_err) {
		return {};
	}
}

/**
 * 写回 file-states.json：键按路径排序，保证输出稳定以减少 git diff 噪声
 * @param {文件状态表} states - 文件状态表
 * @returns {void}
 */
function writeFileStates(states) {
	const sorted = Object.keys(states)
		.sort()
		.reduce((/** @type {文件状态表} */ acc, key) => {
			acc[key] = states[key];
			return acc;
		}, {});
	jsonfile.writeFileSync(CONFIG.fileStatesPath, sorted, { spaces: 4 });
}

// ==================== 文件状态同步器 ====================

/**
 * 同步文件状态：遍历博客源文件、静态页面与网易云歌单，按 hash 变化更新 updated，
 * 并把博客文章的 updated 同步写回 article.json
 * @returns {文件状态表} 更新后的状态表
 */
function syncFileStates() {
	const states = readFileStates();
	const now = new Date().toISOString();

	// 1. 博客源文件：blog/<id>/index.md
	const blogEntries = fs.readdirSync(CONFIG.blogDir);
	for (const entry of blogEntries) {
		if (是否保留文章(entry, projectRoot)) continue;
		const mdPath = path.join(CONFIG.blogDir, entry, "index.md");
		const metaPath = path.join(CONFIG.blogDir, entry, "article.json");
		if (!fs.existsSync(mdPath) || !fs.existsSync(metaPath)) continue;

		const content = fs.readFileSync(mdPath, "utf-8");
		const hash = computeFileHash(content);
		const relPath = `blog/${entry}/index.md`;
		const metaRaw = fs.readFileSync(metaPath, "utf-8");
		const meta = jsonfile.readFileSync(metaPath);

		// 文章声明的交互脚本与样式也属于文章内容：改动它们同样要更新 updated。
		// 单独存放在 resourcesHash 而不是并入 hash，否则算法一变会让所有文章的 updated 被批量刷新
		const 交互资源 = [
			...规范化交互资源(entry, meta.scripts, ".js", "scripts"),
			...规范化交互资源(entry, meta.styles, ".css", "styles"),
		];
		const resourcesHash = 交互资源.length
			? computeFileHash(
					交互资源
						.map(站点路径 => fs.readFileSync(path.join(projectRoot, 站点路径), "utf-8"))
						.join("\n")
				)
			: "";

		const prev = states[relPath];
		let updated;
		// 首次追踪：用 article.json 的 date 作为初始 updated
		if (!prev) updated = new Date(meta.date || new Date()).toISOString();
		else if (prev.hash !== hash || (prev.resourcesHash ?? "") !== resourcesHash) updated = now;
		else updated = prev.updated;

		states[relPath] = resourcesHash ? { hash, updated, resourcesHash } : { hash, updated };

		// 同步写回 article.json 的 updated：用文本替换以保留原格式
		// （缩进、键顺序、数组单行写法等），避免不必要 diff
		const updatedRegex = /(\s*"updated"\s*:\s*)"[^"]*"/;
		if (updatedRegex.test(metaRaw)) {
			const newMetaRaw = metaRaw.replace(updatedRegex, `$1"${updated}"`);
			if (newMetaRaw !== metaRaw) fs.writeFileSync(metaPath, newMetaRaw);
		}
	}

	// 2. 静态页面：index.html / friends.html 仅对 <main> 元素计算 hash；
	//    blog.html 的 hash 基于聚合数据，延后到 blog.json 生成后单独同步（见 syncBlogPageState）
	for (const file of CONFIG.staticTrackedFiles) {
		if (file === "blog.html") continue;
		const filePath = path.join(projectRoot, file);
		if (!fs.existsSync(filePath)) continue;
		const content = fs.readFileSync(filePath, "utf-8");
		const hash = computeStaticPageHash(content);
		const prev = states[file];
		let updated;
		if (!prev || prev.hash !== hash) updated = now;
		else updated = prev.updated;
		states[file] = { hash, updated };
	}

	// 3. 网易云歌单：json/ncm.json（按歌曲关键元数据计算 hash，忽略封面等易变字段）
	// 文件不存在或损坏时读取会抛错，跳过追踪并保留旧状态
	const ncmPath = path.join(projectRoot, CONFIG.ncmOutputPath);
	try {
		const data = jsonfile.readFileSync(ncmPath);
		const mtime = fs.statSync(ncmPath).mtime;
		const hash = computeNcmHash(data?.songs || []);
		const prev = states[ncmStateKey];
		let updated;
		// 首次追踪：用文件修改时间作为初始 updated
		if (!prev) updated = mtime.toISOString();
		else if (prev.hash !== hash) updated = now;
		else updated = prev.updated;
		states[ncmStateKey] = { hash, updated };
	} catch (_err) {}

	writeFileStates(states);
	return states;
}

/**
 * 同步 blog.html 的追踪状态：基于 json/blog.json 的聚合数据计算内容 hash。
 * 必须在 generateJson 之后调用，否则会基于上一轮构建的旧数据误判内容变化
 * @param {文件状态表} states - 文件状态表（会被原地修改并写回磁盘）
 * @returns {void}
 */
function syncBlogPageState(states) {
	const hash = computeBlogPageHash();
	if (!hash) return; // blog.json 缺失或损坏时保留旧状态
	const prev = states["blog.html"];
	const updated = !prev || prev.hash !== hash ? new Date().toISOString() : prev.updated;
	states["blog.html"] = { hash, updated };
	writeFileStates(states);
}

// ==================== 博文内嵌网易云小组件歌曲 ====================

/**
 * 提取文章 HTML 里 <x-163music data-id="..."> 引用的歌曲 id
 * @param {string} html - 文章 HTML
 * @returns {number[]} 歌曲 id 列表（去重且保持出现顺序，非法值忽略）
 */
function 提取小组件歌曲ids(html) {
	if (!html.includes("x-163music")) return [];
	const $ = cheerio.load(html);
	/** @type {number[]} */
	const ids = [];
	$("x-163music").each((_索引, 元素) => {
		const id = Number($(元素).attr("data-id"));
		if (Number.isInteger(id) && id > 0 && !ids.includes(id)) ids.push(id);
	});
	return ids;
}

/**
 * 读取小组件歌曲缓存（内容为 歌单[]）；文件缺失或损坏时返回空数组
 * @returns {歌单[]}
 */
function 读取歌曲缓存() {
	try {
		const 歌曲表 = jsonfile.readFileSync(CONFIG.ncmSongCachePath);
		return Array.isArray(歌曲表) ? 歌曲表 : [];
	} catch (_err) {
		return [];
	}
}

/**
 * 把歌曲详情接口返回的歌曲转换为歌单结构（字段与 js/ncm.js 的 歌单 一致）
 * @param {any} 音乐信息 - 接口返回的单首歌曲
 * @returns {歌单|null} 数据非法时返回 null
 */
function 音乐信息转歌单(音乐信息) {
	const id = 音乐信息?.id,
		歌名 = 音乐信息?.name;
	if (typeof id !== "number" || typeof 歌名 !== "string") return null;
	const 歌手 = (音乐信息.ar || [])
		.map((/** @type {any} */ 歌手信息) => 歌手信息?.name)
		.filter(Boolean)
		.join(" / ");
	return {
		完整歌名: 歌手 ? 歌手 + " - " + 歌名 : 歌名,
		歌名,
		歌手,
		专辑: 音乐信息.al?.name || "",
		封面: (音乐信息.al?.picUrl || "").replace("http://", "https://"),
		mv: 音乐信息.mv || 0,
		id,
	};
}

/**
 * 解析博文里小组件引用的歌曲：优先命中缓存，未命中的批量请求歌曲详情接口，
 * 新增歌曲并入缓存并落盘（缓存内容为 歌单[]）
 * @param {number[]} 待解析ids - 文章中出现的全部歌曲 id（可重复，内部会去重）
 * @returns {Promise<Map<number, 歌单>>} 歌曲 id → 歌单（未解析到的 id 不在其中）
 */
async function 解析博文歌曲(待解析ids) {
	const 缓存 = 读取歌曲缓存();
	const 歌曲表 = new Map(缓存.map(歌曲 => [歌曲.id, 歌曲]));
	const 缺失ids = [...new Set(待解析ids)].filter(id => !歌曲表.has(id));
	if (!缺失ids.length) return 歌曲表;

	try {
		// NeteaseCloudMusicApi 的类型声明与实际响应结构差异较大，这里统一按 any 处理
		const { body } = await /** @type {any} */ (
			require("@neteasecloudmusicapienhanced/api")
		).song_detail({ ids: 缺失ids.join(",") });
		for (const 音乐信息 of normalizeNcmImageHost(body?.songs || [])) {
			const 歌曲 = 音乐信息转歌单(音乐信息);
			if (!歌曲) continue;
			歌曲表.set(歌曲.id, 歌曲);
			缓存.push(歌曲);
		}
		jsonfile.writeFileSync(CONFIG.ncmSongCachePath, 缓存, { spaces: 4 });
	} catch (err) {
		console.error("Fetching widget songs failed:", /** @type {Error} */ (err).message);
	}
	return 歌曲表;
}

/**
 * 给文章内的 <x-163music> 注入回退文字（「<a href="…">歌手 - 歌名</a>」，不裸露链接地址）：
 * JS 不可用的浏览器不认识自定义元素，会把标签内文本当作普通内容显示出来作兜底；
 * JS 可用时组件挂载 shadow DOM，光 DOM 文本没有对应插槽，天然不可见
 * @param {构建结果} article - 构建结果（原地修改其 processedHtml）
 * @param {Map<number, 歌单>} 歌曲表 - 歌曲 id → 歌单
 * @returns {void}
 */
function 注入小组件回退文字(article, 歌曲表) {
	if (!article.歌单ids.length) return;
	const $ = cheerio.load(article.processedHtml);
	$("x-163music").each((_索引, 元素) => {
		const 歌曲 = 歌曲表.get(Number($(元素).attr("data-id")));
		// 解析失败的歌曲（如 id 无效）没有可展示的信息，留空保持原状
		if (!歌曲) return;
		const 链接 = `https://music.163.com/#/song?id=${歌曲.id}`;
		$(元素).html(`<a href="${链接}">${escapeHtml(歌曲.完整歌名)}</a>`);
	});
	article.processedHtml = /** @type {string} */ ($("body").html());
}

// ==================== 文章处理器 ====================

/**
 * 文章构建器：解析单篇文章的 Markdown 与元数据，并基于模板渲染最终页面
 */
class ArticleBuilder {
	/**
	 * @param {string} template - 博客页面模板 HTML
	 */
	constructor(template) {
		this.template = template;
	}

	/**
	 * 构建单篇文章：解析 Markdown 与元数据，补全缺失字段
	 * @param {string} articleDir - blog/ 下的文章目录名
	 * @returns {构建结果|null} 构建结果；目录或必需文件（index.md、article.json）缺失时返回 null
	 */
	build(articleDir) {
		const dirPath = path.join(CONFIG.blogDir, articleDir);
		if (!fs.statSync(dirPath).isDirectory()) return null;

		const mdPath = path.join(dirPath, "index.md");
		const metaPath = path.join(dirPath, "article.json");
		if (!fs.existsSync(mdPath) || !fs.existsSync(metaPath)) return null;

		const rawMd = fs.readFileSync(mdPath, "utf-8").replaceAll("\r", "");
		const parsedHtml = marked(rawMd);
		const $ = cheerio.load(parsedHtml);

		// article.json 中的 $schema 引用仅供编辑器校验，不进入任何构建产物
		const { $schema, ...原始元数据 } = jsonfile.readFileSync(metaPath);
		const meta = /** @type {Partial<文章元数据>} */ (原始元数据);
		meta.id = articleDir;
		meta.title = $("h1").text() || "无标题";

		const descMarkdown = rawMd.split("<!-- more -->")[0] || "";
		meta.desc = descMarkdown;
		meta.desc_text = generateSummary(descMarkdown);

		meta.updated = meta.updated || new Date();
		meta.date = meta.date || new Date();

		const firstImg = $("img").attr("src");
		// 文章自带的封面：article.json 的 cover 或正文首图，两者都没有时留空，
		// 随机默认封面留到渲染时按 id 挑选（见 获取默认封面）
		meta._originalCover = meta.cover || firstImg;

		meta.issue = meta.issue || null;
		meta.tags = meta.tags || [];
		// 文章级交互资源：路径相对文章目录，构建期校验并规范化为站点绝对路径，
		// 运行时由 js/blog.js 直接使用，无需再拼路径。未声明时不落字段，避免无关文章多出空数组
		const 交互脚本 = 规范化交互资源(articleDir, meta.scripts, ".js", "scripts");
		const 交互样式 = 规范化交互资源(articleDir, meta.styles, ".css", "styles");
		if (交互脚本.length) meta.scripts = 交互脚本;
		if (交互样式.length) meta.styles = 交互样式;

		const processedHtml = processArticleTables(processArticleImages(parsedHtml));

		return /** @type {构建结果} */ ({
			meta,
			processedHtml,
			// 公式节点由 js/lib/marked-math.js 生成，class 固定以「数学 」开头
			含公式: processedHtml.includes('class="数学 '),
			歌单ids: 提取小组件歌曲ids(processedHtml),
		});
	}

	/**
	 * 渲染文章页面（SEO/OG 标签、许可与标签信息）并写入 index.html
	 * @param {构建结果} article - 构建结果
	 * @param {Map<number, 歌单>} 歌曲表 - 文章内小组件用到的歌曲（见 解析博文歌曲）
	 * @returns {文章元数据} 补全后的文章元数据
	 */
	renderPage(article, 歌曲表) {
		const { meta, processedHtml, 含公式 } = article;
		let html = this.template;

		// 移除 noscript 区块
		html = html.replace(/<!-- BEGIN NOSCRIPT -->.+<!-- END NOSCRIPT -->/s, "");

		const metaDesc = escapeHtml(meta.desc_text || CONFIG.defaultBlogDesc);
		const metaTitle = escapeHtml(`${meta.title} | 博客 | ${CONFIG.defaultTitle}`);

		// SEO Meta + Canonical
		html = replaceTemplateBlock(
			html,
			"META",
			`\t\t<meta name="description" content="${metaDesc}" />\n\t\t` +
				`<title>${metaTitle}</title>\n\t\t` +
				`<link rel="canonical" href="https://${getDomain("public")}/blog/${meta.id}/" />`
		);

		// 封面：优先文章自带封面，否则按 id 稳定挑一张默认封面（与 js/blog.js 的 获取默认封面 保持同步）
		// 该地址同时用于 og:image 与顶部大图层的 <img>，两者共用 webp：og:image 不能是 avif（见 CONFIG.baselineCoverPath 处的说明）
		const 封面src = meta._originalCover || 获取默认封面(meta.id);

		// 封面不在此处预加载：COVER 里实际显示的 <img> 自带 fetchpriority="high"，
		// 由 HTML 预扫描器在解析时按高优先级抓取，无需再重复声明一份 preload
		// 公式样式只在含公式的文章页引入，避免全站为它付出额外的请求与字体体积。
		// 追加在 PRELOAD 块末尾而不是整体替换，避免丢掉模板自带的 blog.json 预加载
		if (含公式)
			html = html.replace(
				"\t\t<!-- END PRELOAD -->",
				`\t\t<link rel="stylesheet" href="/css/katex.min.css" />\n\t\t<!-- END PRELOAD -->`
			);

		// 文章级交互资源：直接访问时由浏览器预加载（站内换页的 head 不参与解析，由 js/blog.js 自行发起加载）
		// 样式必须带 crossorigin="use-credentials"：js/blog.js 经 添加样式 插入的 link 默认带该属性，
		// 凭据模式不一致时预加载不会被复用（Chrome 会报 "preloaded but not used"）
		const 交互预加载 = [
			...(meta.styles || []).map(
				href =>
					`<link rel="preload" as="style" crossorigin="use-credentials" href="${href}" />`
			),
			// 脚本统一走动态 import（模块默认凭据模式），因此 modulepreload 不能带 crossorigin
			...(meta.scripts || []).map(href => `<link rel="modulepreload" href="${href}" />`),
		].join("\n\t\t");
		if (交互预加载)
			html = html.replace(
				"\t\t<!-- END PRELOAD -->",
				`\t\t${交互预加载}\n\t\t<!-- END PRELOAD -->`
			);

		// Open Graph
		html = replaceTemplateBlock(
			html,
			"OG",
			`\t\t<meta property="og:url" content="https://${getDomain("public")}/blog/${meta.id}/" />\n\t\t` +
				`<meta property="og:type" content="article" />\n\t\t` +
				`<meta property="og:title" content="${metaTitle}" />\n\t\t` +
				`<meta property="og:description" content="${escapeHtml(meta.desc_text || CONFIG.defaultBlogDesc)}" />\n\t\t` +
				`<meta property="og:image" content="${new URL(封面src, `https://${getDomain("infra")}/`).href}" />`
		);

		// 顶部大图按优先级显示最优层（见 js/global.js 的 更新顶部大图）：
		// 基线层永久兜底，文章层让首屏直接显示正确封面而无需等 JS 切换；文章层是 仅当前页 的，导航后会被回收
		// 只有首屏可见的文章层抢优先级，初始不可见的基线层保持默认优先级
		const 封面优先级 = meta._originalCover
			? 顶部大图优先级.文章封面
			: 顶部大图优先级.文章随机封面;
		html = replaceTemplateBlock(
			html,
			"COVER",
			`\t\t<div id="顶部大图" role="img" aria-label="顶部大图">\n` +
				`\t\t\t<div class="顶部大图层 显示" data-优先级="${封面优先级}" data-生命周期="仅当前页"><img alt="" src="${封面src}" fetchpriority="high" /></div>\n` +
				`\t\t\t<div class="顶部大图层" data-优先级="${顶部大图优先级.基线}" data-生命周期="永久"><img alt="" src="${CONFIG.baselineCoverPath}" data-回退src="${CONFIG.baselineCoverFallbackPath}" /></div>\n` +
				`\t\t</div>`
		);

		const hasNoCopyright = processedHtml.includes('<nocopyright value="true"></nocopyright>');
		const licenseHtml = hasNoCopyright
			? ""
			: `<hr />如无特别说明，本作品采用<a rel="license" href="https://www.creativecommons.org/licenses/by-sa/4.0/">CC BY-NC-SA 4.0</a>进行许可。<br />`;

		const tagsHtml = meta.tags
			.map(tag => `<a href="/blog.html?tag=${tag}">${tag}</a>`)
			.join(" ");

		const mainContent = meta.url
			? `\t\t\t\t<section id="正在加载文章提示">\n\t\t\t\t\t正在加载文章\n\t\t\t\t\t\t<noscript>在<a href="https://github.com/${CONFIG.githubRepo}/tree/main/blog">GitHub</a>上阅读文章</noscript>\n\t\t\t\t</section>`
			: `\t\t\t\t<article class="博客正文">\n${processedHtml}${licenseHtml}\n<span class="元数据">发表于: <time datetime="${new Date(meta.date).toISOString()}">${formatDate(meta.date)}</time>, 更新于: <time datetime="${new Date(meta.updated).toISOString()}">${formatDate(meta.updated)}</time></br>${tagsHtml ? `标签: ${tagsHtml}` : ""}</span>\n\t\t\t\t</article>`;

		const tempMeta = structuredClone(meta);
		tempMeta.cover = tempMeta._originalCover;
		delete tempMeta._originalCover;

		// 文章内嵌网易云小组件的歌曲数据随 HTML 一起注入：ncm.js 读到后直接并入歌单，
		// 无需等待 ncm.json，也无需再为这些歌曲请求一次详情接口（见 js/ncm.js 的 同步页面歌单数据）
		/** @type {歌单[]} */
		const 小组件歌单 = [];
		for (const id of article.歌单ids) {
			const 歌曲 = 歌曲表.get(id);
			if (歌曲) 小组件歌单.push(歌曲);
		}
		const 小组件script = 小组件歌单.length
			? // 转义 < 避免歌名等字段中出现 </script> 提前闭合脚本块
				`\n\t\t\t\t<script id="网易云音乐歌单" type="application/json">${JSON.stringify(小组件歌单).replaceAll("<", "\\u003c")}</script>`
			: "";

		html = replaceTemplateBlock(
			html,
			"MAIN",
			`${mainContent}\n\t\t\t\t<script id="当前文章信息" type="application/json">${JSON.stringify(tempMeta).replaceAll("<", "\\u003c")}</script>${小组件script}`
		);

		const outputPath = path.join(CONFIG.blogDir, meta.id, "index.html");
		fs.writeFileSync(outputPath, html);
		return meta;
	}
}

// ==================== 聚合文件生成器 ====================

/**
 * 聚合文件生成器：生成博客 JSON、Atom RSS、站点地图与博客索引页
 */
class SiteGenerator {
	/**
	 * @param {文章元数据[]} articles - 文章元数据列表（构造时按更新时间倒序排序）
	 * @param {文件状态表} [fileStates] - 文件状态表（用于 sitemap 静态页面 lastmod）
	 */
	constructor(articles, fileStates) {
		this.articles = articles.sort((a, b) => +new Date(b.updated) - +new Date(a.updated));
		this.fileStates = fileStates || {};
	}

	/**
	 * 生成 Atom 格式的 RSS 订阅源，写入 rss.xml
	 * @returns {void}
	 */
	generateRss() {
		// RSS 只收录最新文章，避免订阅源随文章增多而无限膨胀
		const 最新文章 = this.articles.slice(0, 20);
		// feed 顶层 updated：取所有文章中最新的 updated（无文章时用当前时间）
		const feedUpdated = this.articles.length
			? new Date(Math.max(...this.articles.map(a => +new Date(a.updated)))).toISOString()
			: new Date().toISOString();
		let xml =
			`<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="https://www.w3.org/2005/Atom">\n` +
			`    <title>博客 | ${CONFIG.defaultTitle}</title>\n` +
			`    <link rel="alternate" type="text/html" href="https://${getDomain("infra")}/blog.html" />\n` +
			`    <link rel="self" type="application/atom+xml" href="https://${getDomain("infra")}/rss.xml" />\n` +
			`    <updated>${feedUpdated}</updated>\n` +
			`    <generator uri="https://github.com/${CONFIG.githubRepo}">dsy4567/dsy4567.github.io</generator>\n`;
		// dsy4567/dsy4567.github.io 为生成器项目信息，需保留

		for (const a of 最新文章) {
			const summaryText = a.desc_text; // 复用缓存
			// 站内相对链接（href/src 以 / 开头）在阅读器中缺少上下文，需补全为绝对地址；
			// 公式还原为 TeX 原文，避免阅读器缺少 KaTeX 样式与字体时显示乱码
			const contentHtml = 数学还原为TeX(补全相对链接(a.html || "", getDomain("infra")));
			xml +=
				`    <entry>\n` +
				`        <title>${a.title}</title>\n` +
				`        <link rel="alternate" type="text/html" href="https://${getDomain("infra")}/blog/${a.id}/" />\n` +
				`        <id>${a.id}</id>\n` +
				`        <published>${a.date}</published>\n` +
				`        <updated>${a.updated}</updated>\n` +
				`        <summary>${summaryText}</summary>\n` +
				`        <author>\n` +
				`            <name>${CONFIG.githubUserName}</name>\n` +
				`            <uri>https://${getDomain("infra")}/</uri>\n` +
				`        </author>\n` +
				`        <category term="Default" />\n` +
				`        <content type="html" xml:lang="zh-cn">\n            <![CDATA[\n${contentHtml}\n            ]]>\n        </content>\n` +
				`    </entry>\n`;
		}
		xml += "</feed>";
		fs.writeFileSync(CONFIG.rssPath, xml);
	}

	/**
	 * 生成站点地图，写入 sitemap.xml
	 * @returns {void}
	 */
	generateSitemap() {
		let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="https://www.sitemaps.org/schemas/sitemap/0.9">\n`;
		// 已追踪的静态页面用 file-states 中的 updated；未追踪的（如 game.html）回退到 mtime
		const trackedLastmod = (/** @type {string} */ file) =>
			this.fileStates[file]?.updated || new Date().toISOString();
		const staticPages = [
			{ loc: `https://${getDomain("public")}/`, lastmod: trackedLastmod("index.html") },
			{
				loc: `https://${getDomain("public")}/blog.html`,
				lastmod: trackedLastmod("blog.html"),
			},
			{
				loc: `https://${getDomain("public")}/friends.html`,
				lastmod: trackedLastmod("friends.html"),
			},
		];
		for (const p of staticPages)
			xml += `    <url>\n        <loc>${p.loc}</loc>\n        <lastmod>${p.lastmod}</lastmod>\n    </url>\n`;

		for (const a of this.articles)
			xml += `    <url>\n        <loc>https://${getDomain("public")}/blog/${a.id}/</loc>\n        <lastmod>${a.updated}</lastmod>\n    </url>\n`;

		xml += "</urlset>";
		fs.writeFileSync(CONFIG.sitemapPath, xml);
	}

	/**
	 * 生成博客索引页（静态文章目录列表），写入 blog/index.html
	 * @returns {void}
	 */
	generateBlogIndex() {
		// META 与 blog.html 的模板保持一致（描述、标题、canonical），避免两个入口页在搜索结果里被当成两份内容
		let html =
			`<!DOCTYPE html>\n<html lang="zh-CN">\n\t<head>\n\t\t<meta charset="UTF-8" />\n\t\t<style>:root{color-scheme: light dark;}</style>\n\t\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n` +
			`\t\t<meta name="description" content="dsy4567 的小站 - 记录 dsy4567 的日常生活、折腾经验、技术分享、编程笔记" />\n` +
			`\t\t<title>博客 | ${CONFIG.defaultTitle}</title>\n` +
			`\t\t<link rel="canonical" href="https://${getDomain("public")}/blog.html" />\n` +
			`\t</head>\n\t<body>\n\t\t<a href="/">返回首页</a><br />\n`;

		// 标签筛选：radio 单选 + 纯 CSS 隐藏，无 JS 也能用（只用 :checked、~、:not()、[attr~=]，Chrome 86 即可）
		// 标签按文章数降序、同数按名称排序，避免文章顺序变动导致选项顺序漂移
		const 标签计数 = new Map();
		for (const a of this.articles)
			for (const 标签 of a.tags || []) 标签计数.set(标签, (标签计数.get(标签) || 0) + 1);
		const 全部标签 = [...标签计数.keys()].sort(
			(前者, 后者) =>
				(标签计数.get(后者) || 0) - (标签计数.get(前者) || 0) ||
				前者.localeCompare(后者, "zh-CN")
		);

		if (全部标签.length) {
			// 标签 id 一律用序号：标签文本含中文、引号、空格等字符时不能直接进 id 与选择器，
			// 选择器内只把反斜杠与双引号转义，其余按原样匹配 data-tags 里的词
			/** @type {string[]} */
			const 高亮选择器 = [];
			/** @type {string[]} */
			const 隐藏选择器 = [];
			全部标签.forEach((标签, 索引) => {
				const 值 = 标签.replace(/["\\]/g, "\\$&"),
					选择器 = `#input-tag${索引 + 1}:checked ~ article`;
				高亮选择器.push(`${选择器}[data-tags~="${值}"]`);
				隐藏选择器.push(`${选择器}:not([data-tags~="${值}"])`);
			});
			const 筛选选项 = 全部标签
				.map((标签, 索引) => {
					const id = `input-tag${索引 + 1}`;
					return `\t\t<input type="radio" name="tag" id="${id}" /><label for="${id}">${escapeHtml(标签)}</label>`;
				})
				.join("\n");

			html +=
				`\t\t<style>\n` +
				`\t\t\t/* 选中某个标签后高亮命中的条目并隐藏其余条目；radio 单选，「全部」选中时不过滤 */\n` +
				`\t\t\t${高亮选择器.join(",\n\t\t\t")} {\n\t\t\t\toutline: 2px solid #ff0000;\n\t\t\t}\n` +
				// :not() 的隐藏规则是渐进式增强：极旧的浏览器不认识 :not() 会整条忽略，
				// 退回「不过滤、显示全部文章」，正文仍可正常阅读，只是少了筛选能力
				`\t\t\t/* 隐藏规则是渐进式增强：极旧浏览器不支持 :not() 时整条忽略，退回显示全部文章 */\n` +
				`\t\t\t${隐藏选择器.join(",\n\t\t\t")} {\n\t\t\t\tdisplay: none;\n\t\t\t}\n` +
				// 条目的常驻描边：正文里只有条目是 body 的直接 article 子元素
				`\t\t\tbody > article {\n\t\t\t\toutline: 1px solid;\n\t\t\t}\n` +
				`\t\t\tlabel {\n\t\t\t\tmargin-right: 1em;\n\t\t\t}\n` +
				// 条目里的标签用 label 关联 radio，点击就能切换筛选（无 JS 也可用），因此给链接观感
				`\t\t\t.标签 label {\n\t\t\t\tcursor: pointer;\n\t\t\t\ttext-decoration: underline;\n\t\t\t}\n` +
				`\t\t</style>\n` +
				`\t\t按标签筛选：\n` +
				`\t\t<input type="radio" name="tag" id="input-tag0" checked /><label for="input-tag0">全部</label>\n` +
				`${筛选选项}\n` +
				`\t\t<br />\n`;
		}

		const 标签序号 = new Map(全部标签.map((标签, 索引) => [标签, 索引 + 1]));
		for (const a of this.articles) {
			const 标签 = a.tags || [];
			// 标签以空格连接写入 data-tags，供上面的纯 CSS 标签筛选按词匹配；无标签时不落空属性
			const 标签属性 = 标签.length ? ` data-tags="${escapeHtml(标签.join(" "))}"` : "";
			const 标签栏 = 标签.length
				? `\n\t\t\t<span class="标签">| 标签：${标签
						.map(
							标签名 =>
								`<label for="input-tag${标签序号.get(标签名)}">${escapeHtml(标签名)}</label>`
						)
						.join(" ")}</span>`
				: "";
			// 发布/更新时间与文章页的写法保持一致（formatDate + ISO 8601 的 datetime 属性）
			const 日期栏 =
				`\n\t\t\t<span class="日期">| 发表于: <time datetime="${new Date(a.date).toISOString()}">${formatDate(a.date)}</time>` +
				`, 更新于: <time datetime="${new Date(a.updated).toISOString()}">${formatDate(a.updated)}</time></span>`;
			// 条目用 article 容器：摘要与标签都是块级排布，塞进 p 会被浏览器提前闭合，逃出筛选范围
			html +=
				`\t\t<article${标签属性}>\n` +
				`\t\t\t<a href="./${a.id}/">${a.title}</a>${标签栏}${日期栏}\n` +
				`\t\t\t<p>${escapeHtml(a.desc_text)}</p>\n` +
				`\t\t</article>\n`;
		}

		html += `\n\t\t<hr /><a rel="license" href="https://www.creativecommons.org/licenses/by-sa/4.0/"><img width="88" height="31" alt="知识共享许可协议" style="border-width:0;width:inherit;height:inherit;border-radius:unset;" src="/img/cc-by-sa-4.0.png" /></a><br />如无特别说明，以上作品采用<a rel="license" href="https://www.creativecommons.org/licenses/by-sa/4.0/">知识共享署名</a>进行许可。\n\t\t<script>\n\t\t\t// 本站 JS 的语法基线（??=）：不支持该语法的旧浏览器在解析阶段直接报错，整块不执行，等同于「无 JS」，仍能读到上面的静态目录\n\t\t\tlet 参数 = new URLSearchParams(location.search).get("no-redirect");\n\t\t\t参数 ??= "";\n\t\t\t// noscript：脚本既然跑起来了就说明 JS 可用（如从书签打开），送去完整版；unsupported：完整版的脚本已确认跑不起来，再跳过去只会来回弹；sitemap：搜索引擎从站点地图进入静态目录，不跳转也不展示横幅\n\t\t\tif (参数 === "noscript") location.replace("/blog.html");\n\t\t\telse if (参数 === "sitemap") {\n\t\t\t\t// 什么都不做\n\t\t\t}\n\t\t\telse if (参数 !== "unsupported") {\n\t\t\t\tconst 完整版链接 = document.createElement("a");\n\t\t\t\t完整版链接.href = "/blog.html";\n\t\t\t\t完整版链接.textContent = "点击这里访问完整版，体验更佳";\n\t\t\t\t完整版链接.style.cssText =\n\t\t\t\t\t"background: #000; color: #ff0; display: block; margin-top: 1em; padding: 1em; text-align: center; text-decoration: none;";\n\t\t\t\tdocument.body.prepend(完整版链接);\n\t\t\t}\n\t\t</script>\n\t</body>\n</html>\n`;
		fs.writeFileSync(CONFIG.blogIndexPath, html);
	}

	/**
	 * 生成博客聚合 JSON（剔除文章 HTML），写入 json/blog.json
	 * @returns {void}
	 */
	generateJson() {
		const cleanArticles = this.articles.map(({ html, scripts, styles, ...meta }) => {
			const tempMeta = structuredClone(meta);
			tempMeta.cover = tempMeta._originalCover;
			delete tempMeta._originalCover;
			return tempMeta;
		});
		jsonfile.writeFileSync(CONFIG.outputJsonPath, cleanArticles, { spaces: 4 });
	}
}

// ==================== 网易云歌单任务（带错误处理）====================

/**
 * 拉取网易云歌单并按关键元数据 hash 与现有文件比较：
 * 一致则跳过写入（避免封面等易变字段触发无意义变更），失败时不写入，保留旧缓存
 * @returns {Promise<void>}
 */
async function fetchNeteasePlaylist() {
	console.log("Fetching Netease playlist...");
	try {
		// NeteaseCloudMusicApi 的类型声明与实际响应结构差异较大，这里统一按 any 处理
		const { body } = await /** @type {any} */ (require("@neteasecloudmusicapienhanced/api"))
			.playlist_track_all({ id: CONFIG.ncmPlaylistId })
			.catch((/** @type {Error} */ err) => {
				console.error("Netease API failed:", err.message);
				return null;
			});

		if (!body) {
			console.warn("Skipping NCM file write due to API failure.");
			return;
		}

		delete body.privileges;

		// 以磁盘上的现有文件为准计算旧 hash，状态缺失或过期时也能正确判断
		const newHash = computeNcmHash(body.songs || []);
		const ncmPath = path.join(projectRoot, CONFIG.ncmOutputPath);
		let oldHash = null;
		try {
			oldHash = computeNcmHash(jsonfile.readFileSync(ncmPath)?.songs || []);
		} catch (_err) {
			// 文件不存在或损坏时视为内容变化
		}
		if (oldHash !== null && oldHash === newHash) {
			console.log("Netease playlist unchanged, skipping write.");
			return;
		}

		jsonfile.writeFileSync(CONFIG.ncmOutputPath, normalizeNcmImageHost(body));

		// syncFileStates 阶段记录的仍是旧文件状态，这里同步更新
		const states = readFileStates();
		states[ncmStateKey] = { hash: newHash, updated: new Date().toISOString() };
		writeFileStates(states);
		console.log("Netease playlist saved.");
	} catch (err) {
		console.error("Unexpected error in NCM task:", /** @type {Error} */ (err).message);
		// 不写入文件，保留旧缓存
	}
}

// ==================== 命令行任务选择 ====================

/**
 * 可用任务表：命令行任务名 → 中文说明（同时用于生成用法提示）
 * 任务名为英文，便于在终端直接输入
 */
const 任务说明 = {
	blog: "构建博客（文章页面、聚合 JSON、RSS、站点地图与索引页）",
	playlist: "获取网易云歌单（json/ncm.json）",
};

/**
 * 打印命令行用法
 * @returns {void}
 */
function 打印用法() {
	console.log("用法: node tools/build.js [任务...] [--no-img]");
	console.log(
		"不带任务参数时执行全部任务；任务名可省略前导的 - 或 --，如 --playlist 与 playlist 等价。\n"
	);
	console.log("可选参数:");
	console.log("  --no-img  构建博客前跳过博文图片优化（补 s:宽x高、转 webp）\n");
	console.log("可用任务:");
	for (const [任务名, 说明] of Object.entries(任务说明))
		console.log(`  ${任务名.padEnd(10)}${说明}`);
	console.log("  -h, --help 显示本帮助");
}

/**
 * 解析命令行参数，得出本次需要执行的任务集合
 * @param {string[]} 参数列表 - 命令行参数（不含 node 与脚本路径）
 * @returns {Set<string>} 待执行的任务名集合
 */
function 解析任务参数(参数列表) {
	if (参数列表.includes("-h") || 参数列表.includes("--help")) {
		打印用法();
		process.exit(0);
	}
	// 不带参数时执行全部任务，保持与旧行为一致
	if (参数列表.length === 0) return new Set(Object.keys(任务说明));

	/** @type {Set<string>} */
	const 任务集 = new Set();
	for (const 参数 of 参数列表) {
		const 任务名 = 参数.replace(/^--?/, "");
		if (!Object.hasOwn(任务说明, 任务名)) {
			console.error(`未知任务: ${参数}\n`);
			打印用法();
			process.exit(1);
		}
		任务集.add(任务名);
	}
	return 任务集;
}

// ==================== KaTeX 静态资源同步 ====================

/**
 * 把 KaTeX 的脚本、样式与字体从 node_modules 同步到站点，每次构建都覆盖。
 * 样式里的字体路径改写为站点根目录 /font/，并删掉 woff/ttf 分支：
 * Chrome 86 起支持 woff2，只保留一份可以避免仓库多出近 1MB 的冗余字体
 * @returns {void}
 */
function syncKatexAssets() {
	console.log(`Syncing KaTeX assets (v${katex.version})...`);
	const 源目录 = path.join(projectRoot, CONFIG.katexDistPath);
	if (!fs.existsSync(源目录)) throw new Error("未找到 node_modules/katex，请先运行 pnpm i");

	const 脚本目标 = path.join(projectRoot, CONFIG.katexScriptPath),
		样式目标 = path.join(projectRoot, CONFIG.katexStylesheetPath),
		字体目录 = path.join(projectRoot, CONFIG.katexFontDir);

	fs.mkdirSync(path.dirname(脚本目标), { recursive: true });
	fs.copyFileSync(path.join(源目录, "katex.min.js"), 脚本目标);

	const 样式 = fs
		.readFileSync(path.join(源目录, "katex.min.css"), "utf-8")
		.replace(/,url\(fonts\/[\w-]+\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/g, "")
		.replaceAll("url(fonts/", "url(/font/");
	fs.writeFileSync(样式目标, 样式);

	fs.mkdirSync(字体目录, { recursive: true });
	const 源字体 = fs
		.readdirSync(path.join(源目录, "fonts"))
		.filter(文件 => 文件.endsWith(".woff2"));
	for (const 文件 of 源字体)
		fs.copyFileSync(path.join(源目录, "fonts", 文件), path.join(字体目录, 文件));
	// 升级 KaTeX 时上游可能改名或删除字体，残留文件会让人误以为仍被使用
	for (const 文件 of fs.readdirSync(字体目录))
		if (文件.startsWith("KaTeX_") && 文件.endsWith(".woff2") && !源字体.includes(文件))
			fs.unlinkSync(path.join(字体目录, 文件));
}

// ==================== 主流程 ====================

/**
 * 构建主流程：按命令行参数依次执行选定的任务
 * 不带参数时执行全部任务：构建博客 → 获取网易云歌单
 * @returns {Promise<void>}
 */
async function main() {
	const 原始参数 = process.argv.slice(2);
	const 跳过图片优化 = 原始参数.includes("--no-img");
	const 任务集 = 解析任务参数(原始参数.filter(参数 => 参数 !== "--no-img"));

	if (任务集.has("blog")) {
		if (!跳过图片优化) {
			console.log("Optimizing blog images...");
			await 优化博文图片();
		}
		console.log("Syncing file states...");
		const fileStates = syncFileStates();

		// 先同步 KaTeX 资源：文章页会按需引用 katex.min.css，资源缺失时渲染出的页面会 404
		syncKatexAssets();

		const template = loadTemplate();
		const builder = new ArticleBuilder(template);

		const entries = fs.readdirSync(CONFIG.blogDir);
		/** @type {构建结果[]} 解析完成、等待渲染的文章 */
		const 待渲染文章 = [];
		for (const entry of entries) {
			if (是否保留文章(entry, projectRoot)) continue;
			const article = builder.build(entry);
			if (article) 待渲染文章.push(article);
		}

		// 先集中解析所有文章内嵌小组件引用的歌曲（查缓存 / 请求接口），渲染时再注入对应文章
		const 歌曲表 = await 解析博文歌曲(待渲染文章.flatMap(文章 => 文章.歌单ids));

		// 歌曲详情就绪后为小组件注入回退文字，文章页与 blog.json 共用同一份 HTML
		for (const 文章 of 待渲染文章) 注入小组件回退文字(文章, 歌曲表);

		/** @type {文章元数据[]} 构建完成的文章列表 */
		const articles = [];
		for (const article of 待渲染文章) {
			console.log(`Building: ${article.meta.id}`);
			const meta = builder.renderPage(article, 歌曲表);
			articles.push({ ...meta, html: article.processedHtml });
		}

		console.log("Generating aggregate files...");
		const generator = new SiteGenerator(articles, fileStates);
		generator.generateJson();
		// blog.json 已落盘，此时才能基于它同步 blog.html 的内容状态
		syncBlogPageState(fileStates);
		generator.generateRss();
		generator.generateSitemap();
		generator.generateBlogIndex();
	}

	if (任务集.has("playlist")) await fetchNeteasePlaylist();
	console.log("Done!");
}

if (require.main === module) main().catch(console.error);

module.exports = { processArticleImages, processArticleTables };
