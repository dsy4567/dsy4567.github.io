/* Copyright (c) 2026 dsy4567, view license at <https://github.com/dsy4567/dsy4567.github.io/blob/main/LICENSE.md> */
// @ts-check

/**
 * 博文图片优化：
 * - 为 Markdown 图片与 HTML <img> 的 alt 自动补 `s:宽x高` 尺寸前缀（已有则保留）
 * - 把文章目录内的 jpg/jpeg/png 转为 webp 并改写引用（含 <img src>），转换后删除原图
 * - HTML <img> 已写死 width/height 时只转换不补 s:，避免构建时被自然尺寸覆盖
 * - 目标 webp 已存在时先判内容是否等价，不等价则用内容哈希后缀避免覆盖
 * - 修改/删除源文件前，把原文件按相对路径备份到 _build_backup/blog/<id>/（直接覆盖）
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { 读取保留文章ids } = require("./reserved-articles.js");

const 默认项目根目录 = path.resolve(__dirname, "../");

/** 需要转换为 webp 的扩展名 */
const 可转换扩展名 = new Set([".jpg", ".jpeg", ".png"]);
/** webp 编码质量 */
const webp质量 = 85;
/** Markdown 图片语法 ![alt](url "title")，分组：开头 / alt / 中间 / 地址 / 结尾 */
const Markdown图片正则 =
	/(!\[)([^\]]*)(\]\(\s*)(<[^>]+>|[^\s)]+)((?:\s+(?:"[^"]*"|'[^']*'))?\s*\))/g;
/** HTML 图片标签整体，用于提取 src / alt / width / height 属性 */
const HTML图片标签正则 = /<img\b[^>]*>/gi;
/** alt 尺寸前缀语法，与 tools/build.js 的 parseImageSize 保持一致 */
const 尺寸前缀正则 = /^s:[0-9]+(?:\.[0-9]+)?x[0-9]+(?:\.[0-9]+)?/i;
/** alt 跳过压缩标记：位于 alt 开头（可在 s:宽x高 前缀之后），如 `n: 描述` */
const 跳过压缩正则 =
	/^(?:s:[0-9]+(?:\.[0-9]+)?x[0-9]+(?:\.[0-9]+)?\s*)?n:/i;

// ==================== Markdown 代码块拆分（与 issue-to-blog.js 保持一致）====================

/**
 * 按围栏代码块拆分文本：代码块行整段标记为代码，不参与图片处理
 * @param {string} 文本 - Markdown 文本
 * @returns {{ 文本: string, 是代码: boolean }[]}
 */
function 拆分围栏代码块(文本) {
	/** @type {{ 文本: string, 是代码: boolean }[]} */
	const 片段列表 = [];
	let 普通文本 = "";
	let 围栏 = "";
	const 行列表 = 文本.split("\n");
	for (let 索引 = 0; 索引 < 行列表.length; 索引++) {
		const 行 = 行列表[索引];
		const 换行 = 索引 < 行列表.length - 1 ? "\n" : "";
		const 开头匹配 = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(行);
		if (!围栏) {
			if (!开头匹配) {
				普通文本 += 行 + 换行;
				continue;
			}
			if (普通文本) {
				片段列表.push({ 文本: 普通文本, 是代码: false });
				普通文本 = "";
			}
			围栏 = 开头匹配[1];
			片段列表.push({ 文本: 行 + 换行, 是代码: true });
		} else {
			片段列表.push({ 文本: 行 + 换行, 是代码: true });
			const 结束匹配 = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(行);
			if (结束匹配 && 结束匹配[1][0] === 围栏[0] && 结束匹配[1].length >= 围栏.length)
				围栏 = "";
		}
	}
	if (普通文本) 片段列表.push({ 文本: 普通文本, 是代码: false });
	return 片段列表;
}

/**
 * 按行内代码拆分文本：成对反引号包裹的内容标记为代码
 * @param {string} 文本 - 非围栏代码块文本
 * @returns {{ 文本: string, 是代码: boolean }[]}
 */
function 拆分行内代码(文本) {
	/** @type {{ 文本: string, 是代码: boolean }[]} */
	const 片段列表 = [];
	let 起始 = 0;
	let 索引 = 0;
	while (索引 < 文本.length) {
		if (文本[索引] !== "`") {
			索引++;
			continue;
		}
		let 反引号数 = 1;
		while (文本[索引 + 反引号数] === "`") 反引号数++;
		let 结束位置 = -1;
		let 查找位置 = 索引 + 反引号数;
		while (查找位置 < 文本.length) {
			if (文本[查找位置] !== "`") {
				查找位置++;
				continue;
			}
			let 结束反引号数 = 1;
			while (文本[查找位置 + 结束反引号数] === "`") 结束反引号数++;
			if (结束反引号数 === 反引号数) {
				结束位置 = 查找位置;
				break;
			}
			查找位置 += 结束反引号数;
		}
		if (结束位置 === -1) {
			// 未配对的反引号按普通文本处理
			索引 += 反引号数;
			continue;
		}
		if (索引 > 起始) 片段列表.push({ 文本: 文本.slice(起始, 索引), 是代码: false });
		片段列表.push({ 文本: 文本.slice(索引, 结束位置 + 反引号数), 是代码: true });
		索引 = 结束位置 + 反引号数;
		起始 = 索引;
	}
	if (起始 < 文本.length) 片段列表.push({ 文本: 文本.slice(起始), 是代码: false });
	return 片段列表;
}

/**
 * 仅对非代码文本执行处理，围栏代码块与行内代码原样保留
 * @param {string} 文本 - Markdown 文本
 * @param {(片段: string) => string} 处理函数 - 非代码片段处理函数
 * @returns {string}
 */
function 处理非代码文本(文本, 处理函数) {
	let 结果 = "";
	for (const 围栏片段 of 拆分围栏代码块(文本)) {
		if (围栏片段.是代码) {
			结果 += 围栏片段.文本;
			continue;
		}
		for (const 行内片段 of 拆分行内代码(围栏片段.文本))
			结果 += 行内片段.是代码 ? 行内片段.文本 : 处理函数(行内片段.文本);
	}
	return 结果;
}

// ==================== HTML 标签属性 ====================

/**
 * 读取 HTML 标签中的属性值（要求属性名前有空白，忽略 data-alt 之类的近似属性名）
 * @param {string} 标签 - 标签文本，如 <img src="..." alt="...">
 * @param {string} 属性名 - 属性名，如 src / alt
 * @returns {string} 属性值，缺失时为空字符串
 */
function 读取标签属性(标签, 属性名) {
	const 匹配 = new RegExp(
		`(?:^|\\s)${属性名}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^"'>\\s]+))`,
		"i"
	).exec(标签);
	if (!匹配) return "";
	return 匹配[1] ?? 匹配[2] ?? 匹配[3] ?? "";
}

/**
 * 写入 HTML 标签属性：已存在则替换其值（保留原引号风格），不存在则插入到标签闭合前
 * @param {string} 标签 - 标签文本
 * @param {string} 属性名 - 属性名
 * @param {string} 新值 - 新属性值
 * @returns {string} 修改后的标签
 */
function 设置标签属性(标签, 属性名, 新值) {
	const 属性正则 = new RegExp(
		`(\\s${属性名}\\s*=\\s*)(?:"([^"]*)"|'([^']*)'|([^"'>\\s]+))`,
		"i"
	);
	const 匹配 = 属性正则.exec(标签);
	if (匹配) {
		const 值起始 = 匹配.index + 匹配[1].length;
		const 原引号 = 标签[值起始];
		// 原本带引号则沿用；原本无引号时仅在新值含空白或引号时补双引号
		let 分隔 = "";
		if (原引号 === '"' || 原引号 === "'") 分隔 = 原引号;
		else if (/[\s"']/.test(新值)) 分隔 = '"';
		const 值长度 = 匹配[0].length - 匹配[1].length;
		return 标签.slice(0, 值起始) + 分隔 + 新值 + 分隔 + 标签.slice(值起始 + 值长度);
	}
	const 闭合匹配 = /(\s*\/?>)$/.exec(标签);
	if (!闭合匹配) return 标签;
	return 标签.slice(0, 闭合匹配.index) + ` ${属性名}="${新值}"` + 闭合匹配[1];
}

// ==================== 地址解析 ====================

/**
 * 解析 Markdown 图片地址，判断其是否指向当前文章目录内的本地文件
 * @param {string} 地址 - 图片地址（不含尖括号）
 * @param {string} 文章id - 文章目录名
 * @param {string} 文章目录 - 文章目录绝对路径
 * @returns {{
 *   本地路径: string,
 *   相对路径: string,
 *   文件名: string,
 *   原始文件名: string,
 *   扩展名: string,
 *   地址前缀: string,
 *   地址后缀: string
 * } | null} 非本文章本地图片时返回 null
 */
function 解析本地图片地址(地址, 文章id, 文章目录) {
	let 路径部分 = 地址;
	let 原点 = "";
	let 后缀 = "";
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(地址)) {
		/** @type {URL} */
		let url;
		try {
			url = new URL(地址);
		} catch {
			return null;
		}
		if (url.protocol !== "https:" && url.protocol !== "http:") return null;
		if (url.hostname !== "dsy4567.icu" && url.hostname !== "dsy4567.github.io") return null;
		原点 = url.origin;
		路径部分 = url.pathname;
		后缀 = url.search + url.hash;
	} else {
		const 切分 = /^([^?#]*)([?#].*)?$/.exec(地址);
		if (!切分) return null;
		路径部分 = 切分[1];
		后缀 = 切分[2] || "";
		// 协议相对地址等不属于站内本地图片
		if (路径部分.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(路径部分)) return null;
	}

	const 文章前缀 = `/blog/${文章id}/`;
	let 相对路径;
	if (路径部分.startsWith(文章前缀))
		相对路径 = 路径部分.slice(文章前缀.length);
	else if (!原点 && !路径部分.startsWith("/"))
		相对路径 = 路径部分;
	else return null;

	let 解码路径;
	try {
		解码路径 = decodeURIComponent(相对路径);
	} catch {
		return null;
	}
	const 规范化 = path.posix.normalize(解码路径);
	if (!规范化 || 规范化 === "." || 规范化.startsWith("../") || 规范化.startsWith("/")) return null;
	const 文件名 = path.posix.basename(规范化);
	if (!文件名) return null;
	const 本地路径 = path.resolve(文章目录, 规范化);
	if (!本地路径.startsWith(path.resolve(文章目录) + path.sep)) return null;

	const 最后斜杠 = 路径部分.lastIndexOf("/");
	const 路径前缀 = 最后斜杠 === -1 ? "" : 路径部分.slice(0, 最后斜杠 + 1);
	return {
		本地路径,
		相对路径: 规范化,
		文件名,
		原始文件名: 路径部分.slice(最后斜杠 + 1),
		扩展名: path.extname(文件名).toLowerCase(),
		地址前缀: 原点 + 路径前缀,
		地址后缀: 后缀,
	};
}

/**
 * 按原地址的编码风格生成新地址：只替换文件名部分，保留原本的百分号编码形式
 * @param {{
 *   地址前缀: string,
 *   地址后缀: string,
 *   文件名: string,
 *   原始文件名: string
 * }} 解析 - 地址解析结果
 * @param {string} 新文件名 - 转换/改名后的文件名（解码形式）
 * @returns {string}
 */
function 生成新地址(解析, 新文件名) {
	const 原基础名 = path.posix.basename(解析.文件名, path.posix.extname(解析.文件名));
	const 点位置 = 解析.原始文件名.lastIndexOf(".");
	const 原始基础名 = 点位置 === -1 ? 解析.原始文件名 : 解析.原始文件名.slice(0, 点位置);
	const 新文件名部分 = 新文件名.startsWith(原基础名)
		? 原始基础名 + 新文件名.slice(原基础名.length)
		: encodeURIComponent(新文件名);
	return 解析.地址前缀 + 新文件名部分 + 解析.地址后缀;
}

// ==================== 图片转换 ====================

/**
 * 应用 EXIF 方向后计算展示尺寸：方向 5~8 表示旋转 90 度，宽高互换
 * @param {import("sharp").Metadata} 元数据 - sharp 读取的图片元数据
 * @returns {{ 宽: number, 高: number } | null}
 */
function 取展示尺寸(元数据) {
	const 宽 = 元数据.width,
		高 = 元数据.height;
	if (!宽 || !高) return null;
	const 方向 = 元数据.orientation;
	if (方向 && 方向 >= 5 && 方向 <= 8) return { 宽: 高, 高: 宽 };
	return { 宽, 高 };
}

/**
 * 读取图片尺寸与内容，并转出 webp 数据
 * @param {string} 本地路径 - 源图片路径
 * @param {boolean} 是否转换 - 为 false 时只读取尺寸与原始数据
 * @returns {Promise<{ 原图数据: Buffer, webp数据: Buffer | null, 宽: number, 高: number }>}
 */
async function 读取图片(本地路径, 是否转换) {
	const 原图数据 = fs.readFileSync(本地路径);
	const 元数据 = await sharp(原图数据).metadata();
	const 尺寸 = 取展示尺寸(元数据);
	if (!尺寸) throw new Error("无法读取图片尺寸");
	const webp数据 = 是否转换
		? await sharp(原图数据).rotate().webp({ quality: webp质量 }).toBuffer()
		: null;
	return { 原图数据, webp数据, ...尺寸 };
}

// ==================== 目标文件占用 ====================

/**
 * 目录条目缓存：目录绝对路径 → (小写文件名 → 实际文件名)
 * @type {Map<string, Map<string, string>>}
 */
const 目录索引缓存 = new Map();

/**
 * 读取目录条目索引（大小写不敏感查找，避免跨平台大小写冲突）
 * @param {string} 目录 - 目录绝对路径
 * @returns {Map<string, string>}
 */
function 获取目录索引(目录) {
	const 已缓存 = 目录索引缓存.get(目录);
	if (已缓存) return 已缓存;
	/** @type {Map<string, string>} */
	const 索引 = new Map();
	/** @type {string[]} */
	let 条目 = [];
	try {
		条目 = fs.readdirSync(目录);
	} catch {}
	for (const 名称 of 条目) 索引.set(名称.toLowerCase(), 名称);
	目录索引缓存.set(目录, 索引);
	return 索引;
}

/**
 * 尝试占用目标文件名：
 * - 目标空闲：登记到本次待写入列表，返回占用结果
 * - 目标已存在或本次已计划写入且内容等价：复用现有目标，不重复写入
 * - 目标已存在且内容不同：返回 null，由调用方改用哈希后缀名
 * @param {{
 *   目录: string,
 *   文件名: string,
 *   数据: Buffer,
 *   新建表: Map<string, Map<string, { 文件名: string, 数据: Buffer }>>,
 *   待写入: { 路径: string, 数据: Buffer }[]
 * }} 参数
 * @returns {{ 文件名: string, 需写入: boolean } | null}
 */
function 尝试占用目标({ 目录, 文件名, 数据, 新建表, 待写入 }) {
	const 键 = 文件名.toLowerCase();
	let 新建 = 新建表.get(目录);
	if (!新建) {
		新建 = new Map();
		新建表.set(目录, 新建);
	}
	const 已计划 = 新建.get(键);
	if (已计划) {
		if (!已计划.数据.equals(数据)) return null;
		return { 文件名: 已计划.文件名, 需写入: false };
	}
	const 已有文件名 = 获取目录索引(目录).get(键);
	if (已有文件名) {
		let 已有数据;
		try {
			已有数据 = fs.readFileSync(path.join(目录, 已有文件名));
		} catch {
			return null;
		}
		if (!已有数据.equals(数据)) return null;
		return { 文件名: 已有文件名, 需写入: false };
	}
	新建.set(键, { 文件名, 数据 });
	待写入.push({ 路径: path.join(目录, 文件名), 数据 });
	return { 文件名, 需写入: true };
}

/**
 * 为转换后的图片确定目标文件名：优先同名 .webp，冲突时依次尝试内容哈希后缀
 * @param {{
 *   目录: string,
 *   基础名: string,
 *   原图数据: Buffer,
 *   webp数据: Buffer,
 *   新建表: Map<string, Map<string, { 文件名: string, 数据: Buffer }>>,
 *   待写入: { 路径: string, 数据: Buffer }[]
 * }} 参数
 * @returns {{ 文件名: string, 需写入: boolean }}
 */
function 确定目标文件名({ 目录, 基础名, 原图数据, webp数据, 新建表, 待写入 }) {
	const 首选 = 尝试占用目标({
		目录,
		文件名: `${基础名}.webp`,
		数据: webp数据,
		新建表,
		待写入,
	});
	if (首选) return 首选;
	const 哈希 = crypto.createHash("sha256").update(原图数据).digest("hex");
	for (let 长度 = 8; 长度 <= 哈希.length; 长度 += 8) {
		const 尝试 = 尝试占用目标({
			目录,
			文件名: `${基础名}-${哈希.slice(0, 长度)}.webp`,
			数据: webp数据,
			新建表,
			待写入,
		});
		if (尝试) return 尝试;
	}
	for (let 序号 = 1; ; 序号++) {
		const 尝试 = 尝试占用目标({
			目录,
			文件名: `${基础名}-${哈希}-${序号}.webp`,
			数据: webp数据,
			新建表,
			待写入,
		});
		if (尝试) return 尝试;
	}
}

// ==================== 文章处理 ====================

/**
 * @typedef {object} 转换结果
 * @property {string} 新文件名 - 转换/复用后的目标文件名
 * @property {number} 宽
 * @property {number} 高
 */

/**
 * 处理单篇文章：优化图片、改写 index.md 与 article.json 的封面，并备份被改动的原始文件
 * @param {string} 文章id - 文章目录名
 * @param {string} 文章目录 - 文章目录绝对路径
 * @param {string} 备份根目录 - _build_backup 绝对路径
 * @returns {Promise<void>}
 */
async function 处理文章(文章id, 文章目录, 备份根目录) {
	const mdPath = path.join(文章目录, "index.md");
	const metaPath = path.join(文章目录, "article.json");
	const 原md = fs.readFileSync(mdPath, "utf-8");

	// 1. 收集文章目录内的本地图片引用（Markdown 与 HTML <img>，忽略代码块与行内代码）
	/** @type {Map<string, NonNullable<ReturnType<typeof 解析本地图片地址>>>} */
	const 引用表 = new Map();
	/** @type {Set<string>} 带 n: 标记、要求跳过 webp 转换的图片（按本地路径去重） */
	const 禁用压缩集合 = new Set();
	处理非代码文本(原md, 片段 => {
		for (const 匹配 of 片段.matchAll(Markdown图片正则)) {
			const 原始地址 = 匹配[4];
			const 裸地址 =
				原始地址.startsWith("<") && 原始地址.endsWith(">")
					? 原始地址.slice(1, -1)
					: 原始地址;
			const 解析 = 解析本地图片地址(裸地址, 文章id, 文章目录);
			if (!解析 || !fs.existsSync(解析.本地路径)) continue;
			if (跳过压缩正则.test(匹配[2])) 禁用压缩集合.add(解析.本地路径);
			if (!引用表.has(解析.本地路径)) 引用表.set(解析.本地路径, 解析);
		}
		for (const 匹配 of 片段.matchAll(HTML图片标签正则)) {
			const 裸地址 = 读取标签属性(匹配[0], "src");
			if (!裸地址) continue;
			const 解析 = 解析本地图片地址(裸地址, 文章id, 文章目录);
			if (!解析 || !fs.existsSync(解析.本地路径)) continue;
			if (跳过压缩正则.test(读取标签属性(匹配[0], "alt"))) 禁用压缩集合.add(解析.本地路径);
			if (!引用表.has(解析.本地路径)) 引用表.set(解析.本地路径, 解析);
		}
		return 片段;
	});

	/** @type {Map<string, 转换结果>} 本地路径 → 转换结果 */
	const 转换表 = new Map();
	/** @type {Map<string, Map<string, { 文件名: string, 数据: Buffer }>>} 目录 → (小写文件名 → 计划写入) */
	const 新建表 = new Map();
	/** @type {{ 路径: string, 数据: Buffer }[]} */
	const 待写入 = [];
	/** @type {{ 本地路径: string, 相对路径: string, 原图数据: Buffer }[]} */
	const 待删除源图 = [];
	/** @type {Map<string, number>} 本地路径 → 引用被改写的次数 */
	const 改写计数 = new Map();

	for (const [本地路径, 解析] of 引用表)
		try {
			// 已是 webp 或带 n: 标记：只读尺寸补 s:，保持原文件与原地址不动
			if (解析.扩展名 === ".webp" || 禁用压缩集合.has(本地路径)) {
				const { 宽, 高 } = await 读取图片(本地路径, false);
				转换表.set(本地路径, { 新文件名: 解析.文件名, 宽, 高 });
				continue;
			}
			if (!可转换扩展名.has(解析.扩展名)) continue;

			const { 原图数据, webp数据, 宽, 高 } = await 读取图片(本地路径, true);
			const 目录 = path.dirname(本地路径);
			const 基础名 = path.basename(解析.文件名, path.extname(解析.文件名));
			const 目标 = 确定目标文件名({
				目录,
				基础名,
				原图数据,
				webp数据: /** @type {Buffer} */ (webp数据),
				新建表,
				待写入,
			});
			转换表.set(本地路径, { 新文件名: 目标.文件名, 宽, 高 });
			待删除源图.push({ 本地路径, 相对路径: 解析.相对路径, 原图数据 });
			if (目标.需写入)
				console.log(
					`优化图片：blog/${文章id}/${解析.相对路径} → ${目标.文件名}（${宽}x${高}）`
				);
		} catch (错误) {
			console.warn(
				`跳过图片 blog/${文章id}/${解析.相对路径}：${
					错误 instanceof Error ? 错误.message : String(错误)
				}`
			);
		}

	// 2. 改写 Markdown 与 HTML <img>：补 s:宽x高、替换图片地址
	const 新md = 处理非代码文本(原md, 片段 => {
		const 替换后 = 片段.replace(Markdown图片正则, (整体, 开头, alt, 中间, 原始地址, 结尾) => {
			const 地址有角括号 = 原始地址.startsWith("<") && 原始地址.endsWith(">");
			const 裸地址 = 地址有角括号 ? 原始地址.slice(1, -1) : 原始地址;
			const 解析 = 解析本地图片地址(裸地址, 文章id, 文章目录);
			if (!解析) return 整体;
			const 结果 = 转换表.get(解析.本地路径);
			if (!结果) return 整体;

			let 新alt = alt;
			if (!尺寸前缀正则.test(alt))
				新alt = `s:${结果.宽}x${结果.高}${alt ? ` ${alt}` : ""}`;
			let 新裸地址 = 裸地址;
			if (结果.新文件名 !== 解析.文件名) {
				新裸地址 = 生成新地址(解析, 结果.新文件名);
				改写计数.set(解析.本地路径, (改写计数.get(解析.本地路径) || 0) + 1);
			}
			if (新alt === alt && 新裸地址 === 裸地址) return 整体;
			return `${开头}${新alt}${中间}${地址有角括号 ? `<${新裸地址}>` : 新裸地址}${结尾}`;
		});
		return 替换后.replace(HTML图片标签正则, 标签 => {
			const 裸地址 = 读取标签属性(标签, "src");
			if (!裸地址) return 标签;
			const 解析 = 解析本地图片地址(裸地址, 文章id, 文章目录);
			if (!解析) return 标签;
			const 结果 = 转换表.get(解析.本地路径);
			if (!结果) return 标签;

			let 新标签 = 标签;
			if (结果.新文件名 !== 解析.文件名) {
				新标签 = 设置标签属性(新标签, "src", 生成新地址(解析, 结果.新文件名));
				改写计数.set(解析.本地路径, (改写计数.get(解析.本地路径) || 0) + 1);
			}
			// 已写死 width/height 的标签尊重作者设定的显示尺寸：补 s: 会在构建时被自然尺寸覆盖
			const 当前alt = 读取标签属性(新标签, "alt");
			const 已有尺寸 = 读取标签属性(新标签, "width") || 读取标签属性(新标签, "height");
			if (!已有尺寸 && !尺寸前缀正则.test(当前alt))
				新标签 = 设置标签属性(
					新标签,
					"alt",
					`s:${结果.宽}x${结果.高}${当前alt ? ` ${当前alt}` : ""}`
				);
			return 新标签;
		});
	});

	// 3. 改写 article.json 的 cover（若指向被转换的图片）
	/** @type {string | null} */
	let 原json = null;
	/** @type {string | null} */
	let 新json = null;
	if (fs.existsSync(metaPath)) {
		原json = fs.readFileSync(metaPath, "utf-8");
		新json = 原json.replace(/("cover"\s*:\s*)"((?:[^"\\]|\\.)*)"/, (整体, 前缀, 值文本) => {
			let 封面;
			try {
				封面 = JSON.parse(`"${值文本}"`);
			} catch {
				return 整体;
			}
			if (typeof 封面 !== "string") return 整体;
			const 解析 = 解析本地图片地址(封面, 文章id, 文章目录);
			if (!解析) return 整体;
			const 结果 = 转换表.get(解析.本地路径);
			if (!结果 || 结果.新文件名 === 解析.文件名) return 整体;
			const 新封面 = 生成新地址(解析, 结果.新文件名);
			return `${前缀}${JSON.stringify(新封面)}`;
		});
	}

	const md已改 = 新md !== 原md;
	const json已改 = 新json !== null && 新json !== 原json;

	// 4. 备份（直接覆盖）：仅备份本次会被修改或删除的文件
	if (md已改) 写入备份(备份根目录, 文章id, "index.md", 原md);
	if (json已改) 写入备份(备份根目录, 文章id, "article.json", /** @type {string} */ (原json));
	for (const 源图 of 待删除源图) {
		// 仅当引用确实被改写（index.md 有变化）时才删除源图并备份
		if (!md已改 || !改写计数.get(源图.本地路径)) continue;
		写入备份(备份根目录, 文章id, 源图.相对路径, 源图.原图数据);
	}

	// 5. 写入新 webp 与改写后的源文件，最后删除已替换的源图
	if (md已改) {
		for (const 文件 of 待写入) {
			fs.mkdirSync(path.dirname(文件.路径), { recursive: true });
			fs.writeFileSync(文件.路径, 文件.数据);
		}
		fs.writeFileSync(mdPath, 新md);
	}
	if (json已改) fs.writeFileSync(metaPath, /** @type {string} */ (新json));
	if (md已改)
		for (const 源图 of 待删除源图) {
			if (!改写计数.get(源图.本地路径)) continue;
			try {
				fs.unlinkSync(源图.本地路径);
			} catch (错误) {
				console.warn(
					`删除源图失败 blog/${文章id}/${源图.相对路径}：${
						错误 instanceof Error ? 错误.message : String(错误)
					}`
				);
			}
		}
}

/**
 * 把原始文件按相对路径写入备份目录（已存在则直接覆盖）
 * @param {string} 备份根目录 - _build_backup 绝对路径
 * @param {string} 文章id - 文章目录名
 * @param {string} 相对路径 - 相对文章目录的路径（posix 分隔符）
 * @param {string | Buffer} 内容 - 备份内容
 * @returns {void}
 */
function 写入备份(备份根目录, 文章id, 相对路径, 内容) {
	const 目标路径 = path.join(备份根目录, "blog", 文章id, 相对路径);
	fs.mkdirSync(path.dirname(目标路径), { recursive: true });
	fs.writeFileSync(目标路径, 内容);
}

/**
 * 优化博文图片
 * @param {{ 根目录?: string, 文章id列表?: string[] }} [选项]
 *   根目录可注入（便于测试）；文章id列表用于只处理指定文章（测试脚本处理保留 id 时使用），
 *   未指定时按目录扫描并跳过 tools/reserved-article-ids.json 登记的保留文章
 * @returns {Promise<void>}
 */
async function 优化博文图片({ 根目录 = 默认项目根目录, 文章id列表 } = {}) {
	const 博客目录 = path.join(根目录, "blog");
	const 备份根目录 = path.join(根目录, "_build_backup");
	if (文章id列表) {
		for (const 文章id of 文章id列表) {
			const 文章目录 = path.join(博客目录, 文章id);
			if (!fs.existsSync(path.join(文章目录, "index.md"))) continue;
			await 处理文章(文章id, 文章目录, 备份根目录);
		}
		return;
	}
	/** @type {import("node:fs").Dirent[]} */
	let 条目列表 = [];
	try {
		条目列表 = fs.readdirSync(博客目录, { withFileTypes: true });
	} catch {
		return;
	}
	const 保留文章ids = 读取保留文章ids(根目录);
	for (const 条目 of 条目列表) {
		if (!条目.isDirectory() || 保留文章ids.has(条目.name)) continue;
		const 文章目录 = path.join(博客目录, 条目.name);
		if (!fs.existsSync(path.join(文章目录, "index.md"))) continue;
		await 处理文章(条目.name, 文章目录, 备份根目录);
	}
}

module.exports = { 优化博文图片 };

if (require.main === module)
	优化博文图片().catch(错误 => {
		console.error(错误);
		process.exitCode = 1;
	});
