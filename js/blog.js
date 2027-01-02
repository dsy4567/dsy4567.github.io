/**
 * @fileoverview 为 /blog.html 渲染博客相关元素
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

添加脚本("/js/lib/highlight.min.js");
添加样式("/css/hl.min.css");
添加样式(
	`https://${站点域名}/google-fonts?family=Source+Code+Pro:wght@400&display=swap`,
	"anonymous"
);

//#region 常量和全局变量
/**
 * 强制预览文章：为 true 时，在本地开发域名下拉取本地文章的博客 Markdown 源文件
 * （/blog/<id>/index.md）就地渲染，覆盖页面已有的构建产物，便于本地预览编辑中的文章。
 * 有远程地址的外链文章不受此开关影响，始终按 url 加载
 */
const 免构建预览文章 = true;
/** 强制预览时追加到 Markdown 最前面的警告提示，提醒尽快运行构建命令 */
const 预览警告 = "> ⚠️正在预览编辑中的文章，请记得运行构建命令\n\n";
/** 免构建预览下轮询 index.md 的间隔（毫秒） */
const 预览轮询间隔 = 2000;

/** 博客列表每页展示的文章数 */
const 每页文章数 = 5;
/** 文章页底部推荐的文章条数 */
const 推荐文章数 = 6;

/** 评论区的提前触发距离：评论区距视口这么近才请求并渲染评论 */
const 评论提前触发距离 = "600px";
/** 评论区每页展示的评论条数 */
const 每页评论数 = 10;

/** GitHub 域名白名单：匹配 github.com 及其子域，配合协议校验放行 GitHub 链接 */
const GitHub域名正则 = /(^|\.)(github\.com|githubusercontent\.com)$/;
/** 图片 alt 中的尺寸前缀，如 s:640x480 */
const 图片尺寸正则 = /^s:[0-9]+(\.[0-9]+)?x[0-9]+(\.[0-9]+)?/gi;
/** GitHub API Link 响应头中 rel="last" 的末页页码条目 */
const 末页页码正则 = /<[^>]*[?&]page=(\d+)[^>]*>\s*;\s*rel="last"/;
/** 正整数（无前导零），用于校验草稿 issue 编号 */
const 正整数正则 = /^[1-9]\d*$/;

let /** @type {文章信息[]} */ 所有文章信息 = [],
	路径 = 获取清理后当前路径(),
	/**
	 * 文章列表内存缓存：保存本次会话最近一次拉取到的 /json/blog.json，
	 * 再次进入 /blog.html 时先渲染缓存，同时后台静默拉取最新列表（见 静默更新文章列表）
	 * @type {文章信息[] | null}
	 */
	文章列表缓存 = null,
	/** marked 的公式扩展只需注册一次，_main 在动态换页时会再次执行 */
	数学扩展已注册 = false;

/** 已发起的文章交互脚本加载：站点路径 → 模块 Promise，同一脚本只 import 一次 */
const /** @type {Map<string, Promise<any>>} */ 交互脚本模块 = new Map();
/** 当前页面已执行的文章交互脚本留下的清理函数，换页或重渲染前逆序调用 */
const /** @type {(() => void)[]} */ 交互清理函数列表 = [];

let 入口函数首次调用 = false;

/** 当前文章页的评论区观察器；换页重建评论区时需重新创建 */
let /** @type {IntersectionObserver | null} */ 评论区观察器 = null;

/** 当前预览轮询的清理函数：重复启动预览或离开页面时调用，回收定时器与事件监听 */
let /** @type {(() => void) | null} */ 停止当前预览轮询 = null,
	/** 预览轮询代次：停止或重启轮询时递增，使在途请求的结果失效 */
	预览轮询代次 = 0,
	/** 预览正文渲染代次：同页热更新不会自增 动态加载自增计数器，用此代次丢弃乱序完成的旧渲染 */
	预览渲染代次 = 0;
//#endregion

//#region 类型定义
/**
 * @typedef {object} 渲染文章选项
 * @property {{ 地址: string, 文本: string }} [编辑历史] - 自定义底部编辑历史链接
 * @property {boolean} [更新页面标题] - 是否根据正文 h1 更新 document.title
 */

/**
 * 评论区上下文：每篇文章一份，换页重建评论区时整体丢弃
 * @typedef {object} 评论区上下文
 * @property {number} issue - 已校验的 issue 编号
 * @property {string} 接口 - issues/<编号>/comments 接口地址
 * @property {number} 动态加载自增计数器拷贝 - 发起评论加载时的代次，用于判断页面是否已切换
 * @property {number} 当前页 - 展示页码，1 表示最新一页
 * @property {number} 总页数 - 展示页数，评论区为空时也按 1 页处理
 * @property {number} 总条数 - 0 表示尚未确定
 * @property {Map<number, any[]>} 接口页缓存 - 接口页码 → 该页原始评论（升序）
 * @property {number} 请求代次 - 递增后丢弃乱序返回的旧页请求
 * @property {any} 净化模块 - 动态加载的 purify-comments.js
 * @property {HTMLElement} 列表元素 - 评论列表容器，切页时整体替换其内容
 * @property {HTMLElement} 概况元素 - 「共 N 条评论」与全部评论链接
 * @property {{ 元素: HTMLElement, 更新: (当前页: number, 总页数: number) => void } | null} 分页条
 */
//#endregion

//#region 通用工具
/**
 * 以文章 id 为种子挑选默认封面：同一篇文章始终得到同一张图，不同文章尽量落在不同的图上
 * @param {string} 文章id - 文章 id
 * @returns {string} 默认封面地址
 */
function 获取默认封面(文章id) {
	let 哈希 = 0;
	for (let i = 0; i < 文章id.length; i++) 哈希 = (哈希 * 31 + 文章id.charCodeAt(i)) >>> 0;
	return 博客默认封面[哈希 % 博客默认封面.length];
}
/**
 * 高亮目标元素中的代码
 * @param {Element} 目标 目标元素
 */
async function 高亮代码(目标) {
	return 添加脚本("/js/lib/highlight.min.js").then(() => {
		const _通用计数器 = 通用计数器++;
		批量低阻塞操作(目标.querySelectorAll("pre > code"), (元素, 索引) => {
			// console.time(`高亮代码 id:${_通用计数器}`);

			hljs.highlightElement(元素);
			const s = 元素.classList[0]?.split("-")[1];
			元素.setAttribute("data-lang", hljs.getLanguage(s)?.name || "未知");

			// console.log(_通用计数器, 元素);
			// console.timeEnd(`高亮代码 id:${_通用计数器}`);
		});
	});
}
/**
 * 确保构建期已渲染的公式有样式可用。
 * 动态换页只替换正文，目标页 head 里的 katex.min.css 不会被解析，
 * 缺样式时 KaTeX 的视觉副本会与 MathML 副本并排显示成两份公式
 */
function 确保公式样式() {
	if (qs("main > .右 .数学[data-已渲染]")) 添加样式("/css/katex.min.css").catch(() => {});
}
/**
 * 为容器内尚未渲染的公式加载 KaTeX 并渲染。
 * 构建期产物已带 data-已渲染，直接跳过，因此文章页不会为公式额外加载脚本
 * @param {Element | DocumentFragment} 容器
 * @returns {Promise<void>}
 */
async function 渲染数学(容器) {
	const 公式元素们 = 容器.querySelectorAll(".数学[data-tex]:not([data-已渲染])");
	if (!公式元素们.length) return;
	try {
		await Promise.all([添加脚本("/js/lib/katex.min.js"), 添加样式("/css/katex.min.css")]);
		for (const 元素 of 公式元素们) {
			const tex = /** @type {HTMLElement} */ (元素).dataset.tex || "",
				是否块级 = 元素.classList.contains("块级");
			元素.innerHTML = katex.renderToString(tex, {
				displayMode: 是否块级,
				throwOnError: false,
				strict: false,
				trust: false,
				maxExpand: 1000,
				output: "htmlAndMathml",
			});
			元素.setAttribute("data-已渲染", "");
		}
	} catch (e) {
		// 加载失败时保留 TeX 原文，至少还能读出公式内容
		console.error(e);
	}
}
/**
 * 提取元素的纯文本：公式节点里同时有 MathML 与视觉 HTML 两份文本，
 * 直接取 innerText 会重复（如 x2x^2x2），这里统一换成 data-tex 里的 TeX 原文
 * @param {Element | null | undefined} 元素
 * @returns {string}
 */
function 获取纯文本(元素) {
	if (!元素) return "";
	if (!元素.querySelector(".数学")) return /** @type {HTMLElement} */ (元素).innerText;
	// cloneNode 的返回类型是 Node，实际类型与元素一致，这里断言回 Element 才能查询子节点
	const 克隆 = /** @type {Element} */ (元素.cloneNode(true));
	for (const 公式 of 克隆.querySelectorAll(".数学"))
		公式.replaceWith(公式.getAttribute("data-tex") || "");
	return /** @type {HTMLElement} */ (克隆).innerText || "";
}
/**
 * 解析来自 GitHub API 的链接，只放行 https 且域名为 GitHub 的地址
 * 解析失败或协议、域名不在白名单内时返回空字符串，调用方应跳过赋值，
 * 避免 javascript: 等危险协议被写入 href/src
 * @param {string} url
 * @returns {string}
 */
function 解析GitHub链接(url) {
	try {
		const u = new URL(url);
		return u.protocol === "https:" && GitHub域名正则.test(u.hostname) ? u.href : "";
	} catch (e) {
		return "";
	}
}
//#endregion

//#region 公共组件
/**
 * 创建分页条：首页、上一页、页码（可点击输入）、下一页、末页。
 * 页码按钮旁另有一个默认隐藏的输入区，点击页码后显示并聚焦输入框。
 * 传入 生成地址 时渲染为链接（列表页，跳转由 main.js 接管）；不传时渲染为按钮并调用 跳转，
 * 供评论区的页内翻页使用，不改变地址栏
 * @param {object} 选项
 * @param {number} 选项.当前页
 * @param {number} 选项.总页数
 * @param {(页码: number) => string} [选项.生成地址] - 传入时渲染为链接
 * @param {(页码: number) => void} [选项.跳转] - 点击翻页控件时调用
 * @param {[string, string, string, string]} [选项.标题列表] - 首页、上一页、下一页、末页的标题
 * @param {[string, string]} [选项.边界提示] - 已在首页、已在末页时的提示
 * @returns {{ 元素: HTMLElement, 更新: (当前页: number, 总页数: number) => void }}
 */
