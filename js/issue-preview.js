/**
 * @fileoverview 私仓草稿预览：为 /blog.html?issue=n 提供令牌引导、GitHub Issue 拉取、宽松元数据解析与私有图片签名
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

/** 写作源仓库（私有） */
const 草稿仓库 = "dsy4567/blog-draft";
/** GitHub API 根地址 */
const GitHub接口 = "https://api.github.com";
/** 元数据块匹配正则，与 js/lib/issue-meta.js 保持一致 */
const 元数据块正则 = /^\uFEFF?\s*<!--\s*article-meta\b([\s\S]*?)-->\s*/;
/** 文章 id 正则，与 js/lib/issue-meta.js 保持一致 */
const 文章id正则 = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
/** 带时区的 ISO 8601 日期时间，与 js/lib/issue-meta.js 保持一致 */
const 日期正则 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
/** 元数据块允许的字段集合，与 js/lib/issue-meta.js 保持一致 */
const 允许字段 = new Set([
	"id",
	"tags",
	"cover",
	"comment_issue",
	"date",
	"hidden",
	"url",
	"scripts",
	"styles",
	"allowPublish",
]);

/** 本次页面会话内缓存的令牌：只保存在内存中，不写入任何存储 */
let /** @type {string | null} */ 内存令牌 = null;

/** GitHub 请求错误：携带 HTTP 状态码，便于调用方区分令牌失效与其他错误 */
class GitHub请求错误 extends Error {
	/**
	 * @param {string} 消息
	 * @param {number} 状态码
	 */
	constructor(消息, 状态码) {
		super(消息);
		this.name = "GitHub请求错误";
		this.状态码 = 状态码;
	}
}

/**
 * @typedef {object} 草稿渲染选项
 * @property {Element | null} [正文占位] - 正文插入前用于替换的占位元素
 * @property {{ 地址: string, 文本: string }} [编辑历史] - 自定义底部编辑历史链接
 * @property {(正文元素: Element) => Promise<void> | void} [处理正文元素] - 正文 HTML 构建后、插入文档前的处理钩子
 * @property {boolean} [更新页面标题] - 是否根据正文 h1 更新 document.title
 */

/**
 * @typedef {object} 草稿预览参数
 * @property {number} 编号 - 草稿 Issue 编号
 * @property {HTMLElement} 容器 - 正文容器 main > .右
 * @property {number} 动态加载自增计数器拷贝 - 发起预览时的换页代次
 * @property {(文章信息: 文章信息, 源文本: string, 动态加载自增计数器拷贝: number, 选项: 草稿渲染选项) => Promise<boolean>} 渲染正文
 */

/**
 * 组装 GitHub API 请求头
 * @param {string} 令牌 - GitHub 令牌
 * @returns {Record<string, string>}
 */
function 构建请求头(令牌) {
	return {
		Authorization: `Bearer ${令牌}`,
		Accept: "application/vnd.github+json",
		"X-GitHub-Api-Version": "2022-11-28",
	};
}

/**
 * 请求私有仓库中的 Issue
 * @param {number} 编号 - Issue 编号
 * @param {string} 令牌 - GitHub 令牌
 * @returns {Promise<any>}
 */
async function 请求Issue(编号, 令牌) {
	let 响应;
	try {
		响应 = await fetch(`${GitHub接口}/repos/${草稿仓库}/issues/${编号}`, {
			headers: 构建请求头(令牌),
		});
	} catch (错误) {
		throw new Error(`网络请求失败：${错误 instanceof Error ? 错误.message : String(错误)}`);
	}
	if (!响应.ok) {
		if (响应.status === 401) throw new GitHub请求错误("令牌无效或已过期，请重新输入。", 401);
		if (响应.status === 403)
			throw new GitHub请求错误(
				`令牌权限不足或触发了 GitHub 接口限流，请确认令牌可读取私有仓库 ${草稿仓库}。`,
				403
			);
		if (响应.status === 404)
			throw new GitHub请求错误(
				`找不到 Issue #${编号}，或令牌无权访问私有仓库 ${草稿仓库}。`,
				404
			);
		throw new GitHub请求错误(`GitHub 接口返回异常（HTTP ${响应.status}）。`, 响应.status);
	}
	const 数据 = await 响应.json().catch(() => null);
	if (!数据 || typeof 数据 !== "object") throw new Error("GitHub 返回的 Issue 数据格式异常。");
	return 数据;
}

