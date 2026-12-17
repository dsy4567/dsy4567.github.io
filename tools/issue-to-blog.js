/* Copyright (c) 2026 dsy4567, view license at <https://github.com/dsy4567/dsy4567.github.io/blob/main/LICENSE.md> */
// @ts-check

/**
 * 独立 CLI：从私有写作仓库读取 Issue，校验后发布或更新博客文章并构建。
 * - 只能手动运行：pnpm run issue-to-blog -- <Issue 编号>（等价于 node tools/issue-to-blog.js <Issue 编号>）
 * - Issue 通过 gh CLI 获取：开发机使用本机 gh 登录，Actions 通过 GH_TOKEN 环境变量鉴权
 * - 本脚本不负责推送，推送由 Actions workflow 在构建成功后执行
 */

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { 解析文章元数据 } = require("../js/lib/issue-meta.js");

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
 * @returns {{ 元数据: 文章元数据字段, 正文: string }}
 */
function 检查Issue(issue) {
	/** @type {string[]} */
	const 错误列表 = [];

	const 发布者uid = issue?.user?.id;
	if (!CONFIG.允许发布者uid.includes(发布者uid))
		错误列表.push(`发布者 uid 不在白名单（当前：${发布者uid ?? "未知"}）`);

	const 标签 = Array.isArray(issue?.labels)
		? issue.labels.map(/** @param {any} 标签 */ 标签 => 标签?.name ?? 标签)
		: [];
	if (!标签.includes(CONFIG.必须标签)) 错误列表.push(`缺少必需标签「${CONFIG.必须标签}」`);
	if (标签.includes(CONFIG.禁止标签)) 错误列表.push(`包含禁止标签「${CONFIG.禁止标签}」`);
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

	if (元数据 && 元数据.allowPublish !== true) 错误列表.push("元数据 allowPublish 不为 true");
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
 * @returns {{ 流程: "发布" | "更新", 文章id: string } | null} null 表示无更新而跳过
 */
function 转换文章(issue编号, issue, 元数据, 正文) {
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
		if (元数据.cover !== undefined) 新元数据.cover = 元数据.cover;
		if (元数据.url !== undefined) 新元数据.url = 元数据.url;
		if (元数据.scripts !== undefined) 新元数据.scripts = 元数据.scripts;
		if (元数据.styles !== undefined) 新元数据.styles = 元数据.styles;
	} else {
		const 旧 = /** @type {Record<string, any>} */ (旧元数据);
		for (const [键, 值] of Object.entries(旧)) 新元数据[键] = 值;
		// 更新只覆盖元数据块中明确给出的托管字段；$schema、date、updated 与本地交互资源保持不动
		if (元数据.tags !== undefined) 新元数据.tags = 元数据.tags;
		if (元数据.comment_issue !== undefined) 新元数据.issue = 元数据.comment_issue;
		if (元数据.cover !== undefined) 新元数据.cover = 元数据.cover;
		if (元数据.hidden === true) 新元数据.hidden = true;
		else if (元数据.hidden === false) delete 新元数据.hidden;
		if (元数据.url !== undefined) 新元数据.url = 元数据.url;
		if (元数据.scripts !== undefined) 新元数据.scripts = 元数据.scripts;
		if (元数据.styles !== undefined) 新元数据.styles = 元数据.styles;
	}

	const 流程 = 目录已存在 ? "更新" : "发布";
	const md内容 = `${正文.trimEnd()}\n`;
	const json内容 = 序列化文章元数据(新元数据);

	fs.mkdirSync(文章目录, { recursive: true });
	if (!fs.existsSync(mdPath) || fs.readFileSync(mdPath, "utf-8") !== md内容)
		fs.writeFileSync(mdPath, md内容);
	if (!fs.existsSync(metaPath) || fs.readFileSync(metaPath, "utf-8") !== json内容)
		fs.writeFileSync(metaPath, json内容);

	console.log(`${流程}文章源文件：blog/${文章id}/index.md、article.json`);
	return { 流程, 文章id };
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

function main() {
	const 参数 = process.argv.slice(2);
	// pnpm run 会把分隔符 -- 原样传给脚本，这里统一剔除，兼容 pnpm 与 npm 的传参方式
	if (参数[0] === "--") 参数.shift();
	if (参数.length !== 1 || !/^[1-9]\d*$/.test(参数[0])) {
		console.error("用法：pnpm run issue-to-blog -- <Issue 编号>");
		process.exitCode = 1;
		return;
	}
	const issue编号 = Number(参数[0]);
	const issue = 获取Issue(issue编号);
	const { 元数据, 正文 } = 检查Issue(issue);
	const 转换结果 = 转换文章(issue编号, issue, 元数据, 正文);
	if (!转换结果) return;
	构建博客();
	console.log(`✅ ${转换结果.流程}并构建完成：blog/${转换结果.文章id}/`);
}

try {
	main();
} catch (错误) {
	console.error(`❌ ${错误 instanceof Error ? 错误.message : String(错误)}`);
	process.exitCode = 1;
}