function 创建分页条({
	当前页,
	总页数,
	生成地址,
	跳转,
	标题列表 = ["转到第一页", "上一页", "下一页", "转到最后一页"],
	边界提示 = ["已位于第一页", "已位于最后一页"],
}) {
	const 容器 = ce("nav"),
		页码按钮 = ce("button"),
		输入容器 = ce("span"),
		页码输入 = ce("input");
	let 当前状态 = 当前页,
		总页数状态 = 总页数;

	容器.className = "分页";
	容器.setAttribute("aria-label", "分页");

	/**
	 * 创建翻页控件：有 生成地址 时为链接，否则为按钮
	 * @param {string} 图标名
	 * @param {boolean} 镜像 - 是否水平镜像（右侧图标直接复用左侧图标）
	 */
	const 创建翻页控件 = (图标名, 镜像) => {
		/** @type {HTMLAnchorElement | HTMLButtonElement} */
		let 控件;
		if (生成地址) 控件 = ce("a");
		else {
			控件 = ce("button");
			控件.type = "button";
		}
		控件.className = "按钮 按钮-圆形 分页按钮" + (镜像 ? " 镜像" : "");
		控件.insertAdjacentHTML("afterbegin", `<svg data-icon="${图标名}"></svg>`);
		return 控件;
	};

	/**
	 * 四个翻页控件：目标页与禁用条件都按当前状态实时求值，切页后只需调 更新，无需重建 DOM
	 */
	const 翻页控件列表 = [
		{
			控件: 创建翻页控件("双左", false),
			目标页: () => 1,
			标题: 标题列表[0],
			禁用: () => 当前状态 === 1,
			禁用提示: 边界提示[0],
		},
		{
			控件: 创建翻页控件("左", false),
			目标页: () => Math.max(1, 当前状态 - 1),
			标题: 标题列表[1],
			禁用: () => 当前状态 === 1,
			禁用提示: 边界提示[0],
		},
		{
			控件: 创建翻页控件("左", true),
			目标页: () => Math.min(总页数状态, 当前状态 + 1),
			标题: 标题列表[2],
			禁用: () => 当前状态 === 总页数状态,
			禁用提示: 边界提示[1],
		},
		{
			控件: 创建翻页控件("双左", true),
			目标页: () => 总页数状态,
			标题: 标题列表[3],
			禁用: () => 当前状态 === 总页数状态,
			禁用提示: 边界提示[1],
		},
	];

	for (const 项 of 翻页控件列表)
		项.控件.addEventListener("click", 事件 => {
			if (项.禁用()) {
				事件.preventDefault();
				// 必须同时阻止冒泡：站内链接的动态加载由 main.js 在 window 上统一接管，不会检查 defaultPrevented
				事件.stopPropagation();
				提示(项.禁用提示);
				return;
			}
			// 链接由其 href 导航，列表页的换页由 main.js 接管
			if (生成地址) return;
			事件.preventDefault();
			跳转?.(项.目标页());
		});

	页码按钮.type = "button";
	页码按钮.className = "按钮 分页按钮 分页页码";
	页码按钮.title = "点击以输入页码";

	页码输入.className = "页码输入";
	页码输入.type = "text";
	页码输入.inputMode = "numeric";
	页码输入.setAttribute("aria-label", "页码");
	输入容器.className = "分页输入";
	输入容器.append("转到第 ", 页码输入, " 页");

	/** 收起输入区，把焦点还给页码按钮 */
	const 收起输入 = () => {
		页码输入.value = "";
		页码按钮.classList.remove("输入中");
		输入容器.classList.remove("输入中");
		页码按钮.focus();
	};

	页码按钮.addEventListener("click", () => {
		页码按钮.classList.add("输入中");
		输入容器.classList.add("输入中");
		页码输入.value = String(当前状态);
		页码输入.focus();
		页码输入.select();
	});

	页码输入.addEventListener("keydown", 事件 => {
		if (事件.key === "Escape") {
			事件.preventDefault();
			收起输入();
			return;
		}
		if (事件.key !== "Enter") return;
		事件.preventDefault();
		const 目标页 = Number(页码输入.value.trim());
		if (!Number.isInteger(目标页)) {
			提示(`请输入 1 到 ${总页数状态} 之间的页码`);
			return;
		}
		// 合法整数越界时直接跳到第一页/最后一页
		const 目标页收敛 = Math.min(Math.max(目标页, 1), 总页数状态);
		if (目标页收敛 === 当前状态) return 收起输入();
		收起输入();
		跳转?.(目标页收敛);
	});

	/**
	 * 同步当前页：更新页码文本、各控件的地址与边界态
	 * @param {number} 新当前页
	 * @param {number} 新总页数
	 */
	const 更新 = (新当前页, 新总页数) => {
		当前状态 = 新当前页;
		总页数状态 = 新总页数;
		页码按钮.textContent = `第${当前状态}页，共${总页数状态}页`;
		for (const 项 of 翻页控件列表) {
			const 禁用中 = 项.禁用();
			项.控件.classList.toggle("禁用", 禁用中);
			项.控件.title = 项.标题;
			项.控件.setAttribute("aria-label", 项.标题);
			if (禁用中) 项.控件.setAttribute("aria-disabled", "true");
			else 项.控件.removeAttribute("aria-disabled");
			if (生成地址) /** @type {HTMLAnchorElement} */ (项.控件).href = 生成地址(项.目标页());
		}
	};

	更新(当前页, 总页数);

	容器.append(
		翻页控件列表[0].控件,
		翻页控件列表[1].控件,
		页码按钮,
		输入容器,
		翻页控件列表[2].控件,
		翻页控件列表[3].控件
	);
	return { 元素: 容器, 更新 };
}

// ===文章页渲染
/**
 * 渲染当前文章页：注册封面、补全路径、按需获取源文本并更新 SEO，出错时展示失败提示
 * @param {文章信息} 文章信息
 * @returns {Promise<void>}
 */
async function 渲染当前文章页(文章信息) {
	const 代次 = 动态加载自增计数器;
	try {
		// 直接访问文章页时，构建产物已声明好封面层；此处只为 SPA 换页补注册，优先级见 global.js 的 顶部大图优先级
		if (入口函数首次调用)
			更新顶部大图({
				url: 文章信息.cover || 获取默认封面(文章信息.id),
				优先级: 文章信息.cover ? 顶部大图优先级.文章封面 : 顶部大图优先级.文章随机封面,
			});
		await new Promise(
			/** @type {() => void} */ resolve => {
				延迟执行("DOMContentLoaded", resolve, 0);
			}
		);
		if (!location.pathname.endsWith("/")) location.href = `/blog/${文章信息.id}/`;
		const 右 = qs("main > .右", true);
		if (!右) return;

		const 源文本 = await 获取当前文章源文本(文章信息);
		if (代次 !== 动态加载自增计数器) return;
		const 正文根元素 = await 渲染文章(源文本, 文章信息);
		if (代次 !== 动态加载自增计数器) return;
		if (typeof 源文本 === "string" && 正文根元素) 更新文章SEO(文章信息, 正文根元素);
		if (是否免构建预览(文章信息)) {
			// 首次拉到预览源文本时剥掉警告前缀作为基线；首次拉取失败（null）则以 null 为基线，首轮轮询成功后再覆盖构建产物
			const 初始源文本 = 源文本?.startsWith(预览警告) ? 源文本.slice(预览警告.length) : null;
			启动预览轮询(文章信息, 初始源文本, location.pathname);
		}
	} catch (e) {
		console.error(e);
		阻止搜索引擎收录();
		显示或隐藏进度条(false);
		const 正在加载文章提示 = gd("正在加载文章提示");
		if (正在加载文章提示)
			正在加载文章提示.innerHTML =
				"加载失败, 加载时可能遇到了错误, 或此文章不存在。<a href=''>点击重试</a>";
	}
}
/**
 * 获取当前文章页的 Markdown 源文本：免构建预览优先，其次外链文章；都不可用时返回 null（沿用构建产物正文）
 * @param {文章信息} 文章信息
 * @returns {Promise<string | null>}
 */
async function 获取当前文章源文本(文章信息) {
	// 强制预览仅在本地开发域名下生效，避免线上直接读取未构建的源文件；
	// 有远程地址的外链文章不受开关影响，始终按 url 加载
	if (是否免构建预览(文章信息)) {
		const res = await fetch(`/blog/${encodeURIComponent(文章信息.id)}/index.md`).catch(
			() => null
		);
		if (res?.ok) return 预览警告 + (await res.text());
	}
	if (文章信息.url) return await (await fetch(文章信息.url)).text();
	return null;
}
/**
 * 是否对当前文章启用免构建预览：开关开启、本地开发域名且非外链文章
 * @param {文章信息} 文章信息
 * @returns {boolean}
 */
function 是否免构建预览(文章信息) {
	return 免构建预览文章 && 本地开发域名.includes(location.hostname) && !文章信息.url;
}

//#region 免构建预览轮询
/**
 * 启动免构建预览轮询：定时拉取 index.md，无交互脚本时就地热更新正文，有交互脚本时仅弹横幅提示手动刷新。
 * 页面不可见时暂停请求，恢复可见时立即拉一轮；路径变化或离开文章页时自动停止并清理监听
 * @param {文章信息} 文章信息
 * @param {string | null} 初始源文本 - 首次拉到的原始 Markdown（不含 预览警告）；为 null 表示尚未拉到源文本
 * @param {string} 文章路径 - 启动时的 pathname，用于判断后续轮询是否仍停留在当前文章
 */