/**
 * 把文章内声明的交互资源路径规范化为站点绝对路径。
 * 与 tools/build.js 的规则一致：只接受相对文章目录的路径，非法项静默跳过
 * @param {string} 文章id - 文章 id
 * @param {unknown} 列表 - 元数据中的 scripts / styles 字段
 * @param {".js" | ".css"} 扩展名 - 允许的扩展名
 * @returns {string[]}
 */
function 规范化交互资源(文章id, 列表, 扩展名) {
	if (!Array.isArray(列表)) return [];
	/** @type {string[]} */
	const 结果 = [];
	for (const 原始路径 of 列表) {
		if (typeof 原始路径 !== "string" || !原始路径) continue;
		// 绝对路径、协议地址、协议相对地址都不属于「文章目录内的资源」
		if (原始路径.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(原始路径)) continue;
		const 相对路径 = 原始路径.replaceAll("\\", "/");
		if (相对路径.split("/").includes("..")) continue;
		if (!相对路径.endsWith(扩展名)) continue;
		const 站点路径 = `/blog/${文章id}/${相对路径.replace(/^\.?\//, "")}`;
		if (!结果.includes(站点路径)) 结果.push(站点路径);
	}
	return 结果;
}

/**
 * 宽松解析草稿元数据：优先使用共享的严格解析器；失败时尽量剥离元数据块继续预览，并收集全部可读错误
 * @param {string} 原始正文 - Issue 正文
 * @param {number} 编号 - Issue 编号
 * @returns {{ 元数据: any, 正文: string, 错误列表: string[] }}
 */
