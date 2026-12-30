/* Copyright (c) 2026 dsy4567, view license at <https://github.com/dsy4567/dsy4567.github.io/blob/main/LICENSE.md> */
// @ts-check

/**
 * 独立 CLI：从私有写作仓库读取 Issue，校验后发布或更新博客文章并构建。
 * - 只能手动运行：pnpm run issue-to-blog -- <Issue 编号>（等价于 node tools/issue-to-blog.js <Issue 编号>）
 * - 支持 --dry-run（或 -n）：完整执行校验与图片下载，但不写入任何文件、不构建博客
 * - 支持 --force：忽略 Issue 标签与元数据 allowPublish 检查
 * - Issue 通过 gh CLI 获取：开发机使用本机 gh 登录，Actions 通过 GH_TOKEN 环境变量鉴权
 * - 本脚本不负责推送，推送由 Actions workflow 在构建成功后执行
 * - 命中白名单的图片链接（GitHub 图床、amazonaws.com 等）会下载到 blog/<id>/img/ 并改写为站内路径，其余保留外链
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const axios = require("axios");
const { 解析文章元数据 } = require("../js/lib/issue-meta.js");
const { 是否保留文章 } = require("./reserved-articles.js");

// ==================== 配置 ====================

const CONFIG = {
	/** 写作源仓库（私有） */
	源仓库: "dsy4567/blog-draft",
	/** 允许发布的 GitHub 用户数字 uid */
	允许发布者uid: [84607814],
	/** 必须包含的 Issue 标签 */
	必须标签: "可发布",
	/** 包含即拒绝的 Issue 标签 */
	禁止标签: "已锁定",
	/** 正文最大字符数，防止误贴超大内容 */
	最大正文长度: 200000,
	/** 单张转储图片大小上限（字节），默认 3MB */
	图片大小上限: 3 * 1024 * 1024,
	/** 图片下载超时（毫秒） */
	图片下载超时: 30 * 1000,
	/** 图片下载最大重定向次数 */
	图片最大重定向次数: 5,
	/**
	 * 图片转储白名单：仅命中者下载为站内文件，未命中保留原外链。
	 * 主机以 *. 开头时匹配其子域；路径前缀可选。
	 */
	图片白名单: [
		{ 主机: "github.com", 路径前缀: "/user-attachments/" },
		{ 主机: "*.githubusercontent.com" },
		{ 主机: "*.amazonaws.com" },
	],
};

const 项目根目录 = path.resolve(__dirname, "../");
const 博客目录 = path.join(项目根目录, "blog");

/**
 * @typedef {object} 文章元数据字段
 * @property {string} id
 * @property {boolean} allowPublish
 * @property {string[]} [tags]
 * @property {string} [cover]
 * @property {number} [comment_issue]
 * @property {string} [date]
 * @property {boolean} [hidden]
 * @property {string} [url]
 * @property {string[]} [scripts]
 * @property {string[]} [styles]
 */

// ==================== gh CLI ====================

/**
 * 通过 gh CLI 调用 GitHub API 获取 Issue 详情
 * @param {number} 编号 - Issue 编号
 * @returns {any} Issue JSON
 */
function 获取Issue(编号) {
	let 输出;
	try {
		输出 = execFileSync("gh", ["api", `repos/${CONFIG.源仓库}/issues/${编号}`], {
			encoding: "utf-8",
			maxBuffer: 20 * 1024 * 1024,
		});
	} catch (错误) {
		const 详情 =
			/** @type {any} */ (错误).stderr?.toString().trim() ||
			(错误 instanceof Error ? 错误.message : String(错误));
		throw new Error(`读取 ${CONFIG.源仓库} Issue #${编号} 失败：${详情}`);
	}
	try {
		return JSON.parse(输出);
	} catch (_错误) {
		throw new Error(`gh api 返回的 Issue #${编号} 不是合法 JSON`);
	}
}

// ==================== GitHub 令牌 ====================

/** 缓存的令牌查询结果，undefined 表示尚未查询，null 表示不可用 */
let 缓存的GitHub令牌 = /** @type {string | null | undefined} */ (undefined);

/**
 * 获取访问 GitHub 图床所需的令牌：优先环境变量，其次本机 gh 登录态
 * @returns {string | null} 令牌，不可用时为 null
 */