function 启动预览轮询(文章信息, 初始源文本, 文章路径) {
	停止当前预览轮询?.();
	const 轮询代次 = ++预览轮询代次,
		含交互脚本 = !!文章信息.scripts?.length,
		地址 = `/blog/${encodeURIComponent(文章信息.id)}/index.md`;
	let 已渲染源文本 = 初始源文本,
		已提示源文本 = 初始源文本,
		定时器 = /** @type {ReturnType<typeof setTimeout> | null} */ (null),
		请求中 = false,
		已销毁 = false;

	/** 停止本轮轮询并移除全部监听 */
	function 停止预览轮询() {
		if (已销毁) return;
		已销毁 = true;
		if (定时器 !== null) clearTimeout(定时器);
		removeEventListener("URL发生变化", 处理换页);
		document.removeEventListener("visibilitychange", 处理可见性变化);
		if (停止当前预览轮询 === 停止预览轮询) 停止当前预览轮询 = null;
	}

	/** 是否仍是当前有效的预览轮询 */
	const 轮询有效 = () => !已销毁 && 轮询代次 === 预览轮询代次 && location.pathname === 文章路径;

	/** 安排下一次轮询：先清掉已有定时器，避免恢复可见立即拉取与原定时器重复并存 */
	const 安排下一轮 = () => {
		if (!轮询有效()) {
			停止预览轮询();
			return;
		}
		if (定时器 !== null) clearTimeout(定时器);
		定时器 = setTimeout(() => {
			定时器 = null;
			void 拉取并处理();
		}, 预览轮询间隔);
	};

	const 拉取并处理 = async () => {
		if (!轮询有效()) return 停止预览轮询();
		// 页面不可见时跳过请求只排下一轮；已有请求在途时交给在途请求收尾排期
		if (document.hidden || 请求中) return 安排下一轮();
		请求中 = true;
		try {
			const res = await fetch(地址, { cache: "no-cache" });
			if (!res.ok) return;
			const 源文本 = await res.text();
			if (!轮询有效()) return;
			if (含交互脚本) {
				// 交互脚本经 import() 缓存且副作用无法随正文替换清理，只提醒手动刷新；
				// 记录已提示文本，避免横幅 10 秒自动隐藏后对同一份未刷新内容反复弹窗
				if (源文本 !== 已提示源文本) {
					已提示源文本 = 源文本;
					添加横幅('预览内容已更新，当前文章含交互脚本，<a href="">点击这里手动刷新</a>');
				}
			} else if (源文本 !== 已渲染源文本 && (await 热更新预览正文(源文本, 文章信息)))
				已渲染源文本 = 源文本;
		} catch (e) {
			// 保存中途读取或网络抖动导致的失败静默跳过，下一轮自动重试
			console.warn("预览轮询拉取失败，稍后重试：", e);
		} finally {
			请求中 = false;
			安排下一轮();
		}
	};

	function 处理换页() {
		// main.js 在 pushState/replaceState 之后才派发 URL发生变化，此时 location.pathname 已是新地址
		if (location.pathname !== 文章路径) 停止预览轮询();
	}
	function 处理可见性变化() {
		if (!document.hidden) void 拉取并处理();
	}

	停止当前预览轮询 = 停止预览轮询;
	addEventListener("URL发生变化", 处理换页);
	document.addEventListener("visibilitychange", 处理可见性变化);
	安排下一轮();
}

/**
 * 预览热更新：用新 Markdown 源文本整体替换右栏内容并复用文章后处理，不整页刷新。
 * 右栏子节点（正文、阅读完成哨兵、推荐文章、评论区）全部由博客渲染产生，可整体替换；
 * 左栏旧目录与上一轮的观察器/交互需单独清理，避免目录重复或旧评论观察器残留
 * @param {string} 源文本 - 原始 Markdown（不含 预览警告）
 * @param {文章信息} 文章信息
 * @returns {Promise<boolean>} 是否成功完成挂载
 */
async function 热更新预览正文(源文本, 文章信息) {
	const 渲染代次 = ++预览渲染代次,
		页面代次 = 动态加载自增计数器,
		右 = qs("main > .右", true);
	if (!右) return false;

	const 正文元素 = 构建正文元素(预览警告 + 源文本, 文章信息);
	// 与 挂载正文元素 一致：先在游离节点里渲染公式，用户不会看到未渲染的 TeX
	await 渲染数学(正文元素);
	if (渲染代次 !== 预览渲染代次 || 页面代次 !== 动态加载自增计数器 || !右.isConnected)
		return false;

	const 滚动位置 = window.scrollY;
	清理交互();
	评论区观察器?.disconnect();
	评论区观察器 = null;
	qs("main > .左 .目录")?.remove();

	右.replaceChildren(正文元素);
	window.scrollTo(0, 滚动位置);
	if (!(await 渲染文章后处理(右, 正文元素, 文章信息, 页面代次))) return false;
	更新文章SEO(文章信息, 正文元素);
	window.scrollTo(0, 滚动位置);
	return true;
}
//#endregion
/**
 * 更新文章页的 SEO 元数据：描述取正文第一段，标题取正文 h1
 * @param {文章信息} 文章信息
 * @param {Element} 正文根元素
 */
function 更新文章SEO(文章信息, 正文根元素) {
	const 描述 = 获取纯文本(正文根元素.querySelector("p")) || "此文章无法提供描述";
	qs("meta[name='description']")?.setAttribute("content", 描述);
	qs('meta[property="og:description"]')?.setAttribute("content", 描述);
	qs('meta[property="og:title"]')?.setAttribute(
		"content",
		(获取纯文本(正文根元素.querySelector("h1")) || "无标题") + " | " + document.title
	);
	qs('meta[property="og:url"]')?.setAttribute(
		"content",
		`https://${兜底域名}/blog/${文章信息.id}/`
	);
	qs('meta[property="og:image"]')?.setAttribute(
		"content",
		new URL(文章信息.cover || 获取默认封面(文章信息.id), location.href).href
	);
}
/**
 * 渲染文章：源文本为 null 时沿用构建产物已渲染的正文，否则由源文本构建并挂载正文，
 * 随后执行正文标记、交互脚本、编辑历史、目录、高亮、阅读完成、推荐与评论区等后处理
 * @param {string | null} 源文本 - Markdown 源文本；null 表示正文已渲染好
 * @param {文章信息} 文章信息
 * @returns {Promise<Element | null>} 正文根元素；换页中止时为 null
 */
async function 渲染文章(源文本, 文章信息) {
	const 代次 = 动态加载自增计数器,
		右 = qs("main > .右", true);
	if (!右) return null;
	let 正文根元素 = qs("main > .右 > article");
	if (typeof 源文本 === "string") {
		const 新正文元素 = 构建正文元素(源文本, 文章信息);
		if (!(await 挂载正文元素(新正文元素, 代次))) return null;
		正文根元素 = 新正文元素;
	}
	if (!(await 渲染文章后处理(右, 正文根元素, 文章信息, 代次))) return null;
	return 正文根元素;
}
/**
 * 处理容器内图片：统一开启懒加载，从 alt 的 s:宽x高 前缀设置 width/height，并剔除跳过压缩标记 n:
 * @param {HTMLElement} 容器
 * @returns {void}
 */
function 处理图片尺寸与懒加载(容器) {
	for (const img of 容器.getElementsByTagName("img")) {
		img.loading = "lazy";
		const m = img.alt.match(图片尺寸正则);
		if (m) {
			img.alt = img.alt.replace(m[0], "");
			[img.width, img.height] = m[0]
				.replaceAll("s:", "")
				.split("x")
				.map(s => +s);
		}
		// 剔除源文件里的跳过压缩标记 n:，不在渲染结果中暴露
		img.alt = img.alt.replace(/^\s*n:\s*/i, "");
	}
}
/**
 * 由 Markdown 源文本构建正文元素：解析 Markdown、追加许可与元数据、设置图片尺寸与懒加载
 * @param {string} 源文本
 * @param {文章信息} 文章信息
 * @returns {HTMLElement}
 */
function 构建正文元素(源文本, 文章信息) {
	let arti = ce("section"),
		// innerHTML 解析时就会按当时的属性触发图片加载，事后补 img.loading 已来不及；
		// 必须在写入 innerHTML 前就把 loading="lazy" 放进 HTML 字符串（置于首位，重复属性解析时以首个为准）
		html = 源文本 && marked.parse(源文本).replace(/<img(?=[\s>])/gi, '<img loading="lazy"'),
		span = ce("span");
	arti.innerHTML =
		html +
		(html.includes('<nocopyright value="true"></nocopyright>')
			? ""
			: '<hr />如无特别说明，本作品采用<a rel="license" href="https://www.creativecommons.org/licenses/by-sa/4.0/">CC BY-NC-SA 4.0</a>进行许可。<br />');

	const 标签html = (() => {
		let html = "";
		for (const 标签 of 文章信息.tags || [])
			html += `<a href="/blog.html?tag=${标签}">${标签}</a> `;
		return html.trim();
	})();
	const 发表时间 = new Date(文章信息.date),
		更新时间 = new Date(文章信息.updated);
	span.innerHTML = `发表于: <time datetime="${发表时间.toISOString()}">${发表时间.toLocaleString()}</time>, 更新于: <time datetime="${更新时间.toISOString()}">${更新时间.toLocaleString()}</time>${标签html ? `</br>标签: ${标签html}` : ""}`;
	span.classList.add("元数据");
	arti.append(span);
	// 挂载前包好表格容器，与构建产物一致，挂载后 渲染文章后处理 里的 包裹表格 幂等跳过
	包裹表格(arti);
	处理图片尺寸与懒加载(arti);
	return arti;
}
/**
 * 把正文元素渲染公式后挂载到正文容器：优先替换指定占位，否则按已有 article、加载提示、右栏首个占位元素查找
 * @param {HTMLElement} 正文元素
 * @param {number} 代次
 * @param {Element | null} [指定占位] - 调用方指定的替换目标（草稿预览传入其占位元素）
 * @returns {Promise<boolean>} 是否成功挂载（期间换页则为 false）
 */