function 解析草稿(原始正文, 编号) {
	const 解析器 = /** @type {any} */ (globalThis).文章元数据;
	let 严格解析错误 = "";
	if (typeof 解析器?.解析文章元数据 === "function")
		try {
			const 结果 = 解析器.解析文章元数据(原始正文);
			return { 元数据: 结果.元数据, 正文: 结果.正文, 错误列表: [] };
		} catch (错误) {
			// 严格解析失败时走宽松解析，收集所有问题并继续预览
			严格解析错误 = 错误 instanceof Error ? 错误.message : String(错误);
		}

	const 正文规范化 = 原始正文.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
	const 匹配 = 元数据块正则.exec(正文规范化);
	/** @type {string[]} */
	const 错误列表 = [];
	/** @type {Map<string, string>} */
	const 字段表 = new Map();
	if (!匹配) 错误列表.push("正文开头缺少 <!-- article-meta ... --> 元数据块");
	else
		for (const 原始行 of 匹配[1].split("\n")) {
			const 行 = 原始行.trim();
			if (!行) continue;
			const 字段匹配 = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(行);
			if (!字段匹配) {
				错误列表.push(`无法解析元数据行：${行}`);
				continue;
			}
			const 键 = 字段匹配[1],
				值 = 字段匹配[2].trim();
			if (!允许字段.has(键)) {
				错误列表.push(`未知元数据字段：${键}`);
				continue;
			}
			if (字段表.has(键)) {
				错误列表.push(`元数据字段重复：${键}`);
				continue;
			}
			字段表.set(键, 值);
		}

	/** @param {string} 键 */
	const 取 = 键 => 字段表.get(键) ?? "";

	let id = 取("id");
	if (!id) {
		错误列表.push("缺少必填字段 id");
		id = `issue-${编号}`;
	} else if (!文章id正则.test(id)) {
		错误列表.push("id 只能由字母、数字、-、_、. 组成，且必须以字母或数字开头");
		id = `issue-${编号}`;
	}
	/** @type {Record<string, any>} */
	const 元数据 = { id };

	const tags = 取("tags");
	if (tags) 元数据.tags = [...new Set(tags.split(/[\s,，]+/).filter(Boolean))];

	const cover = 取("cover");
	if (cover)
		/^(?:https?:\/\/|\/)\S+$/.test(cover)
			? (元数据.cover = cover)
			: 错误列表.push(`cover 必须是站内路径（/ 开头）或 http(s) URL（当前：${cover}）`);

	const 评论编号 = 取("comment_issue");
	if (评论编号)
		/^[1-9]\d*$/.test(评论编号)
			? (元数据.comment_issue = Number(评论编号))
			: 错误列表.push(`comment_issue 必须是正整数（当前：${评论编号}）`);

	const date = 取("date");
	if (date)
		日期正则.test(date) && !Number.isNaN(new Date(date).getTime())
			? (元数据.date = date)
			: 错误列表.push(
					`date 必须是带时区的 ISO 8601 时间，如 2026-12-18T10:30:00+08:00（当前：${date}）`
				);

	const hidden = 取("hidden");
	if (hidden)
		hidden === "true" || hidden === "false"
			? (元数据.hidden = hidden === "true")
			: 错误列表.push(`hidden 只能是 true 或 false（当前：${hidden}）`);

	const url = 取("url");
	if (url)
		try {
			const 解析地址 = new URL(url);
			if (解析地址.protocol === "http:" || 解析地址.protocol === "https:") 元数据.url = url;
			else 错误列表.push(`url 必须是 http(s) URL（当前：${url}）`);
		} catch (_错误) {
			错误列表.push(`url 必须是 http(s) URL（当前：${url}）`);
		}

	const scripts = 取("scripts");
	if (scripts) 元数据.scripts = [...new Set(scripts.split(/[\s,，]+/).filter(Boolean))];
	const styles = 取("styles");
	if (styles) 元数据.styles = [...new Set(styles.split(/[\s,，]+/).filter(Boolean))];

	const 正文 = (
		匹配 ? 正文规范化.slice(匹配[0].length) : 正文规范化
	).replace(/^\s+/, "");
	if (!/^#\s+\S/m.test(正文)) 错误列表.push("正文缺少一级标题（# 标题）");
	if (!错误列表.length && 严格解析错误) 错误列表.push(严格解析错误);
	return { 元数据, 正文, 错误列表 };
}

/**
 * 由元数据与 Issue 数据组装文章信息
 * @param {Record<string, any>} 元数据
 * @param {any} issue
 * @returns {文章信息}
 */
function 组装文章信息(元数据, issue) {
	const date =
			typeof 元数据.date === "string" && 元数据.date
				? 元数据.date
				: typeof issue.created_at === "string"
					? issue.created_at
					: new Date().toISOString(),
		updated = typeof issue.updated_at === "string" ? issue.updated_at : date;
	/** @type {文章信息} */
	const 文章信息 = {
		id: 元数据.id,
		title: typeof issue.title === "string" ? issue.title : "",
		date,
		updated,
		tags: Array.isArray(元数据.tags) ? 元数据.tags : [],
	};
	if (typeof 元数据.cover === "string" && 元数据.cover) 文章信息.cover = 元数据.cover;
	if (typeof 元数据.comment_issue === "number") 文章信息.issue = 元数据.comment_issue;
	if (元数据.hidden === true) 文章信息.hidden = true;
	if (typeof 元数据.url === "string" && 元数据.url) 文章信息.url = 元数据.url;
	const scripts = 规范化交互资源(文章信息.id, 元数据.scripts, ".js");
	if (scripts.length) 文章信息.scripts = scripts;
	const styles = 规范化交互资源(文章信息.id, 元数据.styles, ".css");
	if (styles.length) 文章信息.styles = styles;
	return 文章信息;
}

/**
 * 判断图片地址是否需要通过 Markdown 接口换取临时签名地址
 * @param {string} 地址 - 图片原始地址
 * @returns {boolean}
 */
function 需要图片签名(地址) {
	let url;
	try {
		url = new URL(地址, location.href);
	} catch (_错误) {
		return false;
	}
	if (url.protocol !== "https:") return false;
	// 已带签名（JWT / S3 预签名）的地址自带鉴权，无需再换取
	if (url.searchParams.has("jwt") || url.searchParams.has("X-Amz-Signature")) return false;
	const 主机 = url.hostname.toLowerCase();
	return 主机 === "github.com" || 主机.endsWith(".githubusercontent.com");
}

/**
 * 校验 Markdown 接口返回的签名地址：只放行 https 的 GitHub 域名
 * @param {string} 地址
 * @returns {boolean}
 */
function 校验签名地址(地址) {
	try {
		const url = new URL(地址);
		return (
			url.protocol === "https:" &&
			/(^|\.)(github\.com|githubusercontent\.com)$/.test(url.hostname)
		);
	} catch (_错误) {
		return false;
	}
}

/**
 * 借助 Markdown 接口为私有仓附件换取带签名的临时地址
 * @param {string} 地址 - 原始附件地址
 * @param {string} 令牌 - GitHub 令牌
 * @returns {Promise<string>} 签名后的图片地址
 */
async function 换取附件签名地址(地址, 令牌) {
	let 响应;
	try {
		响应 = await fetch(`${GitHub接口}/markdown`, {
			method: "POST",
			headers: {
				...构建请求头(令牌),
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				text: `![](${地址})`,
				context: 草稿仓库,
				mode: "gfm",
			}),
		});
	} catch (错误) {
		throw new Error(`图片签名请求失败：${错误 instanceof Error ? 错误.message : String(错误)}`);
	}
	if (!响应.ok) {
		if (响应.status === 401) throw new GitHub请求错误("令牌无效或已过期，请重新输入。", 401);
		if (响应.status === 403)
			throw new Error("令牌缺少 Contents 只读权限，无法换取私有图片临时地址");
		throw new Error(`Markdown 接口返回 HTTP ${响应.status}`);
	}
	const 文本 = await 响应.text();
	const 匹配 = /<img\b[^>]*\bsrc="([^"]+)"/i.exec(文本);
	if (!匹配) throw new Error("Markdown 接口未返回图片地址");
	const 签名地址 = 匹配[1].replaceAll("&amp;", "&");
	if (!校验签名地址(签名地址)) throw new Error("Markdown 接口返回的图片地址不在 GitHub 域名内");
	return 签名地址;
}