function 获取GitHub令牌() {
	if (缓存的GitHub令牌 !== undefined) return 缓存的GitHub令牌;
	const 环境令牌 = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
	if (环境令牌) return (缓存的GitHub令牌 = 环境令牌);
	try {
		// 只取标准输出：gh 会在标准错误输出令牌过期提醒，不需要展示
		缓存的GitHub令牌 =
			execFileSync("gh", ["auth", "token"], {
				encoding: "utf-8",
				stdio: ["ignore", "pipe", "ignore"],
			}).trim() || null;
	} catch {
		缓存的GitHub令牌 = null;
	}
	return 缓存的GitHub令牌;
}

// ==================== 条件检查 ====================

/**
 * 校验时间字符串可被解析
 * @param {unknown} 值 - 时间字符串
 * @param {string} 名称 - 用于报错的字段名
 * @returns {Date}
 */
function 解析时间(值, 名称) {
	const 时间 = typeof 值 === "string" ? new Date(值) : new Date(NaN);
	if (Number.isNaN(时间.getTime())) throw new Error(`${名称} 不是合法时间：${String(值)}`);
	return 时间;
}

/**
 * 执行发布与更新共用的条件检查；不通过时汇总全部原因一次性抛出
 * @param {any} issue - gh API 返回的 Issue
 * @param {boolean} [忽略检查] - 为 true 时忽略标签与 allowPublish 检查
 * @returns {{ 元数据: 文章元数据字段, 正文: string }}
 */
function 检查Issue(issue, 忽略检查 = false) {
	/** @type {string[]} */
	const 错误列表 = [];

	const 发布者uid = issue?.user?.id;
	if (!CONFIG.允许发布者uid.includes(发布者uid))
		错误列表.push(`发布者 uid 不在白名单（当前：${发布者uid ?? "未知"}）`);

	if (!忽略检查) {
		const 标签 = Array.isArray(issue?.labels)
			? issue.labels.map(/** @param {any} 标签 */ 标签 => 标签?.name ?? 标签)
			: [];
		if (!标签.includes(CONFIG.必须标签)) 错误列表.push(`缺少必需标签「${CONFIG.必须标签}」`);
		if (标签.includes(CONFIG.禁止标签)) 错误列表.push(`包含禁止标签「${CONFIG.禁止标签}」`);
	}
	if (issue?.state !== "open") 错误列表.push(`Issue 未处于 open 状态（当前：${issue?.state}）`);

	const 正文 = typeof issue?.body === "string" ? issue.body : "";
	if (!正文.trim()) 错误列表.push("Issue 正文为空");
	else if (正文.length > CONFIG.最大正文长度)
		错误列表.push(`Issue 正文超过长度上限（${正文.length} > ${CONFIG.最大正文长度}）`);

	/** @type {文章元数据字段 | null} */
	let 元数据 = null;
	/** @type {string} */
	let 解析正文 = "";
	if (正文.trim())
		try {
			const 解析结果 = 解析文章元数据(正文);
			元数据 = 解析结果.元数据;
			解析正文 = 解析结果.正文;
		} catch (错误) {
			错误列表.push(错误 instanceof Error ? 错误.message : String(错误));
		}

	if (元数据?.id && 是否保留文章(元数据.id))
		错误列表.push(`文章 id 为保留 id（${元数据.id}），请换一个`);
	if (!忽略检查 && 元数据 && 元数据.allowPublish !== true)
		错误列表.push("元数据 allowPublish 不为 true");
	if (错误列表.length)
		throw new Error(`条件检查未通过：\n- ${错误列表.join("\n- ")}`);

	// 条件检查通过后元数据必然已解析成功
	return { 元数据: /** @type {文章元数据字段} */ (元数据), 正文: 解析正文 };
}

// ==================== 转换 ====================

/**
 * 按现有仓库风格序列化 article.json：制表符缩进，字符串数组内联
 * @param {Record<string, unknown>} 元数据 - 待写入的元数据对象
 * @returns {string}
 */
function 序列化文章元数据(元数据) {
	const 行 = Object.entries(元数据).map(([键, 值]) => {
		const 值文本 = Array.isArray(值)
			? `[${值.map(项 => JSON.stringify(项)).join(", ")}]`
			: JSON.stringify(值);
		return `\t${JSON.stringify(键)}: ${值文本}`;
	});
	return `{\n${行.join(",\n")}\n}\n`;
}

/**
 * 读取已有 article.json
 * @param {string} 路径 - article.json 路径
 * @returns {Record<string, any>}
 */