async function 挂载正文元素(正文元素, 代次, 指定占位) {
	// 在游离节点里先把公式渲染好再插入文档，用户看不到未渲染的 TeX，也不会产生布局偏移。
	// 构建期已渲染的公式带 data-已渲染，这里不会重复处理
	await 渲染数学(正文元素);
	if (代次 !== 动态加载自增计数器) return false;
	const 右 = qs("main > .右", true);
	if (!右) return false;
	// 优先整体替换构建产物正文；尚未构建的文章只有加载提示；草稿预览则是右栏里的占位元素
	const 占位 =
		指定占位 || qs("main > .右 > article") || gd("正在加载文章提示") || 右.firstElementChild;
	if (占位) 占位.replaceWith(正文元素);
	else 右.append(正文元素);
	return true;
}
/**
 * 正文挂载后的后处理：标记正文、执行交互脚本、追加编辑历史、生成目录、高亮、收尾与推荐/评论区
 * @param {HTMLElement} 右 - 正文容器
 * @param {Element | null} 正文根元素
 * @param {文章信息} 文章信息
 * @param {number} 代次
 * @param {渲染文章选项} [选项]
 * @returns {Promise<boolean>} 是否完整执行（期间换页中止时为 false）
 */
async function 渲染文章后处理(右, 正文根元素, 文章信息, 代次, 选项 = {}) {
	if (正文根元素) 正文根元素.classList.add("博客正文");
	// 构建产物里的正文是静态 HTML，动态渲染的正文也可能含表格，统一在此包裹
	包裹表格(右);
	// 供 main.js 的「复制代码」埋点读取文章 id；挂在正文容器上，外链文章/免构建预览替换 article 后仍可读取
	右.dataset.articleId = 文章信息.id;
	// 供文章级样式定位：交互样式表加载后不随换页移除，靠 html 上的文章 id 天然避免残留到其他页面
	document.documentElement.dataset.文章id = 文章信息.id;
	if (选项.更新页面标题) {
		const 文章标题 = 获取纯文本(正文根元素?.querySelector("h1")) || 文章信息.title || "无标题";
		document.title = `${文章标题} | 博客 | ${默认标题}`;
	}
	// 正文已挂载：执行文章声明的交互脚本（脚本与样式的下载在 _main 中已提前发起）
	await 执行交互脚本(文章信息, 右, 代次);
	// 脚本加载可能较慢：期间若已换页，后续步骤不得再往新页面上写
	if (代次 !== 动态加载自增计数器) return false;

	//#region 文章编辑历史
	// 正式文章链接到公开仓库的提交历史；私仓草稿预览通过 选项.编辑历史 指向草稿 Issue
	const 编辑历史元素 = ce("span"),
		编辑历史链接 = ce("a");
	编辑历史链接.href =
		选项.编辑历史?.地址 ||
		`https://github.com/${github仓库}/commits/main/blog/${encodeURIComponent(
			文章信息.id
		)}/index.md`;
	编辑历史链接.textContent = 选项.编辑历史?.文本 || "查看文章编辑历史";
	编辑历史元素.className = "元数据";
	编辑历史元素.append(编辑历史链接);
	正文根元素?.append(编辑历史元素);
	//#endregion

	//#region 目录
	渲染目录(右);
	//#endregion

	//#region 高亮
	高亮代码(右);
	//#endregion

	//#region 收尾
	显示或隐藏进度条(false);

	// 阅读完成：文末哨兵进入视口即视为读完，每篇文章每次渲染只上报一次。
	// 哨兵挂在正文容器上（评论区随后才追加，不会排在哨兵之前）
	const 哨兵 = ce("div");
	哨兵.style.height = "1px";
	右.append(哨兵);
	const 观察器 = new IntersectionObserver(条目 => {
		if (!条目.some(项 => 项.isIntersecting)) return;
		观察器.disconnect();
		// 换页后正文已被替换，过期代次不再上报
		if (代次 !== 动态加载自增计数器) return;
		埋点("article-read-complete", { articleId: 文章信息.id });
	});
	观察器.observe(哨兵);
	//#endregion

	//#region 推荐文章
	// 列表数据已在内存时同步插入，否则等请求完成后再按 #评论区 定位
	渲染推荐文章(文章信息, 代次);
	//#endregion

	//#region 评论区
	if (文章信息.issue) 渲染评论区(文章信息, 代次);
	//#endregion
	return true;
}
/**
 * 生成文章目录并插入左栏，同时给正文标题添加点击跳转
 * @param {HTMLElement} 右 - 正文容器
 */
function 渲染目录(右) {
	let 目录 = ce("section"),
		根列表 = ce("ul"),
		// 列表栈: 列表栈[i] 为第 i+1 级的 ul, 栈顶为当前条目的插入位置
		列表栈 = [根列表],
		上一级别 = 1;
	const 标题元素们 = 右.querySelectorAll("h1, h2, h3, h4, h5, h6"),
		最小级别 = Math.min(...[...标题元素们].map(元素 => +元素.tagName[1]), 6);
	for (const 元素 of 标题元素们) {
		if (元素.id && !元素.className.includes("可固定") && !元素.querySelector("a")) {
			元素.addEventListener("click", () => {
				location.hash = 元素.id;
			});
			元素.classList.add("可固定");
		}
		// 以最小的标题级别为第 1 级, 换算当前标题的相对层级
		const 级别 = +元素.tagName[1] - 最小级别 + 1;
		if (级别 > 上一级别)
			// 下潜: 为每一级创建子列表, 挂到上一层最后一个条目下
			for (let i = 上一级别; i < 级别; i++) {
				const 父列表 = 列表栈[列表栈.length - 1],
					子列表 = ce("ul");
				(父列表.lastElementChild || 父列表).append(子列表);
				列表栈.push(子列表);
			}
		else if (级别 < 上一级别)
			// 回退: 裁掉栈中更深层的列表（列表栈长度恒等于当前级别）
			列表栈.length = 级别;
		let li = ce("li"),
			a = ce("a");
		a.innerText = 获取纯文本(元素);
		a.href = "#" + 元素.id;
		li.append(a);
		列表栈[列表栈.length - 1].append(li);
		上一级别 = 级别;
	}
	目录.insertAdjacentHTML(
		"afterbegin",
		'<h2><svg class="小尺寸" data-icon="目录"></svg><span>目录</span></h2>'
	);
	目录.classList.add("目录");
	目录.append(根列表);
	qs("main > .左", true)?.append(目录);
	渲染图标();
}
//#endregion

//#region 文章交互脚本
/**
 * 提前发起文章交互资源的加载：样式立即插入 link，脚本立即 import，
 * 正文挂载后再由 执行交互脚本 调用模块导出的 main。
 * 加载失败只记录日志，不影响文章正文的展示
 * @param {文章信息} 文章信息 当前文章信息
 */
function 预加载交互资源(文章信息) {
	for (const 样式 of 文章信息.styles || [])
		添加样式(样式).catch(错误 => console.error("文章样式加载失败:", 样式, 错误));
	for (const 脚本 of 文章信息.scripts || []) 获取交互脚本模块(脚本);
}
/**
 * 取得文章交互脚本模块：同一路径只 import 一次，重复调用复用同一个 Promise。
 * 加载失败时清除缓存并 resolve 出 undefined，下次进入本文时可重试
 * @param {string} 脚本 脚本的站点绝对路径
 * @returns {Promise<any>}
 */
function 获取交互脚本模块(脚本) {
	let 加载 = 交互脚本模块.get(脚本);
	if (加载) return 加载;
	加载 = import(脚本).catch(错误 => {
		console.error("文章脚本加载失败:", 脚本, 错误);
		交互脚本模块.delete(脚本);
	});
	交互脚本模块.set(脚本, 加载);
	return 加载;
}
/**
 * 执行当前文章声明的交互脚本：正文挂载后调用各模块导出的 main。
 * 清理函数由脚本自行返回，留待换页时由 清理交互 执行；
 * 期间插入的 link/script 不清理，样式与模块由 添加样式 / 动态 import 的缓存复用
 * @param {文章信息} 文章信息
 * @param {HTMLElement} 容器 正文容器
 * @param {number} 动态加载自增计数器拷贝 发起渲染时的代次
 * @returns {Promise<void>}
 */
async function 执行交互脚本(文章信息, 容器, 动态加载自增计数器拷贝) {
	for (const 脚本 of 文章信息.scripts || []) {
		const 模块 = await 获取交互脚本模块(脚本);
		// 加载期间已换页：本次结果不再属于当前页面
		if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
		if (typeof 模块?.main !== "function") continue;
		try {
			const 清理 = await 模块.main({ 容器, 文章信息 });
			// main 可能是异步的：等它 resolve 期间若已换页，只能就地收尾，不能再登记到清理列表
			if (动态加载自增计数器拷贝 !== 动态加载自增计数器) {
				if (typeof 清理 === "function") 清理();
				return;
			}
			if (typeof 清理 === "function") 交互清理函数列表.push(清理);
		} catch (错误) {
			console.error("文章脚本执行失败:", 脚本, 错误);
			容器.dataset.交互失败 = "";
		}
	}
}
/**
 * 逆序执行当前页面交互脚本留下的清理函数。
 * 只回收脚本自己的状态（监听器、定时器等），不处理 link/script 标签
 */
function 清理交互() {
	while (交互清理函数列表.length) {
		const 清理 = 交互清理函数列表.pop();
		try {
			清理?.();
		} catch (错误) {
			console.error("文章脚本清理失败:", 错误);
		}
	}
}
//#endregion

//#region 推荐文章
/**
 * 为当前文章挑选推荐文章：排除当前文章、隐藏文章与已归档文章，
 * 按共同标签数降序、更新时间降序排列，不足 推荐文章数 时由最近更新的文章补齐
 * @param {文章信息} 当前文章信息
 * @param {文章信息[]} 文章列表
 * @returns {{ 文章: 文章信息, 共同标签: string[] }[]}
 */