/**
 * 创建正文处理函数：把需要鉴权的私有图片地址替换为临时签名地址
 * @param {string} 令牌 - GitHub 令牌
 * @param {string[]} 失败列表 - 收集签名失败的图片信息
 * @returns {(正文元素: Element) => Promise<void>}
 */
function 创建正文处理函数(令牌, 失败列表) {
	return async 正文元素 => {
		const 图片们 = [...正文元素.querySelectorAll("img")];
		const 待签名 = [
			...new Set(
				图片们
					.map(图片 => 图片.getAttribute("src") || "")
					.filter(需要图片签名)
			),
		];
		if (!待签名.length) return;
		/** @type {Map<string, string>} */
		const 地址映射 = new Map();
		await Promise.all(
			待签名.map(async 地址 => {
				try {
					地址映射.set(地址, await 换取附件签名地址(地址, 令牌));
				} catch (错误) {
					if (错误 instanceof GitHub请求错误) throw 错误;
					失败列表.push(`${地址}：${错误 instanceof Error ? 错误.message : String(错误)}`);
				}
			})
		);
		for (const 图片 of 图片们) {
			const 原地址 = 图片.getAttribute("src") || "",
				新地址 = 地址映射.get(原地址);
			if (新地址) 图片.src = 新地址;
		}
	};
}

/**
 * 创建令牌引导表单
 * @param {{ 编号: number, 错误消息?: string }} 选项
 * @returns {{
 *   元素: HTMLElement,
 *   等待: Promise<{ 令牌: string, 占位: HTMLElement }>,
 *   设置加载中: (加载中: boolean) => void,
 * }}
 */