function 读取文章元数据(路径) {
	try {
		const 内容 = JSON.parse(fs.readFileSync(路径, "utf-8"));
		if (!内容 || typeof 内容 !== "object" || Array.isArray(内容))
			throw new Error("不是 JSON 对象");
		return 内容;
	} catch (错误) {
		throw new Error(
			`读取 ${path.relative(项目根目录, 路径)} 失败：${错误 instanceof Error ? 错误.message : String(错误)}`
		);
	}
}

/**
 * 按元数据与正文执行发布或更新，写入 blog/<id>/index.md 与 article.json
 * @param {number} issue编号 - Issue 编号
 * @param {any} issue - gh API 返回的 Issue
 * @param {文章元数据字段} 元数据 - 解析后的元数据
 * @param {string} 正文 - 去掉元数据块后的 Markdown 正文
 * @param {boolean} [预演] - 为 true 时只打印将执行的操作，不写入任何文件
 * @returns {Promise<{ 流程: "发布" | "更新", 文章id: string } | null>} null 表示无更新而跳过
 */
async function 转换文章(issue编号, issue, 元数据, 正文, 预演 = false) {
	const 文章id = 元数据.id;
	const 文章目录 = path.join(博客目录, 文章id);
	const mdPath = path.join(文章目录, "index.md");
	const metaPath = path.join(文章目录, "article.json");
	const 目录已存在 = fs.existsSync(文章目录);

	/** @type {Record<string, any> | null} */
	let 旧元数据 = null;
	if (目录已存在) {
		if (!fs.existsSync(mdPath) || !fs.existsSync(metaPath))
			throw new Error(`blog/${文章id} 目录已存在但缺少 index.md 或 article.json，拒绝覆盖`);
		旧元数据 = 读取文章元数据(metaPath);
		const 本地更新时间 = 解析时间(旧元数据.updated, `blog/${文章id}/article.json 的 updated`);
		const issue更新时间 = 解析时间(issue.updated_at, "Issue 的 updated_at");
		if (issue更新时间.getTime() <= 本地更新时间.getTime()) {
			console.log(
				`Issue #${issue编号} 最后更新时间（${issue.updated_at}）不晚于本地文章 ${文章id} 的 updated（${旧元数据.updated}），跳过更新`
			);
			return null;
		}
	}

	const { 正文: 转储后正文, 封面: 转储后封面 } = await 转储图片(
		文章id,
		文章目录,
		正文,
		元数据.cover,
		预演
	);

	/** @type {Record<string, any>} */
	const 新元数据 = {};
	if (!目录已存在) {
		const 发表时间 = 元数据.date ?? issue.created_at;
		解析时间(发表时间, "发布时间");
		新元数据.$schema = "../../schema/article.schema.json";
		新元数据.updated = 发表时间;
		新元数据.date = 发表时间;
		新元数据.issue = 元数据.comment_issue ?? null;
		新元数据.tags = 元数据.tags ?? [];
		if (元数据.hidden) 新元数据.hidden = true;
		if (元数据.cover !== undefined) 新元数据.cover = 转储后封面;
		if (元数据.url !== undefined) 新元数据.url = 元数据.url;
		if (元数据.scripts !== undefined) 新元数据.scripts = 元数据.scripts;
		if (元数据.styles !== undefined) 新元数据.styles = 元数据.styles;
	} else {
		const 旧 = /** @type {Record<string, any>} */ (旧元数据);
		for (const [键, 值] of Object.entries(旧)) 新元数据[键] = 值;
		// 更新只覆盖元数据块中明确给出的托管字段；$schema、date、updated 与本地交互资源保持不动
		if (元数据.tags !== undefined) 新元数据.tags = 元数据.tags;
		if (元数据.comment_issue !== undefined) 新元数据.issue = 元数据.comment_issue;
		if (元数据.cover !== undefined) 新元数据.cover = 转储后封面;
		if (元数据.hidden === true) 新元数据.hidden = true;
		else if (元数据.hidden === false) delete 新元数据.hidden;
		if (元数据.url !== undefined) 新元数据.url = 元数据.url;
		if (元数据.scripts !== undefined) 新元数据.scripts = 元数据.scripts;
		if (元数据.styles !== undefined) 新元数据.styles = 元数据.styles;
	}

	const 流程 = 目录已存在 ? "更新" : "发布";
	const md内容 = `${转储后正文.trimEnd()}\n`;
	const json内容 = 序列化文章元数据(新元数据);

	if (预演) {
		console.log(`（预演）${流程}文章源文件：blog/${文章id}/index.md、article.json`);
		return { 流程, 文章id };
	}

	fs.mkdirSync(文章目录, { recursive: true });
	if (!fs.existsSync(mdPath) || fs.readFileSync(mdPath, "utf-8") !== md内容)
		fs.writeFileSync(mdPath, md内容);
	if (!fs.existsSync(metaPath) || fs.readFileSync(metaPath, "utf-8") !== json内容)
		fs.writeFileSync(metaPath, json内容);

	console.log(`${流程}文章源文件：blog/${文章id}/index.md、article.json`);
	return { 流程, 文章id };
}