function 获取推荐文章列表(当前文章信息, 文章列表) {
	const 当前标签 = new Set((当前文章信息.tags || []).filter(标签 => 标签 !== "已归档"));
	return 文章列表
		.filter(
			文章 =>
				文章.id !== 当前文章信息.id && !文章.hidden && !(文章.tags || []).includes("已归档")
		)
		.map(文章 => ({
			文章,
			共同标签: (文章.tags || []).filter(标签 => 标签 !== "已归档" && 当前标签.has(标签)),
		}))
		.sort(
			(甲, 乙) =>
				乙.共同标签.length - 甲.共同标签.length ||
				new Date(乙.文章.updated).getTime() - new Date(甲.文章.updated).getTime() ||
				甲.文章.id.localeCompare(乙.文章.id)
		)
		.slice(0, 推荐文章数);
}
/**
 * 渲染「推荐文章」区块：按共同标签与更新时间挑出其他文章，插入在评论区之前。
 * 请求失败或没有可推荐文章时静默跳过，不留空区块
 * @param {文章信息} 当前文章信息
 * @param {number} 动态加载自增计数器拷贝
 * @returns {Promise<void>}
 */
async function 渲染推荐文章(当前文章信息, 动态加载自增计数器拷贝) {
	const 右 = qs("main > .右", true);
	if (!右) return;
	let 文章列表 = 所有文章信息.length ? 所有文章信息 : 文章列表缓存;
	try {
		if (!文章列表) {
			文章列表 = await 请求文章列表();
			// 请求期间已换页，结果不再属于当前页面
			if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
			文章列表缓存 = 文章列表;
		}
	} catch (e) {
		console.error(e);
		return;
	}
	const 推荐列表 = 获取推荐文章列表(当前文章信息, 文章列表);
	if (!推荐列表.length) return;

	const 容器 = ce("div"),
		sect = ce("section");
	容器.className = "横向卡片容器";
	for (const [索引, { 文章, 共同标签 }] of 推荐列表.entries()) {
		const a = ce("a"),
			标题 = ce("b"),
			描述 = ce("p"),
			附加 = ce("span");
		a.className = "推荐文章项";
		a.href = `/blog/${文章.id}/`;
		// 记录推荐点击：来源文章、目标文章、展示位次与共同标签，便于评估推荐效果
		a.addEventListener("click", () => {
			埋点("related-article-click", {
				articleId: 当前文章信息.id,
				targetId: 文章.id,
				position: 索引 + 1,
				sharedTags: 共同标签.join(" "),
			});
		});
		标题.className = "推荐文章-标题";
		标题.textContent = 文章.title || "无标题";
		描述.className = "推荐文章-描述";
		描述.textContent = 文章.desc_text || "";
		附加.className = "元数据 推荐文章-附加信息";
		附加.textContent = 共同标签.length ? `共同标签：${共同标签.join(" ")}` : "最近发布";
		a.append(标题, 描述, 附加);
		// 卡片较矮时文本会被省略号截断，悬停显示完整内容
		for (const 子元素 of [标题, 描述, 附加]) 子元素.title = 子元素.innerText;
		容器.append(a);
	}
	sect.id = "推荐文章";
	sect.insertAdjacentHTML(
		"afterbegin",
		'<h2><svg class="小尺寸" data-icon="推荐"></svg><span>推荐文章</span></h2>'
	);
	sect.append(容器);

	gd("推荐文章")?.remove();
	// 数据异步返回时评论区可能已经渲染，插到它前面才能保证顺序
	const 评论区 = gd("评论区");
	if (评论区) 评论区.before(sect);
	else 右.append(sect);
	渲染图标();
}
//#endregion

//#region 评论区
/**
 * 渲染评论区框架：标题、发表评论链接、评论列表容器、评论概况与「加载中」占位。
 * 评论正文等评论区滚动接近视口时，才由 加载并渲染评论 请求并写入
 * @param {文章信息} 当前文章信息
 * @param {number} 动态加载自增计数器拷贝
 */
function 渲染评论区(当前文章信息, 动态加载自增计数器拷贝) {
	const 右元素 = qs("main > .右", true),
		issue = Number(当前文章信息.issue);
	// issue 必须是有效的正整数，避免把非预期内容拼进链接
	if (!右元素 || !Number.isInteger(issue) || issue <= 0) return;
	const sect = ce("section"),
		列表元素 = ce("div"),
		概况元素 = ce("p");
	/** @type {评论区上下文} */
	const 上下文 = {
		issue,
		接口: `https://api.github.com/repos/${github仓库}/issues/${issue}/comments`,
		动态加载自增计数器拷贝,
		当前页: 1,
		总页数: 0,
		总条数: 0,
		接口页缓存: new Map(),
		请求代次: 0,
		净化模块: null,
		列表元素,
		概况元素,
		分页条: null,
	};
	sect.id = "评论区";
	sect.innerHTML = `
<h2>
	<svg data-icon="评论" class="小尺寸"></svg>
	<span>评论</span>
</h2>
<section>
	<a
		id="评论链接"
		href="https://github.com/${github仓库}/issues/${issue}#issue-comment-box"
	>在 GitHub 上发表评论</a>
</section>`;
	列表元素.id = "评论列表";
	列表元素.className = "评论列表";
	列表元素.append(创建评论占位("加载中"));
	概况元素.className = "元数据 评论概况";
	sect.append(列表元素, 概况元素);
	右元素.append(sect);
	渲染图标();

	// 换页会重建评论区，先解除对上一篇文章评论区的观察
	评论区观察器?.disconnect();
	评论区观察器 = new IntersectionObserver(
		/** @param {IntersectionObserverEntry[]} 条目列表 */
		条目列表 => {
			if (!条目列表.some(条目 => 条目.isIntersecting)) return;
			评论区观察器?.disconnect();
			评论区观察器 = null;
			if (!sect.isConnected) return;
			加载并渲染评论(上下文);
		},
		{ rootMargin: `${评论提前触发距离} 0px` }
	);
	评论区观察器.observe(sect);
}
/**
 * 加载评论依赖并渲染第一页评论：仅在评论区滚动接近视口时由观察器调用
 * @param {评论区上下文} 上下文
 */