function 创建令牌表单({ 编号, 错误消息 = "" }) {
	const 元素 = ce("section"),
		标题 = ce("h2"),
		说明 = ce("p"),
		权限说明 = ce("p"),
		链接段落 = ce("p"),
		细粒度链接 = ce("a"),
		经典链接 = ce("a"),
		表单 = ce("form"),
		用户名输入 = ce("input"),
		标签 = ce("label"),
		输入框 = ce("input"),
		提交按钮 = ce("button"),
		错误元素 = ce("p");

	元素.className = "草稿预览引导";
	标题.textContent = "私仓草稿预览";
	说明.textContent = `正在预览私有仓库 ${草稿仓库} 的 Issue #${编号}。首次使用需要输入 GitHub 令牌，令牌只保存在当前页面内存中，并由浏览器密码管理器保存。`;
	权限说明.textContent =
		"建议创建仅授权该仓库的细粒度令牌：Issues 只读、Contents 只读（用于私有图片签名）、Metadata 只读；也可以使用带 repo 权限的经典令牌。";
	细粒度链接.href = "https://github.com/settings/personal-access-tokens/new";
	细粒度链接.textContent = "创建细粒度令牌";
	细粒度链接.target = "_blank";
	细粒度链接.rel = "noopener noreferrer";
	经典链接.href = "https://github.com/settings/tokens/new";
	经典链接.textContent = "创建经典令牌";
	经典链接.target = "_blank";
	经典链接.rel = "noopener noreferrer";
	链接段落.append(细粒度链接, " / ", 经典链接);

	表单.method = "post";
	表单.action = "#";
	表单.autocomplete = "on";
	// 密码管理器需要用户名输入才能保存与回填密码；用视觉隐藏的只读用户名固定归属到草稿仓库
	用户名输入.type = "text";
	用户名输入.name = "username";
	用户名输入.autocomplete = "username";
	用户名输入.value = 草稿仓库;
	用户名输入.readOnly = true;
	用户名输入.tabIndex = -1;
	用户名输入.setAttribute("aria-hidden", "true");
	用户名输入.className = "隐藏文字";
	标签.htmlFor = "草稿预览令牌";
	标签.textContent = "GitHub 令牌";
	输入框.id = "草稿预览令牌";
	输入框.type = "password";
	输入框.name = "token";
	输入框.autocomplete = "current-password";
	输入框.placeholder = "github_pat_... 或 ghp_...";
	输入框.spellcheck = false;
	输入框.required = true;
	提交按钮.type = "submit";
	提交按钮.className = "按钮";
	提交按钮.textContent = "预览草稿";
	错误元素.className = "草稿预览错误";
	错误元素.setAttribute("role", "alert");
	错误元素.textContent = 错误消息;
	表单.append(用户名输入, 标签, 输入框, 提交按钮);
	元素.append(标题, 说明, 权限说明, 链接段落, 错误元素, 表单);

	let 已提交 = false;
	/** @type {(结果: { 令牌: string, 占位: HTMLElement }) => void} */
	let 完成 = () => {};
	const 等待 = new Promise(resolve => {
		完成 = resolve;
	});
	/** 提交当前表单：只接受非空令牌，成功后由调用方继续请求 */
	const 提交 = () => {
		if (已提交) return;
		const 令牌 = 输入框.value.trim();
		if (!令牌) {
			输入框.focus();
			return;
		}
		已提交 = true;
		完成({ 令牌, 占位: 元素 });
	};
	表单.addEventListener("submit", 事件 => {
		事件.preventDefault();
		提交();
	});

	/** @param {boolean} 加载中 */
	const 设置加载中 = 加载中 => {
		输入框.disabled = 加载中;
		提交按钮.disabled = 加载中;
		提交按钮.textContent = 加载中 ? "正在获取草稿…" : "预览草稿";
	};
	return { 元素, 等待, 设置加载中 };
}

/**
 * 创建拉取草稿时的加载占位
 * @param {number} 编号
 * @returns {HTMLElement}
 */
function 创建加载占位(编号) {
	const 占位 = ce("section"),
		说明 = ce("p");
	说明.textContent = `正在获取私仓草稿 Issue #${编号}…`;
	占位.append(说明);
	return 占位;
}

/**
 * 创建草稿预览错误页
 * @param {{ 标题文本: string, 消息: string, 允许重试: boolean, 允许重新输入令牌: boolean, 重试: () => void, 重新输入令牌: () => void }} 选项
 * @returns {HTMLElement}
 */
function 创建错误占位({ 标题文本, 消息, 允许重试, 允许重新输入令牌, 重试, 重新输入令牌 }) {
	const 元素 = ce("section"),
		标题 = ce("h2"),
		说明 = ce("p"),
		操作 = ce("p"),
		返回链接 = ce("a");
	元素.className = "草稿预览引导";
	标题.textContent = 标题文本;
	说明.textContent = 消息;
	返回链接.href = "/blog.html";
	返回链接.textContent = "返回博客列表";
	操作.append(返回链接);
	if (允许重试) {
		const 重试按钮 = ce("button");
		重试按钮.type = "button";
		重试按钮.className = "按钮";
		重试按钮.textContent = "重试";
		重试按钮.addEventListener("click", 重试);
		操作.prepend(重试按钮, " ");
	}
	if (允许重新输入令牌) {
		const 令牌按钮 = ce("button");
		令牌按钮.type = "button";
		令牌按钮.className = "按钮";
		令牌按钮.textContent = "重新输入令牌";
		令牌按钮.addEventListener("click", 重新输入令牌);
		操作.prepend(令牌按钮, " ");
	}
	元素.append(标题, 说明, 操作);
	return 元素;
}

/**
 * 在正文前插入草稿提示列表（元数据问题、图片签名失败等）
 * @param {HTMLElement} 容器 - 正文容器
 * @param {string} 标题文本
 * @param {string[]} 条目列表
 */
function 插入草稿提示(容器, 标题文本, 条目列表) {
	if (!条目列表.length) return;
	const 提示区 = ce("section"),
		标题 = ce("h2"),
		列表 = ce("ul");
	提示区.className = "草稿预览提示";
	标题.textContent = 标题文本;
	for (const 条目 of 条目列表) {
		const 项 = ce("li");
		项.textContent = 条目;
		列表.append(项);
	}
	提示区.append(标题, 列表);
	容器.prepend(提示区);
}