// ==================== 图片转储 ====================

/** 常见图片类型对应的扩展名 */
const 内容类型扩展名 = {
	"image/jpeg": ".jpg",
	"image/png": ".png",
	"image/gif": ".gif",
	"image/webp": ".webp",
	"image/avif": ".avif",
	"image/svg+xml": ".svg",
	"image/bmp": ".bmp",
	"image/x-icon": ".ico",
	"image/vnd.microsoft.icon": ".ico",
	"image/tiff": ".tiff",
};
/** 已带图片扩展名的文件名（无需再按 Content-Type 补扩展名） */
const 图片扩展名正则 = /\.(?:jpe?g|jfif|png|gif|webp|avif|svg|bmp|ico|tiff?)$/i;
/** Markdown 图片语法 ![alt](url "title")，分组：前缀 / alt / 地址 / 后缀 */
const Markdown图片正则 = /(!\[([^\]]*)\]\(\s*)(<[^>]+>|[^\s)]+)((?:\s+(?:"[^"]*"|'[^']*'))?\s*\))/g;
/** HTML 图片标签的 src 属性，分组：前缀 / 引号 / 地址 */
const HTML图片正则 = /(<img\b[^>]*?\bsrc\s*=\s*)(["']?)([^"'\s>]+)/gi;
/** HTML 图片标签整体，用于提取 alt 等属性 */
const HTML图片标签正则 = /<img\b[^>]*>/gi;

/**
 * 判断图片地址是否命中转储白名单
 * @param {string} 地址 - 图片 URL
 * @returns {boolean}
 */
function 命中白名单(地址) {
	let url;
	try {
		url = new URL(地址);
	} catch {
		return false;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return false;
	const 主机 = url.hostname.toLowerCase();
	return CONFIG.图片白名单.some(规则 => {
		if (规则.主机.startsWith("*.")) {
			if (!主机.endsWith(规则.主机.slice(1).toLowerCase())) return false;
		} else if (主机 !== 规则.主机.toLowerCase()) return false;
		return 规则.路径前缀 ? url.pathname.startsWith(规则.路径前缀) : true;
	});
}

/**
 * 判断该图片地址是否需要携带 GitHub 令牌：私有仓库的 Issue 附件匿名访问会 404，
 * 而跳转后的 S3 预签名地址本身带鉴权信息，不能再附加 Authorization
 * @param {string} 地址 - 图片 URL
 * @returns {boolean}
 */
function 需要图片鉴权(地址) {
	let url;
	try {
		url = new URL(地址);
	} catch {
		return false;
	}
	// 已带签名（JWT / S3 预签名）的地址自带鉴权，再附加 Authorization 会被拒绝
	if (url.searchParams.has("jwt") || url.searchParams.has("X-Amz-Signature")) return false;
	const 主机 = url.hostname.toLowerCase();
	return 主机 === "github.com" || 主机.endsWith(".githubusercontent.com");
}

/**
 * 按围栏代码块拆分文本：代码块行整段标记为代码，不参与图片链接处理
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

/**
 * 读取 HTML 标签中的属性值（忽略 data-alt 之类的近似属性名）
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
 * 收集正文中出现的图片地址及其 alt 文本（忽略代码块与行内代码）
 * 同一地址出现多次时取首个非空 alt
 * @param {string} 正文 - Markdown 正文
 * @returns {Map<string, string>} 图片地址 → alt 文本
 */
function 收集图片信息(正文) {
	/** @type {Map<string, string>} */
	const 图片信息 = new Map();
	/**
	 * @param {string} 地址 - 原始地址
	 * @param {string} 描述 - alt 文本
	 */
	const 记录 = (地址, 描述) => {
		const 裸地址 = 地址.startsWith("<") && 地址.endsWith(">") ? 地址.slice(1, -1) : 地址;
		if (!裸地址) return;
		if (图片信息.get(裸地址)) return;
		if (描述 || !图片信息.has(裸地址)) 图片信息.set(裸地址, 描述);
	};
	处理非代码文本(正文, 片段 => {
		for (const 匹配 of 片段.matchAll(Markdown图片正则)) 记录(匹配[3], 匹配[2]);
		for (const 匹配 of 片段.matchAll(HTML图片标签正则))
			记录(读取标签属性(匹配[0], "src"), 读取标签属性(匹配[0], "alt"));
		return 片段;
	});
	return 图片信息;
}

/**
 * 按映射改写正文中的图片地址（忽略代码块与行内代码）
 * @param {string} 正文 - Markdown 正文
 * @param {Map<string, string>} 地址映射 - 原地址 → 新地址
 * @returns {string}
 */
function 改写图片地址(正文, 地址映射) {
	return 处理非代码文本(正文, 片段 => {
		const 替换后 = 片段.replace(Markdown图片正则, (整体, 前缀, 描述, 地址, 后缀) => {
			const 裸地址 = 地址.startsWith("<") && 地址.endsWith(">") ? 地址.slice(1, -1) : 地址;
			const 新地址 = 地址映射.get(裸地址);
			if (!新地址) return 整体;
			if (裸地址 !== 地址) return `${前缀}<${新地址}>${后缀}`;
			return `${前缀}${新地址}${后缀}`;
		});
		return 替换后.replace(
			HTML图片正则,
			(整体, 前缀, 引号, 地址) => `${前缀}${引号}${地址映射.get(地址) ?? 地址}`
		);
	});
}

/**
 * 清洗图片文件名：先解码百分号编码，再仅保留字母、数字（含汉字）及 . _ -，超长时截断并保留扩展名
 * @param {string} 名称 - 原始名称
 * @returns {string} 清洗后的名称，可能为空字符串
 */
function 清理图片名称(名称) {
	try {
		名称 = decodeURIComponent(名称);
	} catch {}
	名称 = 名称
		.replace(/[^\p{L}\p{N}._-]+/gu, "-")
		.replace(/^[.-]+/, "")
		.replace(/-+/g, "-")
		.replace(/[-.]+$/, "");
	if (名称.length > 80) {
		const 扩展名 = 图片扩展名正则.test(名称) ? path.extname(名称) : "";
		const 主体 = 名称.slice(0, 80 - 扩展名.length).replace(/-+$/, "");
		名称 = 主体 + 扩展名;
	}
	return 名称;
}

/**
 * 取图片地址的短哈希，用于区分同篇文章内重名的图片
 * @param {string} 地址 - 图片 URL
 * @returns {string}
 */
function 取地址哈希(地址) {
	return crypto.createHash("sha256").update(地址).digest("hex").slice(0, 8);
}

/**
 * 生成基础文件名：优先 alt 文本，其次 URL 末段可读名称，两者都清洗为空时用「无描述」
 * @param {string} 地址 - 图片 URL
 * @param {string} [描述] - 图片 alt 文本
 * @returns {string}
 */
function 取图片基础名(地址, 描述) {
	const 描述名称 = 清理图片名称(描述 ?? "");
	if (描述名称) return 描述名称;
	const url = new URL(地址);
	let 名称 = url.pathname.split("/").pop() || "";
	try {
		名称 = decodeURIComponent(名称);
	} catch {}
	名称 = 清理图片名称(名称);
	return 名称 || "无描述";
}

/**
 * 按 Content-Type 为缺少扩展名的文件名补全扩展名
 * @param {string} 基础名 - 清洗后的基础文件名
 * @param {string} 内容类型 - 响应的 Content-Type
 * @returns {string}
 */
function 补全图片扩展名(基础名, 内容类型) {
	if (图片扩展名正则.test(基础名)) return 基础名;
	const 类型 = 内容类型.split(";")[0].trim().toLowerCase();
	let 扩展名 = 内容类型扩展名[/** @type {keyof typeof 内容类型扩展名} */ (类型)];
	if (!扩展名 && 类型.startsWith("image/")) {
		const 子类型 = 类型.slice(6).replace(/[^a-z0-9]/g, "");
		if (子类型) 扩展名 = `.${子类型}`;
	}
	return 基础名 + (扩展名 || "");
}

/**
 * 转义正则元字符
 * @param {string} 文本
 * @returns {string}
 */
function 转义正则(文本) {
	return 文本.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 在图片目录中查找该地址已转储的非空文件（实现重复运行幂等）
 * 优先命中「基础名 + 地址哈希」的重名文件，其次按基础名匹配
 * @param {string} 图片目录 - blog/<id>/img 目录
 * @param {string} 基础名 - 基础文件名
 * @param {string} 地址 - 图片 URL
 * @returns {string | null}
 */
function 查找已转储文件(图片目录, 基础名, 地址) {
	let 文件列表;
	try {
		文件列表 = fs.readdirSync(图片目录);
	} catch {
		return null;
	}
	/** @param {string} 名称 */
	const 非空 = 名称 => {
		try {
			return fs.statSync(path.join(图片目录, 名称)).size > 0;
		} catch {
			return false;
		}
	};
	/** @param {string} 名称 */
	const 有效 = 名称 => 图片扩展名正则.test(名称) && 非空(名称);
	const 主体 = 图片扩展名正则.test(基础名) ? path.basename(基础名, path.extname(基础名)) : 基础名;
	const 重名正则 = new RegExp(`^${转义正则(主体)}-${取地址哈希(地址)}\\.`, "i");
	const 重名文件 = 文件列表.find(名称 => 重名正则.test(名称) && 有效(名称));
	if (重名文件) return 重名文件;
	if (图片扩展名正则.test(基础名)) return 有效(基础名) ? 基础名 : null;
	const 前缀 = `${基础名}.`;
	return 文件列表.find(名称 => 名称.startsWith(前缀) && 有效(名称)) ?? null;
}

/**
 * 附件鉴权失败：401/404 时可能只是令牌类型不支持，交由上层改用 Markdown 接口
 */
class 附件鉴权错误 extends Error {
	/** @param {string} 消息 */
	constructor(消息) {
		super(消息);
		this.name = "附件鉴权错误";
	}
}

/**
 * 直接抓取图片：手动处理重定向并校验每次跳转都在白名单内，限制大小与类型
 * @param {string} 地址 - 图片 URL
 * @returns {Promise<{ 数据: Buffer, 内容类型: string }>}
 */
async function 抓取图片(地址) {
	let 当前地址 = 地址;
	for (let 跳转次数 = 0; ; 跳转次数++) {
		/** @type {Record<string, string>} */
		const 请求头 = { "User-Agent": "dsy4567.github.io-issue-to-blog" };
		if (需要图片鉴权(当前地址)) {
			const 令牌 = 获取GitHub令牌();
			if (令牌) 请求头.Authorization = `Bearer ${令牌}`;
		}
		/** @type {import("axios").AxiosResponse<Buffer>} */
		let 响应;
		try {
			响应 = await axios.get(当前地址, {
				responseType: "arraybuffer",
				timeout: CONFIG.图片下载超时,
				maxRedirects: 0,
				maxContentLength: CONFIG.图片大小上限,
				validateStatus: 状态码 => 状态码 >= 200 && 状态码 < 400,
				headers: 请求头,
			});
		} catch (错误) {
			const 详情 = /** @type {any} */ (错误);
			if (详情?.code === "ERR_FR_MAX_CONTENT_SIZE")
				throw new Error(`超过大小上限（${CONFIG.图片大小上限} 字节）`);
			const 状态码 = 详情?.response?.status;
			if (状态码 === 401 || 状态码 === 404) throw new 附件鉴权错误(`HTTP ${状态码}`);
			if (状态码) throw new Error(`HTTP ${状态码}`);
			throw new Error(错误 instanceof Error ? 错误.message : String(错误));
		}
		if (响应.status >= 300) {
			if (跳转次数 >= CONFIG.图片最大重定向次数) throw new Error("重定向次数过多");
			const 位置 = 响应.headers.location;
			if (!位置) throw new Error(`重定向响应缺少 Location（HTTP ${响应.status}）`);
			const 下一地址 = new URL(位置, 当前地址).href;
			if (!命中白名单(下一地址)) throw new Error(`重定向目标不在白名单：${下一地址}`);
			当前地址 = 下一地址;
			continue;
		}
		const 数据 = Buffer.from(响应.data);
		if (!数据.length) throw new Error("响应内容为空");
		if (数据.length > CONFIG.图片大小上限)
			throw new Error(`超过大小上限（${数据.length} > ${CONFIG.图片大小上限} 字节）`);
		const 内容类型 = String(响应.headers["content-type"] || "");
		if (!内容类型.toLowerCase().startsWith("image/"))
			throw new Error(`响应不是图片（Content-Type：${内容类型 || "未知"}）`);
		return { 数据, 内容类型 };
	}
}

/**
 * 借助 Markdown 接口把私有仓附件换成带签名的临时地址。
 * 细粒度 PAT（github_pat_*）无法直接下载私有仓附件，会一律返回 404，
 * 而 Render Markdown 接口可以按源仓库权限签发出可匿名访问的图片地址
 * @param {string} 地址 - 原始附件地址
 * @returns {Promise<string>} 签名后的图片地址
 */
async function 换取附件签名地址(地址) {
	const 令牌 = 获取GitHub令牌();
	if (!令牌) throw new Error("缺少 GitHub 令牌，无法换取附件签名地址");
	/** @type {import("axios").AxiosResponse<string>} */
	let 响应;
	try {
		响应 = await axios.post(
			"https://api.github.com/markdown",
			{ text: `![](${地址})`, context: CONFIG.源仓库, mode: "gfm" },
			{
				timeout: CONFIG.图片下载超时,
				headers: {
					Authorization: `Bearer ${令牌}`,
					Accept: "application/vnd.github+json",
					"User-Agent": "dsy4567.github.io-issue-to-blog",
				},
			}
		);
	} catch (错误) {
		const 状态码 = /** @type {any} */ (错误)?.response?.status;
		if (状态码)
			throw new Error(
				`Markdown 接口返回 HTTP ${状态码}，请确认令牌可读取 ${CONFIG.源仓库}（细粒度令牌需 Contents 只读权限）`
			);
		throw new Error(`调用 Markdown 接口失败：${错误 instanceof Error ? 错误.message : String(错误)}`);
	}
	const 匹配 = /<img\b[^>]*\bsrc="([^"]+)"/i.exec(String(响应.data));
	if (!匹配) throw new Error("Markdown 接口未返回图片地址");
	const 签名地址 = 匹配[1].replace(/&amp;/g, "&");
	if (!命中白名单(签名地址)) throw new Error(`签名地址不在白名单：${签名地址}`);
	return 签名地址;
}

/**
 * 下载单张图片：直接下载失败且属于鉴权问题（私有仓附件 + 细粒度 PAT）时，
 * 改用 Markdown 接口换取签名地址重试
 * @param {string} 地址 - 图片 URL
 * @returns {Promise<{ 数据: Buffer, 内容类型: string }>}
 */
async function 下载图片(地址) {
	try {
		return await 抓取图片(地址);
	} catch (错误) {
		// 只有 GitHub 附件才存在令牌类型问题，其余站点的 404 直接上报
		if (!(错误 instanceof 附件鉴权错误) || !需要图片鉴权(地址)) throw 错误;
		const 签名地址 = await 换取附件签名地址(地址);
		return await 抓取图片(签名地址);
	}
}

/**
 * 转储正文与封面中命中白名单的图片到 blog/<id>/img/，并改写为站内路径；未命中保留原外链
 * 文件名优先取 alt 文本（Markdown / HTML），其次 URL 末段，都为空的用「无描述」
 * 任一下载失败则汇总全部失败项抛错，不写入任何文件
 * @param {string} 文章id - 文章目录名
 * @param {string} 文章目录 - blog/<id> 目录绝对路径
 * @param {string} 正文 - 待转储的 Markdown 正文
 * @param {string} [封面] - 元数据 cover 字段
 * @param {boolean} [预演] - 为 true 时只打印将转储的图片，不写入文件
 * @returns {Promise<{ 正文: string, 封面: string | undefined }>}
 */
async function 转储图片(文章id, 文章目录, 正文, 封面, 预演 = false) {
	const 待转储图片 = new Map();
	for (const [地址, 描述] of 收集图片信息(正文)) if (命中白名单(地址)) 待转储图片.set(地址, 描述);
	if (typeof 封面 === "string" && 命中白名单(封面) && !待转储图片.has(封面)) 待转储图片.set(封面, "");
	if (!待转储图片.size) return { 正文, 封面 };

	const 图片目录 = path.join(文章目录, "img");
	/** @type {Map<string, string>} 原地址 → 站内路径 */
	const 地址映射 = new Map();
	/** @type {{ 路径: string, 数据: Buffer, 站点路径: string, 地址: string }[]} */
	const 待写入 = [];
	/** @type {string[]} */
	const 错误列表 = [];
	/** @type {Map<string, string>} 文件名 → 来源地址，用于处理同篇文章内的重名 */
	const 文件名来源 = new Map();

	for (const [地址, 描述] of 待转储图片) {
		const 基础名 = 取图片基础名(地址, 描述);
		const 已存在文件名 = 查找已转储文件(图片目录, 基础名, 地址);
		const 占用者 = 已存在文件名 ? 文件名来源.get(已存在文件名) : undefined;
		if (已存在文件名 && (!占用者 || 占用者 === 地址)) {
			const 站点路径 = `/blog/${文章id}/img/${encodeURIComponent(已存在文件名)}`;
			地址映射.set(地址, 站点路径);
			文件名来源.set(已存在文件名, 地址);
			console.log(`跳过已转储图片：${地址} → ${decodeURIComponent(站点路径)}`);
			continue;
		}
		try {
			const { 数据, 内容类型 } = await 下载图片(地址);
			let 文件名 = 补全图片扩展名(基础名, 内容类型);
			const 冲突来源 = 文件名来源.get(文件名);
			if (冲突来源 && 冲突来源 !== 地址) {
				const 扩展名 = path.extname(文件名);
				文件名 = `${path.basename(文件名, 扩展名)}-${取地址哈希(地址)}${扩展名}`;
			}
			文件名来源.set(文件名, 地址);
			const 站点路径 = `/blog/${文章id}/img/${encodeURIComponent(文件名)}`;
			地址映射.set(地址, 站点路径);
			待写入.push({ 路径: path.join(图片目录, 文件名), 数据, 站点路径, 地址 });
		} catch (错误) {
			错误列表.push(`${地址}：${错误 instanceof Error ? 错误.message : String(错误)}`);
		}
	}

	if (错误列表.length) throw new Error(`图片转储失败：\n- ${错误列表.join("\n- ")}`);

	if (预演) {
		for (const { 站点路径, 地址 } of 待写入)
			console.log(`（预演）转储图片：${地址} → ${decodeURIComponent(站点路径)}`);
	} else {
		if (待写入.length) fs.mkdirSync(图片目录, { recursive: true });
		for (const { 路径, 数据, 站点路径, 地址 } of 待写入) {
			fs.writeFileSync(路径, 数据);
			console.log(`转储图片：${地址} → ${decodeURIComponent(站点路径)}`);
		}
	}

	return {
		正文: 改写图片地址(正文, 地址映射),
		封面: typeof 封面 === "string" ? 地址映射.get(封面) ?? 封面 : 封面,
	};
}

// ==================== 构建 ====================

/**
 * 调用现有博客构建脚本（与 pnpm run blog 等价）
 * @returns {void}
 */
function 构建博客() {
	console.log("开始构建博客...");
	const 结果 = spawnSync(process.execPath, [path.join(__dirname, "build.js"), "blog"], {
		cwd: 项目根目录,
		stdio: "inherit",
	});
	if (结果.error) throw new Error(`启动构建脚本失败：${结果.error.message}`);
	if (结果.status !== 0) throw new Error(`博客构建失败（退出码 ${结果.status}）`);
}

// ==================== 入口 ====================

async function main() {
	// pnpm run 会把分隔符 -- 原样传给脚本，这里统一剔除，兼容 pnpm 与 npm 的传参方式
	let 预演 = false;
	let 忽略检查 = false;
	/** @type {string[]} */
	const 位置参数 = [];
	for (const 参数项 of process.argv.slice(2)) {
		if (参数项 === "--") continue;
		if (参数项 === "--dry-run" || 参数项 === "-n") 预演 = true;
		else if (参数项 === "--force") 忽略检查 = true;
		else 位置参数.push(参数项);
	}
	if (位置参数.length !== 1 || !/^[1-9]\d*$/.test(位置参数[0])) {
		console.error("用法：pnpm run issue-to-blog -- <Issue 编号> [--dry-run] [--force]");
		console.error("  --dry-run, -n  仅预演，不写入文件、不构建");
		console.error("  --force        忽略 Issue 标签与元数据 allowPublish 检查");
		process.exitCode = 1;
		return;
	}
	const issue编号 = Number(位置参数[0]);
	const issue = 获取Issue(issue编号);
	const { 元数据, 正文 } = 检查Issue(issue, 忽略检查);
	const 转换结果 = await 转换文章(issue编号, issue, 元数据, 正文, 预演);
	if (!转换结果) return;
	if (预演) {
		console.log(`✅ 预演完成（未写入文件、未构建）：blog/${转换结果.文章id}/`);
		return;
	}
	构建博客();
	console.log(`✅ ${转换结果.流程}并构建完成：blog/${转换结果.文章id}/`);
}

main().catch(错误 => {
	console.error(`❌ ${错误 instanceof Error ? 错误.message : String(错误)}`);
	process.exitCode = 1;
});