async function 加载并渲染评论(上下文) {
	try {
		// 净化模块与 DOMPurify 并行加载，两者均在请求 GitHub API 之前完成
		const [净化模块] = await Promise.all([
			import("./purify-comments.js"),
			添加脚本("/js/lib/purify.min.js"),
		]);
		if (上下文.动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
		上下文.净化模块 = 净化模块;
		await 渲染评论页(上下文, 1);
	} catch (e) {
		处理评论加载失败(e, 上下文);
	}
}
/**
 * 请求并渲染某一页评论，同时更新评论概况与分页条
 * @param {评论区上下文} 上下文
 * @param {number} 页码 - 展示页码，1 表示最新一页
 * @param {boolean} [需要滚动=false] - 切页后把评论列表顶部滚回视口
 */
async function 渲染评论页(上下文, 页码, 需要滚动 = false) {
	const 代次 = ++上下文.请求代次,
		列表元素 = 上下文.列表元素;
	列表元素.replaceChildren(创建评论占位("加载中"));
	try {
		const { 评论列表, 总页数 } = await 请求评论页(上下文, 页码);
		// 期间又切了页或换掉了正文，丢弃本次结果
		if (代次 !== 上下文.请求代次) return;
		if (上下文.动态加载自增计数器拷贝 !== 动态加载自增计数器) return;

		const 新列表 = document.createDocumentFragment();
		for (const 评论 of 评论列表) {
			新列表.append(await 创建评论元素(评论, 上下文.净化模块));
			// 逐条渲染期间用户又切了页，停止继续渲染旧页
			if (代次 !== 上下文.请求代次) return;
		}
		if (!列表元素.isConnected) return;
		// 还没有评论时给出引导，避免评论区只剩一片空白
		列表元素.replaceChildren(
			评论列表.length ? 新列表 : 创建评论占位("还没有评论，去 GitHub 发表第一条评论吧")
		);
		上下文.当前页 = 页码;
		更新评论概况(上下文);

		// 分页条固定在评论区末尾；只有一页时不需要翻页
		if (总页数 > 1) {
			if (!上下文.分页条) {
				上下文.分页条 = 创建分页条({
					当前页: 页码,
					总页数,
					跳转: 目标页 => 渲染评论页(上下文, 目标页, true),
					标题列表: ["转到最新一页", "较新的评论", "较旧的评论", "转到最早一页"],
					边界提示: ["已经是最新的评论", "已经是最早的评论"],
				});
				上下文.分页条.元素.classList.add("评论分页");
				上下文.概况元素.after(上下文.分页条.元素);
				// 分页条的图标占位是评论区渲染完成后才插入的，此前对评论区调用的 渲染图标 扫不到它，
				// 必须单独补一次，否则分页按钮里只剩空的 svg 占位
				渲染图标({
					要渲染图标的元素: 上下文.分页条.元素.getElementsByTagName("svg"),
				});
			}
			上下文.分页条.更新(页码, 总页数);
		}

		// 高亮
		await 高亮代码(列表元素);
		if (需要滚动) 滚动到可见区域("#评论区");
	} catch (e) {
		处理评论加载失败(e, 上下文);
	}
}
/**
 * 请求指定展示页码的评论。
 * GitHub 的 issue 评论接口固定按 ID 升序返回、不支持 sort/direction，
 * 因此展示页码不能直接换算成接口页码：先由总条数逆推出该页评论在接口里的全局下标区间，
 * 再取覆盖该区间的接口页（最多两页）切片并倒序，使第 1 页正好是最新的 每页评论数 条。
 * 已请求过的接口页会缓存，来回翻页不重复下载
 * @param {评论区上下文} 上下文
 * @param {number} 页码 - 展示页码，1 表示最新一页
 * @returns {Promise<{ 评论列表: any[], 总页数: number }>}
 */
async function 请求评论页(上下文, 页码) {
	/**
	 * @param {number} 接口页码
	 * @returns {Promise<Response>}
	 */
	const 请求页 = async 接口页码 => {
		const res = await fetch(`${上下文.接口}?per_page=${每页评论数}&page=${接口页码}`);
		// GitHub API 在限流、异常等情况下返回非 2xx，统一抛错交由调用方渲染提示
		if (!res.ok) throw new Error("评论请求失败, 状态码: " + res.status);
		return res;
	};
	/**
	 * @param {Response} res
	 * @returns {Promise<any[]>}
	 */
	const 解析评论数组 = res =>
		new Promise(resolve => {
			延迟执行("关键任务完成", () => resolve(res.json()), 3);
		}).then(j => (Array.isArray(j) ? j : []));

	// 首次请求顺带确定总条数：Link 头的 rel="last" 即接口末页，配合末页条数即可算出精确总数
	if (!上下文.总条数) {
		const 首页响应 = await 请求页(1),
			首页评论 = await 解析评论数组(首页响应),
			末页页码 = 解析评论末页页码(首页响应.headers.get("Link")) || 1;
		上下文.接口页缓存.set(1, 首页评论);
		if (末页页码 === 1) 上下文.总条数 = 首页评论.length;
		else {
			const 末页评论 = await 解析评论数组(await 请求页(末页页码));
			上下文.接口页缓存.set(末页页码, 末页评论);
			上下文.总条数 = (末页页码 - 1) * 每页评论数 + 末页评论.length;
		}
		// 评论区为空时也保留 1 页，避免出现「共 0 页」
		上下文.总页数 = Math.max(1, Math.ceil(上下文.总条数 / 每页评论数));
	}

	// 展示页码 1 对应接口里最新的 每页评论数 条，因此逆推出全局下标区间 [起点, 终点)
	const 终点 = Math.max(0, 上下文.总条数 - (页码 - 1) * 每页评论数),
		起点 = Math.max(0, 终点 - 每页评论数),
		首个接口页码 = Math.floor(起点 / 每页评论数) + 1,
		末个接口页码 = Math.floor((终点 - 1) / 每页评论数) + 1;
	/** @type {any[]} */
	const 原始评论 = [];
	for (let 接口页码 = 首个接口页码; 接口页码 <= 末个接口页码; 接口页码++) {
		let 该页评论 = 上下文.接口页缓存.get(接口页码);
		if (!该页评论) {
			该页评论 = await 解析评论数组(await 请求页(接口页码));
			上下文.接口页缓存.set(接口页码, 该页评论);
		}
		原始评论.push(...该页评论);
	}
	// 原始评论的首条对应第 首个接口页码 页的首条，据此把全局下标换算成数组下标
	const 首条全局下标 = (首个接口页码 - 1) * 每页评论数,
		// 页内倒序：越靠后的评论越新，排在越前面
		评论列表 = 原始评论.slice(起点 - 首条全局下标, 终点 - 首条全局下标).reverse();
	return { 评论列表, 总页数: 上下文.总页数 };
}
/**
 * 从 GitHub API 的 Link 响应头中取出最后一页的页码
 * @param {string | null} link - Link 响应头，如 `<...page=2>; rel="next", <...page=3>; rel="last"`
 * @returns {number} 末页页码；没有分页（只有一页）时为 0
 */
function 解析评论末页页码(link) {
	for (const 片段 of (link || "").split(",")) {
		const 匹配 = 片段.match(末页页码正则);
		if (匹配) return Number(匹配[1]);
	}
	return 0;
}
/**
 * 创建评论区的文字占位
 * @param {string} 文本
 * @returns {HTMLElement}
 */
function 创建评论占位(文本) {
	const 占位 = ce("p");
	占位.className = "评论占位";
	占位.textContent = 文本;
	return 占位;
}
/**
 * 更新评论概况：共 N 条评论与指向 GitHub 全部评论的链接
 * @param {评论区上下文} 上下文
 */
function 更新评论概况(上下文) {
	const 全部评论链接 = ce("a");
	全部评论链接.href = `https://github.com/${github仓库}/issues/${上下文.issue}`;
	全部评论链接.textContent = "前往 GitHub 查看全部评论";
	上下文.概况元素.replaceChildren(`共 ${上下文.总条数} 条评论，`, 全部评论链接);
}
/**
 * 创建单条评论元素
 * @param {any} 评论 - GitHub 评论接口返回的单项
 * @param {any} 净化模块 - purify-comments.js 模块
 * @returns {Promise<HTMLElement>}
 */
async function 创建评论元素(评论, 净化模块) {
	// 评论数据来自 GitHub API，属不可信输入：文本一律 textContent，链接一律属性赋值，不拼接 HTML
	// 用户被删除时 user 可能为 null，按已注销用户兜底
	const 用户 = 评论.user,
		用户主页 = 解析GitHub链接(用户?.html_url || ""),
		头像地址 = 解析GitHub链接(用户?.avatar_url || ""),
		评论元素 = ce("article"),
		用户信息 = ce("a"),
		头像 = ce("img"),
		用户名 = ce("span"),
		用户名文本 = ce("span"),
		正文 = ce("div"),
		元数据 = ce("span"),
		创建时间 = ce("time"),
		更新时间 = ce("time");
	评论元素.className = "评论";

	用户信息.className = "用户信息";
	if (用户主页) {
		用户信息.href = 用户主页;
		用户信息.setAttribute("rel", "author");
	}
	头像.className = "头像 小尺寸";
	头像.alt = (用户?.login || "已注销用户") + "的头像";
	if (头像地址) 头像.src = 头像地址;
	用户名.className = "用户名";
	用户名文本.textContent = 用户?.login || "已注销用户";
	用户名.append(用户名文本);
	用户信息.append(头像, 用户名);

	正文.className = "评论正文";
	// @ts-ignore DOMPurify 由动态脚本注入
	const 片段 = 净化模块.净化评论HTML(DOMPurify, 评论.body);
	// 评论里的公式与文章同一套渲染：片段尚未插入文档，渲染完再挂载，避免先显示 TeX 源码
	await 渲染数学(片段);
	正文.append(片段);
	包裹表格(正文);

	元数据.className = "元数据";
	创建时间.dateTime = 评论.created_at;
	创建时间.textContent = new Date(评论.created_at).toLocaleString();
	更新时间.dateTime = 评论.updated_at;
	更新时间.textContent = new Date(评论.updated_at).toLocaleString();
	元数据.append("发表于: ", 创建时间, " 更新于: ", 更新时间);
	评论元素.append(用户信息, 正文, 元数据);

	// 表情反应
	const 表情映射 = {
		"+1": "👍",
		"-1": "👎",
		laugh: "😀",
		hooray: "🎉",
		confused: "😕",
		heart: "❤️",
		rocket: "🚀",
		eyes: "👀",
	};
	let 反应文本 = "";
	for (const [名称, 表情] of Object.entries(表情映射)) {
		const 数量 = 评论.reactions?.[名称];
		if (数量) 反应文本 += 表情 + ": " + 数量 + " ";
	}
	if (反应文本) {
		const 反应 = ce("span");
		反应.className = "元数据";
		反应.textContent = 反应文本;
		评论元素.append(反应);
	}

	return 评论元素;
}
/**
 * 评论加载失败时的兜底：在评论列表区渲染提示信息，并给出指向 GitHub Issue 的链接
 * @param {unknown} e - 失败原因，仅用于控制台输出
 * @param {评论区上下文} 上下文
 */
function 处理评论加载失败(e, 上下文) {
	console.error(e);
	// 加载期间已切换页面则放弃渲染，避免污染新页面
	if (上下文.动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
	if (!上下文.列表元素.isConnected) return;
	const 失败提示 = ce("p"),
		评论链接 = ce("a");
	评论链接.href = `https://github.com/${github仓库}/issues/${上下文.issue}`;
	评论链接.textContent = "前往 GitHub 查看评论";
	失败提示.append("评论加载失败，可能是网络异常或 GitHub 接口访问受限，", 评论链接, "。");
	上下文.列表元素.replaceChildren(失败提示);
}
//#endregion

//#region 博客列表页
/**
 * @param {URL} u
 */
async function 渲染文章列表(u) {
	const 动态加载自增计数器拷贝 = 动态加载自增计数器;
	// /blog.html
	// 命中内存缓存：先用缓存渲染，同时后台静默拉取最新列表；无缓存时等网络返回
	const 缓存数据 = 文章列表缓存;
	if (缓存数据) 静默更新文章列表(动态加载自增计数器拷贝);
	(缓存数据 ? Promise.resolve(缓存数据) : 请求文章列表())
		.then(async (/** @type {Array<文章信息>} */ j) => {
			const 右 = qs("main > .右", true);
			// 请求期间已切换页面则放弃渲染，避免此前的请求污染新页面
			if (!右 || 动态加载自增计数器拷贝 !== 动态加载自增计数器) return;

			文章列表缓存 = j;
			所有文章信息 = j;
			let /** @type {Set<string>} */ 所有标签 = new Set(),
				限定标签 = u.searchParams.get("tag"),
				待添加 = [],
				骨架屏已移除 = false;
			// 带标签筛选时 canonical 指向标签页，避免与无筛选的列表页被当成重复内容
			const 规范链接 = /** @type {HTMLLinkElement | null} */ (qs("link[rel='canonical']")),
				标签查询 = 限定标签 ? `?tag=${encodeURIComponent(限定标签)}` : "";
			if (规范链接) 规范链接.href = `https://${站点域名}/blog.html${标签查询}`;
			//#region 筛选与分页
			// hidden 文章始终跳过；无标签筛选时跳过已归档文章，按标签筛选时归档文章也参与匹配
			const /** @type {文章信息[]} */ 可见文章列表 = [];
			for (const 文章 of j) {
				const 文章标签 = 文章.tags || [];
				// hidden 文章不展示，但其标签仍要进入标签栏
				文章标签.forEach(标签 => 所有标签.add(标签));
				if (文章.hidden) continue;
				const 是已归档 = 文章标签.includes("已归档");
				// 无标签筛选时隐藏已归档文章；筛选具体标签时按标签匹配放行，避免归档文章独有的标签点进去没有结果
				if (限定标签 === "已归档") {
					if (!是已归档) continue;
				} else if (限定标签 ? !文章标签.includes(限定标签) : 是已归档) continue;
				可见文章列表.push(文章);
			}

			const 总页数 = Math.ceil(可见文章列表.length / 每页文章数) || 1,
				当前页 = 解析页码(u.searchParams.get("page"), 总页数),
				起始序号 = (当前页 - 1) * 每页文章数,
				当前页文章列表 = 可见文章列表.slice(起始序号, 起始序号 + 每页文章数);
			// 页码非法（非数字、越界）时同步地址栏，避免分享或刷新后地址与展示不符
			const 原始页码 = u.searchParams.get("page");
			if (原始页码 !== null && 原始页码 !== String(当前页)) {
				if (当前页 === 1) u.searchParams.delete("page");
				else u.searchParams.set("page", String(当前页));
				history.replaceState(history.state, "", u.href);
			}
			//#endregion

			for (let i = 0; i < 当前页文章列表.length; i++) {
				const _通用计数器 = 通用计数器++;
				// console.time(`渲染文章列表 id:${_通用计数器}`);

				const 文章 = 当前页文章列表[i],
					// tags 可选, 缺失时按无标签处理
					文章标签 = 文章.tags || [];
				//#region 渲染文章列表
				const 是已归档 = 文章标签.includes("已归档");
				let a = ce("a"),
					预览 = ce("div"),
					span = ce("span"),
					arti = ce("article"),
					封面 = ce("img"),
					鼠标已移动 = false,
					鼠标按下时存在选中 = false;
				a.href = `/blog/${文章.id}/`;
				a.innerText = "阅读更多";
				a.classList.add("阅读更多链接");
				// 与正文同理：写入 innerHTML 前先注入 loading="lazy"，避免解析时提前触发请求
				预览.innerHTML = marked
					.parse(
						(是已归档 && 限定标签 !== "已归档" ? "> ⚠️ 本文章已归档\n\n" : "") +
							文章.desc
					)
					.replace(/<img(?=[\s>])/gi, '<img loading="lazy"');
				// 列表页不为公式加载 KaTeX，直接换成占位文案，避免预览里出现大段 TeX 源码
				数学扩展.填充占位公式(预览);
				const 更新时间 = new Date(文章.updated),
					标签html = 文章标签
						.map(标签 => `<a href="/blog.html?tag=${标签}">#${标签}</a>`)
						.join(" ");
				// 列表元数据只展示更新时间（精确到分钟），标签带 # 前缀；标签在左、时间在右由 CSS flex 排布
				span.innerHTML = `${标签html ? `<span class="标签列表">${标签html}</span>` : ""}<time datetime="${更新时间.toISOString()}">${更新时间.toLocaleString("zh-CN", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</time>`;
				span.classList.add("元数据");
				arti.classList.add("博客列表项");

				if (!预览.querySelector("img")) {
					// 封面.decoding = "async";
					if (i <= 1) {
						// 首屏大图优化
						封面.src = 获取默认封面(文章.id);
						const 封面地址 = 文章.cover;
						if (封面地址) {
							const I = new Image();
							I.decoding = "async";
							I.src = 封面地址;
							I.onload = () => {
								封面.src = 封面地址;
							};
						}
					} else {
						封面.src = 文章.cover || 获取默认封面(文章.id);
						封面.loading = "lazy";
					}
					封面.alt = "文章封面图";
					封面.classList.add("封面");
					span.append(封面);
				}
				arti.append(预览, a, span);
				//#endregion

				//#region 设置大小和懒加载、文字选中优化
				处理图片尺寸与懒加载(arti);

				arti.addEventListener("mousedown", 事件 => {
					鼠标已移动 = false;
					// 记录按下瞬间是否存在选区：浏览器在 mousedown 的默认行为里就清除了选区，
					// 到 click 时选区已折叠，那时再判断就晚了
					const 选区 = getSelection();
					鼠标按下时存在选中 = !!选区 && !选区.isCollapsed;
				});
				arti.addEventListener("mousemove", 事件 => {
					鼠标已移动 = true;
				});
				arti.addEventListener("click", 事件 => {
					if (
						// @ts-ignore
						事件.target?.tagName !== "A" &&
						// @ts-ignore
						事件.target?.parentElement?.tagName !== "A" &&
						!鼠标已移动 &&
						// 本次点击只是为了取消选中的文字，不当作「点击文章卡片」处理
						!鼠标按下时存在选中
					)
						_global["main.js"]?.()?.动态加载(a);
				});
				//#endregion

				if (!骨架屏已移除) {
					gd("正在加载文章提示")?.replaceWith(arti);
					await schedulerYield();
					骨架屏已移除 = true;
				} else 待添加.push(arti);

				// console.log(_通用计数器, 文章);
				// console.timeEnd(`渲染文章列表 id:${_通用计数器}`);
			}
			右.append(...待添加);
			// 分页条位于文章列表之后；只有一页时不需要翻页
			if (总页数 > 1)
				右.append(
					创建分页条({
						当前页,
						总页数,
						生成地址: 页码 => 生成分页地址(页码, 限定标签),
						跳转: 页码 => 跳转到分页(页码, 限定标签),
					}).元素
				);
			await schedulerYield();

			// 筛选结果为空（如标签只存在于隐藏文章）时也要替换骨架屏，否则页面会一直停在加载态
			if (!骨架屏已移除) {
				const 空状态 = ce("section"),
					提示 = ce("p"),
					全部文章链接 = ce("a"),
					操作提示 = ce("p");
				提示.innerText = 限定标签 ? `没有找到标签为「${限定标签}」的文章。` : "暂无文章。";
				全部文章链接.href = "/blog.html";
				全部文章链接.innerText = "查看全部文章";
				操作提示.append(全部文章链接);
				空状态.append(提示, 操作提示);
				gd("正在加载文章提示")?.replaceWith(空状态);
			}

			//#region 渲染搜索卡片、标签列表
			渲染搜索卡片();

			let 标签元素 = ce("section"),
				标签容器 = ce("div");
			const 创建标签元素 = (/** @type {string} */ 标签, 是否已归档 = false) => {
				if (标签 === "已归档" && !是否已归档) return;
				let a = ce("a");
				a.innerText = 标签;
				a.role = "listitem";
				if (标签 === 限定标签) {
					a.setAttribute("aria-label", "已选中标签项");
					a.style.border = "1px solid var(--accent-color)";
					document.title = "标签：" + 标签 + " | " + document.title;
					a.href = "/blog.html";
					// 限定标签排在容器第一位
					标签容器.prepend(a);
				} else {
					a.setAttribute("aria-label", "标签项");
					a.href = "?tag=" + 标签;
					标签容器.append(a);
				}
			};

			标签容器.setAttribute("role", "list");
			所有标签.forEach(标签 => {
				创建标签元素(标签);
			});
			创建标签元素("已归档", true);
			标签元素.insertAdjacentHTML(
				"afterbegin",
				'<h2><svg class="小尺寸" data-icon="标签"></svg><span>标签</span></h2>'
			);
			[...(document.getElementsByClassName("标签") || [])]?.forEach(元素 => {
				元素.remove();
			});

			标签元素.classList.add("标签");
			标签元素.append(标签容器);
			qs("main > .左", true)?.append(标签元素);
			渲染图标();
			//#endregion

			//#region 收尾、滚动视图、高亮
			显示或隐藏进度条(false);
			// if (!location.hash && 已触发动态加载)
			// 	右.scrollIntoView({
			// 		behavior: "smooth",
			// 	});

			高亮代码(右);
			//#endregion
		})
		.catch(处理文章列表加载失败);
}
/** 渲染左栏搜索卡片，与「标签」同生命周期：换页或重新渲染列表时整体重建，避免重复堆叠 */
function 渲染搜索卡片() {
	[...(document.getElementsByClassName("搜索") || [])].forEach(元素 => {
		元素.remove();
	});
	const 搜索元素 = ce("section"),
		搜索表单 = ce("form"),
		搜索输入 = ce("input"),
		搜索按钮 = ce("button");
	搜索元素.className = "搜索";
	搜索元素.insertAdjacentHTML(
		"afterbegin",
		'<h2><svg class="小尺寸" data-icon="搜索"></svg><span>搜索</span></h2>'
	);
	搜索输入.type = "search";
	搜索输入.required = true;
	搜索输入.placeholder = "输入关键字，搜索本站";
	搜索输入.setAttribute("aria-label", "搜索关键字");
	搜索按钮.type = "submit";
	搜索按钮.className = "按钮";
	搜索按钮.textContent = "搜索";
	// 谷歌被墙时 HEAD 会失败或长时间挂起，3 秒内没响应就改用必应
	const 检测谷歌可用 = async () => {
		const 控制器 = new AbortController(),
			定时器 = setTimeout(() => 控制器.abort(), 3000);
		try {
			await fetch("https://www.google.com", {
				method: "HEAD",
				mode: "no-cors",
				cache: "no-store",
				signal: 控制器.signal,
			});
			return true;
		} catch {
			return false;
		} finally {
			clearTimeout(定时器);
		}
	};
	搜索表单.addEventListener("submit", async 事件 => {
		事件.preventDefault();
		const 关键字 = 搜索输入.value.trim();
		if (!关键字) return 提示("请输入搜索关键字");
		const 谷歌可用 = await 检测谷歌可用(),
			搜索地址 = new URL(
				谷歌可用 ? "https://www.google.com/search" : "https://www.bing.com/search"
			);
		// 谷歌需要 site: 限定站点，必应直接带域名即可
		搜索地址.searchParams.set(
			"q",
			谷歌可用 ? `site:${站点域名} ${关键字}` : `${站点域名} ${关键字}`
		);
		window.open(搜索地址.href, "_blank", "noopener");
	});
	搜索表单.append(搜索输入, 搜索按钮);
	搜索元素.append(搜索表单);
	qs("main > .左", true)?.append(搜索元素);
}
/**
 * 后台静默拉取最新文章列表：成功则更新内存缓存；若出现了缓存中没有的新文章，弹横幅提示刷新
 * @param {number} 动态加载自增计数器拷贝
 */
async function 静默更新文章列表(动态加载自增计数器拷贝) {
	try {
		const res = await fetch("/json/blog.json");
		if (!res.ok) throw new Error("状态码异常");
		const 最新文章列表 = /** @type {Array<文章信息>} */ (await res.json());
		// 拉取期间已切换页面，结果不再属于当前页面，直接丢弃
		if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
		// 先读后写，避免并发调用时误判出新文章
		const 缓存文章id = new Set((文章列表缓存 || []).map(文章 => 文章.id));
		文章列表缓存 = 最新文章列表;
		// hidden 文章不对外展示，不计入新博文
		if (最新文章列表.some(文章 => !文章.hidden && !缓存文章id.has(文章.id)))
			添加横幅('刚刚有新博文发布，<a href="/blog.html">点击这里</a>刷新');
	} catch (e) {
		console.error(e);
	}
}
/**
 * 请求文章列表数据：拉取 /json/blog.json，并把 json 解析推迟到 DOMContentLoaded 高优任务之后
 * @returns {Promise<Array<文章信息>>} 文章列表
 */
async function 请求文章列表() {
	const res = await fetch("/json/blog.json");
	if (!res.ok) throw new Error("状态码异常");
	return /** @type {Array<文章信息>} */ (
		await new Promise(resolve => {
			延迟执行("DOMContentLoaded", () => resolve(res.json()), 0);
		})
	);
}
/**
 * 文章列表加载或渲染失败时的兜底：阻止搜索引擎收录、隐藏进度条并提示重试
 * @param {unknown} e
 */
function 处理文章列表加载失败(e) {
	console.error(e);
	阻止搜索引擎收录();
	显示或隐藏进度条(false);
	gd("正在加载文章提示")?.remove();
	gd("列表加载失败")?.classList.add("显示");
}
/**
 * 生成博客列表某一页的地址：保留标签筛选，第 1 页省略 page 参数
 * @param {number} 页码
 * @param {string | null} 限定标签
 * @returns {string}
 */
function 生成分页地址(页码, 限定标签) {
	const 地址 = new URL("/blog.html", location.href);
	if (限定标签) 地址.searchParams.set("tag", 限定标签);
	if (页码 > 1) 地址.searchParams.set("page", String(页码));
	return 地址.href;
}
/**
 * 解析地址栏里的页码：非数字、小于 1 时按第 1 页处理，超出末页时收敛到末页
 * @param {string | null} 值 - ?page= 的原始值
 * @param {number} 总页数
 * @returns {number}
 */
function 解析页码(值, 总页数) {
	const 页码 = Number(值);
	if (!Number.isInteger(页码) || 页码 < 1) return 1;
	return Math.min(页码, 总页数);
}
/**
 * 跳到指定页：优先走动态加载，main.js 未注册时整页跳转
 * @param {number} 页码
 * @param {string | null} 限定标签
 */
function 跳转到分页(页码, 限定标签) {
	const 地址 = 生成分页地址(页码, 限定标签),
		动态加载 = _global["main.js"]?.()?.动态加载;
	if (动态加载) 动态加载({ href: 地址 });
	else location.href = 地址;
}
//#endregion

//#region 草稿预览
/**
 * 渲染私仓草稿预览：/blog.html?issue=n 时由 _main 调用，延迟加载预览模块
 * @param {string} 原始编号 - 地址栏 issue 参数原始值
 */
async function 渲染草稿预览(原始编号) {
	const 右 = qs("main > .右", true);
	if (!右) return;
	const 动态加载自增计数器拷贝 = 动态加载自增计数器;
	if (!正整数正则.test(原始编号) || !Number.isSafeInteger(Number(原始编号))) {
		const 错误区 = ce("section"),
			标题 = ce("h2"),
			说明 = ce("p"),
			返回链接 = ce("a");
		标题.textContent = "私仓草稿预览";
		说明.append(
			`issue 参数无效（${原始编号.slice(0, 50) || "空"}），应为正整数，例如 /blog.html?issue=1。`
		);
		返回链接.href = "/blog.html";
		返回链接.textContent = "返回博客列表";
		说明.append(" ", 返回链接);
		错误区.append(标题, 说明);
		右.replaceChildren(错误区);
		显示或隐藏进度条(false);
		return;
	}
	try {
		const 模块 = await import("./issue-preview.js");
		if (动态加载自增计数器拷贝 !== 动态加载自增计数器 || !右.isConnected) return;
		await 模块.预览草稿({
			编号: Number(原始编号),
			容器: 右,
			动态加载自增计数器拷贝,
			渲染正文: async (文章信息, 源文本, 拷贝, 选项) => {
				if (拷贝 !== 动态加载自增计数器) return false;
				const 代次 = 动态加载自增计数器,
					右元素 = qs("main > .右", true);
				if (!右元素) return false;
				const 正文元素 = 构建正文元素(源文本, 文章信息);
				await 选项.处理正文元素?.(正文元素);
				if (代次 !== 动态加载自增计数器) return false;
				if (!(await 挂载正文元素(正文元素, 代次, 选项.正文占位))) return false;
				return 渲染文章后处理(右元素, 正文元素, 文章信息, 代次, {
					编辑历史: 选项.编辑历史,
					更新页面标题: 选项.更新页面标题,
				});
			},
		});
	} catch (e) {
		if (动态加载自增计数器拷贝 !== 动态加载自增计数器 || !右.isConnected) return;
		console.error(e);
		显示或隐藏进度条(false);
		const 错误区 = ce("section"),
			标题 = ce("h2"),
			说明 = ce("p"),
			返回链接 = ce("a");
		标题.textContent = "草稿预览加载失败";
		说明.append(`预览模块加载或执行失败：${e instanceof Error ? e.message : String(e)}。`);
		返回链接.href = "/blog.html";
		返回链接.textContent = "返回博客列表";
		说明.append(" ", 返回链接);
		错误区.append(标题, 说明);
		右.replaceChildren(错误区);
	}
}
//#endregion

//#region 入口与事件
/**
 * @param {(value: void | PromiseLike<void>) => void} resolve
 */
function 重定向到博文(resolve) {
	//#region 旧版 ?id= 参数重定向到新路径
	const u = new URL(location.href),
		id = u.searchParams.get("id"),
		动态加载 = _global["main.js"]?.()?.动态加载;

	if (id) {
		const 需要重定向到 = `/blog/${id}/`;
		if (动态加载) {
			resolve();
			setTimeout(() => 动态加载({ href: 需要重定向到, replaceState: true }), 0);
		} else location.href = 需要重定向到;
		return true;
	}
	return false;
	//#endregion
}
/** @returns {Promise<void>} */
export async function main(/** @type {String} */ 路径) {
	return new Promise(async (resolve, reject) => {
		const 入口函数首次调用拷贝 = 入口函数首次调用;
		入口函数首次调用 = true;
		if (重定向到博文(resolve)) return resolve();
		if (!入口函数首次调用拷贝) return resolve();

		_main().finally(resolve);
	});
}
// 绕过 main.js，尽快渲染文章列表或文章页
async function _main() {
	确保公式样式();
	const U = new URL(location.href);
	// 旧版 ?id= 参数存在时不渲染列表，由 重定向到博文() 改为加载文章页；
	// 必须在首个 await 前同步读取，重定向的 replaceState 执行后该参数即被移除
	const 旧版id = U.searchParams.get("id");
	// 同样在首个 await 前读出文章信息并立即发起交互资源加载：
	// 脚本与样式不必等 marked 就位，越早开始下载越早可用
	const 当前文章信息script = qs("script#当前文章信息");
	let /** @type {文章信息 | null} */ 当前文章信息 = 当前文章信息script
			? // @ts-ignore
				JSON.parse(当前文章信息script?.text)
			: null;
	gd("当前文章信息")?.remove();
	// 私仓草稿预览：仅博客列表页（非文章页）且无旧版 ?id= 时生效，预览页禁止搜索引擎收录
	const 草稿预览参数 =
		!当前文章信息 && !旧版id && 获取清理后一级路径() === "/blog"
			? U.searchParams.get("issue")
			: null;
	if (草稿预览参数 !== null) 阻止搜索引擎收录();
	if (当前文章信息) 预加载交互资源(当前文章信息);

	await 添加脚本("/js/lib/marked.min.js");
	await 添加脚本("/js/lib/marked-math.js");
	// 浏览器端先产出待渲染节点：文章页在插入文档前用 KaTeX 填充，列表页则由
	// 数学扩展.填充占位公式 换成文案，两处共用同一份公式语法
	if (!数学扩展已注册) {
		数学扩展已注册 = true;
		数学扩展.注册数学扩展(marked, { 渲染公式: 数学扩展.创建待渲染公式 });
	}

	if (当前文章信息) 渲染当前文章页(当前文章信息);
	else if (获取清理后一级路径() === "/blog" && !旧版id)
		草稿预览参数 !== null ? 渲染草稿预览(草稿预览参数) : 渲染文章列表(U);

	// 重定向到博文 见 main()
}
_main();

// 判断是否仅hash变化，如果不是则移除目录和标签元素
addEventListener("URL发生变化", () => {
	if (路径 !== 获取清理后当前路径()) {
		路径 = 获取清理后当前路径();
		// 换页时先让上一篇文章的交互脚本自行收尾（main.js 在替换正文前派发此事件，旧 DOM 仍在）
		清理交互();
		// 离开当前文章：摘掉文章 id，文章级样式立即失效，不必等新内容写入
		delete document.documentElement.dataset.文章id;
		[
			...(document.getElementsByClassName("目录") || []),
			...(document.getElementsByClassName("标签") || []),
			...(document.getElementsByClassName("搜索") || []),
		]?.forEach(元素 => {
			元素.remove();
		});
	}
});
//#endregion

_global["blog.js"] = () => ({
	所有文章信息,
	文章列表缓存,
	路径,
	main,
	重定向到博文,
	渲染文章列表,
	渲染文章,
	高亮代码,
	执行交互脚本,
	清理交互,
});