/**
 * 预览私仓草稿：引导输入令牌、拉取 Issue、解析元数据并交给 blog.js 渲染
 * @param {草稿预览参数} 参数
 * @returns {Promise<void>}
 */
export async function 预览草稿(参数) {
	const { 编号, 容器, 动态加载自增计数器拷贝, 渲染正文 } = 参数;
	const 已失效 = () =>
		动态加载自增计数器拷贝 !== 动态加载自增计数器 || !容器.isConnected;
	显示或隐藏进度条(false);

	try {
		await 添加脚本("/js/lib/issue-meta.js");
	} catch (错误) {
		if (已失效()) return;
		console.error("草稿元数据解析模块加载失败:", 错误);
		容器.replaceChildren(
			创建错误占位({
				标题文本: "草稿预览加载失败",
				消息: "元数据解析模块加载失败，请检查网络后重试。",
				允许重试: true,
				允许重新输入令牌: false,
				重试: () => 预览草稿(参数),
				重新输入令牌: () => {},
			})
		);
		return;
	}

	let 待显示错误 = "";
	while (true) {
		if (已失效()) return;
		let 令牌 = 内存令牌,
			占位;
		if (!令牌) {
			const 表单状态 = 创建令牌表单({ 编号, 错误消息: 待显示错误 });
			待显示错误 = "";
			占位 = 表单状态.元素;
			容器.replaceChildren(占位);
			const 结果 = await 表单状态.等待;
			if (已失效()) return;
			令牌 = 结果.令牌;
			占位 = 结果.占位;
			内存令牌 = 令牌;
			表单状态.设置加载中(true);
		} else {
			占位 = 创建加载占位(编号);
			容器.replaceChildren(占位);
		}

		let issue;
		try {
			issue = await 请求Issue(编号, 令牌);
		} catch (错误) {
			if (已失效()) return;
			if (错误 instanceof GitHub请求错误 && 错误.状态码 === 401) {
				内存令牌 = null;
				待显示错误 = 错误.message;
				continue;
			}
			console.error(错误);
			容器.replaceChildren(
				创建错误占位({
					标题文本: "草稿加载失败",
					消息: 错误 instanceof Error ? 错误.message : String(错误),
					允许重试: true,
					允许重新输入令牌: true,
					重试: () => 预览草稿(参数),
					重新输入令牌: () => {
							内存令牌 = null;
							预览草稿(参数);
						},
				})
			);
			return;
		}
		if (已失效()) return;

		try {
			const 解析结果 = 解析草稿(
					typeof issue.body === "string" ? issue.body : "",
					编号
				),
				文章信息 = 组装文章信息(解析结果.元数据, issue);
			for (const 样式 of 文章信息.styles || [])
				添加样式(样式).catch(错误 => console.error("草稿样式加载失败:", 样式, 错误));

			/** @type {string[]} */
			const 图片失败列表 = [];
			const 警告 = `> ⚠️ 正在预览私仓草稿（Issue #${编号}），内容尚未发布\n\n`;
			const 已渲染 = await 渲染正文(文章信息, 警告 + 解析结果.正文, 动态加载自增计数器拷贝, {
				正文占位: 占位,
				编辑历史: {
					地址: `https://github.com/${草稿仓库}/issues/${编号}`,
					文本: "在 GitHub 查看草稿 Issue",
				},
				处理正文元素: 创建正文处理函数(令牌, 图片失败列表),
				更新页面标题: true,
			});
			if (!已渲染 || 已失效()) return;
			if (解析结果.错误列表.length)
				插入草稿提示(容器, "草稿元数据提示", 解析结果.错误列表);
			if (图片失败列表.length)
				插入草稿提示(容器, "以下草稿图片未能获取临时访问地址，可能无法显示", 图片失败列表);
			return;
		} catch (错误) {
			if (已失效()) return;
			if (错误 instanceof GitHub请求错误 && 错误.状态码 === 401) {
				内存令牌 = null;
				待显示错误 = 错误.message;
				continue;
			}
			console.error(错误);
			容器.replaceChildren(
				创建错误占位({
					标题文本: "草稿渲染失败",
					消息: 错误 instanceof Error ? 错误.message : String(错误),
					允许重试: true,
					允许重新输入令牌: true,
					重试: () => 预览草稿(参数),
					重新输入令牌: () => {
							内存令牌 = null;
							预览草稿(参数);
						},
				})
			);
			return;
		}
	}
}
