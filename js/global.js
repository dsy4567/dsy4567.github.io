/**
 * @fileoverview 适用于所有页面的全局脚本，提供 DOM 快捷方式、延迟执行、顶部大图、主题与图标渲染等通用能力
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

//#region 调试相关
console.time = () => {};
console.timeEnd = () => {};
//#endregion

//#region 通用全局变量
const 默认标题 = "dsy4567 的小站",
	github用户名 = "dsy4567";
/**
 * 站点信息常量：二次开发（拿本站改自己的站）时需要替换的站点身份信息集中于此，供各页面脚本引用。
 * 注意 HTML 静态内容、tools/build.js 与 api/ 无法读取本文件，修改站点域名、标题、仓库等信息时需同步修改那些位置
 */
const 站点域名 = "dsy4567.icu",
	/** 兜底域名：GitHub Pages 上的部署域名 */
	兜底域名 = "dsy4567.github.io",
	github仓库 = "dsy4567/dsy4567.github.io",
	默认博客描述 = "dsy4567 的博客 - 记录 dsy4567 的折腾经验、技术分享、编程笔记",
	一言接口地址 = `https://${站点域名}/api/hitokoto`,
	/**
	 * 最近在听接口：返回的 weekData 含 score 字段，作为排行依据。
	 * uid、type 与 CDN 缓存头都由 api/ncm-record.js 负责，地址不带任何查询参数，以免打散缓存键
	 */
	最近在听接口 = `https://${站点域名}/api/ncm-record`,
	人机验证接口地址 = "https://qwq.dsy4567.icu/api/getemail",
	/** 网易云接口基址：由 vercel.json 的 /ncm-api/* rewrite 反代到自建网易云 API，歌词与副歌也由它提供 */
	网易云接口基址 = `https://${站点域名}/ncm-api`,
	/** reCAPTCHA 站点 key */
	人机验证站点key = "6Ldo1dIkAAAAAM_2VtEneT3l7AE25HdWU45x03ng",
	/** 注意同步修改 [/tools/build.js](../tools/build.js) */
	博客默认封面 = [
		"https://qwq.dsy4567.icu/files-2/63936697_p0.webp",
		"/img/bg.webp",
		"https://qwq.dsy4567.icu/files-2/95681846.webp",
		"https://qwq.dsy4567.icu/files-2/90904448_p0.webp",
	];

/** 方便 modules 暴露到全局变量 */
let _global = {};
let 已触发动态加载 = false;
let URL发生变化事件 = new CustomEvent("URL发生变化");
/**
 * 动态加载自增计数器：每次 动态加载（main.js 中换页）时自增。
 * 仅用于异步任务判断自己所属的「代次」是否已过期——异步任务（如 fetch、图片 onload）
 * 开始时拷贝当前值，回调里与最新值比较，不等则说明期间已切换页面，应放弃执行以免污染新页面。
 * 注意它不是「是否会变化」的判据：同一次页面停留期间该值恒定不变。
 */
let 动态加载自增计数器 = 0;
let /** @type {number} */ 通用计数器 = 0;
const 网页访问者不为爬虫 =
	!navigator.userAgent.includes("bot") && !navigator.userAgent.includes("spider");
/**
 * 本地开发域名：严格全等匹配 hostname（不含端口）。
 * 用于本地/开发环境专属的行为，如埋点日志输出、文章免构建预览
 */
const 本地开发域名 = ["localhost", "127.0.0.1", "dev.dsy4567.icu"];
/** 当前浏览器是否支持 :has() 选择器（Chrome 105+ 才支持），供 JS 侧选择器降级用 */
const 支持has选择器 = CSS.supports("selector(:has(*))");
/* 该数值同时存在于 global-(n)fp.css 中 */
const 移动端界面最大宽度 = 840;
/** 移动端断点媒体查询：与 css 的 max-width 断点一致，实时读取 matches 以兼容旋转屏幕、改窗口宽度 */
const 移动端媒体查询 = matchMedia(`(max-width: ${移动端界面最大宽度}px)`);
//#endregion

//#region 简单工具函数
/** scheduler.yield 的 polyfill 实现 */
async function schedulerYield() {
	// @ts-ignore
	if (window.scheduler?.yield) return window.scheduler.yield();
	return new Promise(resolve => {
		setTimeout(resolve, 0);
	});
}
/**
 * 生成一个包含 0 的随机自然数，范围为 [0, 最大]
 * @param {number} 最大 - 上限（包含）
 * @returns {number} 随机整数
 * @throws {RangeError} 当最大为负数或非整数时抛出异常
 */
function 随机含零自然数(最大) {
	if (!Number.isInteger(最大) || 最大 < 0) throw new RangeError("最大必须是非负整数");
	return Math.floor(Math.random() * (最大 + 1));
}
/**
 * 使用 Fisher-Yates 算法原地洗牌
 * @template T
 * @param {T[]} 数组 - 待洗牌的数组（会被原地修改）
 * @returns {T[]} 洗牌后的数组（与传入数组为同一引用）
 */
function 洗牌(数组) {
	for (let i = 数组.length - 1; i > 0; i--) {
		let j = 随机含零自然数(i);
		[数组[i], 数组[j]] = [数组[j], 数组[i]];
	}
	return 数组;
}
//#endregion

//#region 缓存存储（Cache Storage）
/** 站点数据缓存名：仅供 读取缓存 / 写入缓存 使用，与 Service Worker 的离线缓存无关 */
const 站点数据缓存名 = "站点数据";
/** 缓存条目的 URL 前缀：Cache Storage 以 Request 为键，用同源伪路径承载任意业务键 */
const 缓存条目前缀 = "/__缓存__/";
let /** @type {Promise<Cache> | null} */ 站点数据缓存 = null;
/**
 * 打开站点数据缓存；失败时不缓存失败的 Promise，便于下次调用重试
 * @returns {Promise<Cache>}
 */
function _打开站点数据缓存() {
	if (!站点数据缓存) {
		const 打开 = caches.open(站点数据缓存名).catch(错误 => {
			if (站点数据缓存 === 打开) 站点数据缓存 = null;
			throw 错误;
		});
		站点数据缓存 = 打开;
	}
	return 站点数据缓存;
}
/**
 * 把业务键转换为缓存条目的 Request：键经编码后拼在同源伪路径下，避免键中的特殊字符影响匹配
 * @param {string} 键
 * @returns {Request}
 */
function _构造缓存条目的请求(键) {
	return new Request(new URL(缓存条目前缀 + encodeURIComponent(键), location.href).href);
}
/**
 * 从 Cache Storage 读取一个键对应的 JSON 值
 * 缓存未命中、内容损坏，或当前环境不支持 Cache Storage（非安全上下文）时返回 null
 * @param {string} 键 - 业务键，如 "最近在听"
 * @returns {Promise<any | null>} 读取到的值；不可用时为 null
 */
async function 读取缓存(键) {
	if (!("caches" in globalThis)) return null;
	try {
		const 响应 = await (await _打开站点数据缓存()).match(_构造缓存条目的请求(键));
		return 响应 ? await 响应.json() : null;
	} catch (错误) {
		console.warn(`读取缓存「${键}」失败`, 错误);
		return null;
	}
}
/**
 * 把一个 JSON 可序列化的值写入 Cache Storage，同键会覆盖旧值
 * 写入失败（如非安全上下文、存储配额不足）时只告警，不影响调用方继续执行
 * @param {string} 键 - 业务键
 * @param {any} 值 - 要存储的值，需可被 JSON.stringify 序列化
 * @returns {Promise<boolean>} 是否写入成功
 */
async function 写入缓存(键, 值) {
	if (!("caches" in globalThis)) return false;
	try {
		const 响应 = new Response(JSON.stringify(值), {
			headers: { "Content-Type": "application/json" },
		});
		await (await _打开站点数据缓存()).put(_构造缓存条目的请求(键), 响应);
		return true;
	} catch (错误) {
		console.warn(`写入缓存「${键}」失败`, 错误);
		return false;
	}
}
//#endregion

//#region 路径工具函数
let /** @type {Record<string, string>} */ 清理后的路径缓存 = {},
	/** "/index.html" -> "/" */ re1 = /\/index(\.html)?$/,
	/** "/blog.html" -> "/blog" */ re2 = /\.html$/,
	/** "//" -> "/" */ re3 = /\/{2,}/g;
/**
 * 清理路径：去除结尾的 "index" / "index.html" / ".html"，并将连续斜杠压缩为单个
 * 只匹配结尾，避免误伤路径正文中含 "index" 或 ".html" 的部分
 * @param {string} 路径 - 待清理的路径（如 URL 的 pathname）
 * @returns {string} 清理后的路径
 */
function 清理路径(路径) {
	return 路径.replace(re1, "/").replace(re2, "").replace(re3, "/");
}
/**
 * 获取清理后的一级路径：基于 location.pathname 的清理结果取第一级（如 "/blog/xxx/" → "/blog"），用于匹配加载清单
 * @returns {string} 一级路径，如 "/blog"
 */
function 获取清理后一级路径() {
	const pn = location.pathname;
	return "/" + (清理后的路径缓存[pn] ??= 清理路径(pn)).split("/")[1];
}
/**
 * 获取清理后的当前路径：基于 location.pathname 的清理结果，末尾附加 location.search
 * @returns {string} 清理后的完整路径加查询字符串
 */
function 获取清理后当前路径() {
	// 缓存只存依赖 pathname 的清理结果；search 每次现读，避免同路径不同查询参数时读到过期缓存
	const pn = location.pathname;
	return (清理后的路径缓存[pn] ??= 清理路径(pn)) + location.search;
}
//#endregion

//#region document 快捷方式
let /** @type {Record<string, HTMLElement | null>} */ gd缓存 = {},
	/** @type {Record<string, HTMLElement | null>} */ qs缓存 = {};
/**
 * document.getElementById 的快捷方式，支持缓存
 * @param {string} s
 * @param {boolean} 缓存
 * @returns {HTMLElement | null}
 */
function gd(s, 缓存 = false) {
	if (缓存) {
		let r = gd缓存[s];
		return r || (gd缓存[s] = document.getElementById(s));
	}
	return document.getElementById(s);
}
/**
 * document.querySelector 的快捷方式，支持缓存
 * @param {string} s - CSS 选择器
 * @param {boolean} [缓存=false] - 是否启用缓存，仅当 目标 为 document 时生效；缓存以选择器为键，命中后不会失效，查询不到结果时不会写入缓存
 * @param {ParentNode} [目标=document] - 搜索范围，默认 document，可传 Document / Element / DocumentFragment
 * @returns {HTMLElement | null} 匹配到的第一个元素，未匹配到时为 null；querySelector 语义上可能返回 SVGElement 等其他 Element，此处按 HTMLElement 收窄，必要时在调用处断言
 */
function qs(s, 缓存 = false, 目标 = document) {
	if (缓存 && 目标 === document) {
		let r = qs缓存[s];
		return r || (qs缓存[s] = 目标.querySelector(s));
	}
	return 目标.querySelector(s);
}
/**
 * document.querySelectorAll 的快捷方式，可在 目标 内查询
 * 传标签名时按标签推导元素类型，传其他选择器时返回 NodeListOf<Element>；返回的是静态快照，不随 DOM 变化更新
 * @type {{
 *   <K extends keyof HTMLElementTagNameMap>(s: K, 目标?: ParentNode): NodeListOf<HTMLElementTagNameMap[K]>;
 *   <E extends Element = Element>(s: string, 目标?: ParentNode): NodeListOf<E>;
 * }}
 */
const qsa = (/** @type {string} */ s, /** @type {ParentNode} */ 目标 = document) => {
	return 目标.querySelectorAll(s);
};
/**
 * document.getElementsByTagName 的快捷方式，可在 目标 内查询
 * 传标签名时按标签推导元素类型；返回的是随 DOM 变化自动更新的实时集合
 * @type {{
 *   <K extends keyof HTMLElementTagNameMap>(s: K, 目标?: Document | Element): HTMLCollectionOf<HTMLElementTagNameMap[K]>;
 *   <E extends Element = Element>(s: string, 目标?: Document | Element): HTMLCollectionOf<E>;
 * }}
 */
const ge = (/** @type {string} */ s, /** @type {Document | Element} */ 目标 = document) => {
	// 元素类型交由上面的重载签名决定，此处断言 any 以避免实现签名与重载签名冲突
	return /** @type {any} */ (目标.getElementsByTagName(s));
};
/**
 * document.createElement 的快捷方式
 * @type {typeof document.createElement}
 */
const ce = (/** @type {keyof HTMLElementTagNameMap} */ s) => {
	return document.createElement(s);
};
//#endregion

//#region 常用工具类 DOM 操作
// chrome 150+ 返回 Promise
async function 回到顶部() {
	try {
		await document.documentElement.scrollTo({
			top: 0,
			behavior: 用户已禁用动画特效 ? "auto" : "smooth",
		});
	} catch (错误) {
		// 旧浏览器不支持 behavior 的取值（如 "smooth"）时 scrollTo 会抛 TypeError，降级为直接赋值
		console.warn("回到顶部：平滑滚动不可用，已降级为瞬时滚动", 错误);
		document.documentElement.scrollTop = 0;
	}
}
/**
 * 让左栏滚动到指定位置，旧浏览器不支持 behavior 时降级为瞬时滚动
 * @param {number} 顶部 - 目标滚动位置
 */
function 左栏滚动到(顶部) {
	const 左栏 = qs("main > .左", true);
	if (!左栏) return;
	try {
		左栏.scrollTo({ top: 顶部, behavior: 用户已禁用动画特效 ? "auto" : "smooth" });
	} catch (错误) {
		console.warn("滚动左栏：平滑滚动不可用，已降级为瞬时滚动", 错误);
		左栏.scrollTop = 顶部;
	}
}
/** 让左栏回到顶部 */
function 左栏回顶() {
	左栏滚动到(0);
}
/**
 * 移除加载遮罩后重置左栏滚动位置：移动端有第三个元素（博客列表的标签、文章页的目录）时滚到它，否则回顶。
 * 第三个元素要么在遮罩移除前已由子模块追加，要么直到下次换页都不会出现，故不做等待。
 */
function 滚动左栏到第三项或顶部() {
	const 左栏 = qs("main > .左", true);
	if (!左栏) return;
	// 卡片 = 左栏的直接子元素中的 section/article：左栏首位可能插有胶囊按钮等非卡片元素，
	// 按 children 下标会数错，故按卡片语义取第 3 张（与 main.js 的胶囊共用同一取法）
	const 卡片列表 = 左栏.querySelectorAll(":scope > section, :scope > article");
	const 第三个元素 = 移动端媒体查询.matches ? 卡片列表[2] : null;
	// 用两个矩形的差值求元素相对滚动容器的位置，不依赖 offsetParent 的判定
	左栏滚动到(
		第三个元素
			? 左栏.scrollTop +
					第三个元素.getBoundingClientRect().top -
					左栏.getBoundingClientRect().top +
					2
			: 0
	);
}
/**
 * 传入 selector，使元素滚动到可见区域
 * @param {string} s - 选择器
 * @param {boolean} 缓存 - 是否使用缓存，默认 false
 * @param {ScrollIntoViewOptions} 选项 - 其他滚动到可见区域的选项，参考 ScrollIntoViewOptions 选项
 * @returns {Promise<void>}
 */
async function 滚动到可见区域(s, 缓存 = false, 选项 = { inline: "start", block: "start" }) {
	const 目标元素 = qs(s, 缓存);
	if (!目标元素) return;
	try {
		await 目标元素.scrollIntoView({
			behavior: 用户已禁用动画特效 ? "auto" : "smooth",
			...选项,
		});
	} catch (错误) {
		// 旧浏览器不支持 behavior 的取值（如 "smooth"）时 scrollIntoView 会抛 TypeError，降级为布尔形式的默认对齐
		console.warn("滚动到可见区域：平滑滚动不可用，已降级为瞬时滚动", 错误);
		目标元素.scrollIntoView();
	}
}
/**
 * 传入 selector，使父容器垂直滚动到指定元素所在位置
 * @param {string} s - 选择器
 * @param {boolean} 缓存 - 是否使用缓存，默认 false
 * @returns {Promise<void>}
 */
async function 垂直滚动到容器内可见区域(s, 缓存 = false) {
	const 目标元素 = qs(s, 缓存);
	const 父容器 = 目标元素?.parentElement;
	if (!父容器 || !目标元素) return;
	const 顶部 = 目标元素.offsetTop || 0;
	try {
		await 父容器.scrollTo({
			behavior: 用户已禁用动画特效 ? "auto" : "smooth",
			top: 顶部,
		});
	} catch (错误) {
		// 旧浏览器不支持 behavior 的取值（如 "smooth"）时 scrollTo 会抛 TypeError，降级为直接赋值
		console.warn("垂直滚动到容器内可见区域：平滑滚动不可用，已降级为瞬时滚动", 错误);
		父容器.scrollTop = 顶部;
	}
}
let 显示或隐藏进度条_已执行至少一次 = false;
/** 遮罩是否曾由 显示或隐藏进度条(true) 显示过：区分「移除遮罩」与初次打开时的例行隐藏 */
let 遮罩曾被显示 = false;
/** 本次动态加载是否来自前进/后退：是则移除遮罩后不重置左栏，文档滚动位置由浏览器恢复 */
let 本次导航来自历史 = false;
/**
 * 显示或隐藏页面顶部的进度条（及其背后的全屏遮罩）
 * @param {boolean} 状态 - true 显示，false 隐藏
 */
function 显示或隐藏进度条(状态) {
	if (状态) 遮罩曾被显示 = true;
	qs(".进度条外面", true)?.classList.toggle("显示", 状态);
	document.body.classList.toggle("正在加载", 状态);
	// 视觉上进度条不播报加载状态，靠读屏可读的隐藏提示让无障碍用户感知
	if (显示或隐藏进度条_已执行至少一次) 提示(状态 ? "正在加载" : "加载完成", true);
	显示或隐藏进度条_已执行至少一次 = true;
	// 移除遮罩后按断点重置左栏滚动位置；初次打开（未显示过遮罩）不处理
	if (!状态 && 遮罩曾被显示) {
		遮罩曾被显示 = false;
		if (!本次导航来自历史) 滚动左栏到第三项或顶部();
		本次导航来自历史 = false;
	}
}
/**
 * 设置 meta robots 为 noindex，阻止搜索引擎收录当前页面
 */
function 阻止搜索引擎收录() {
	gd("robots", true)?.setAttribute("content", "noindex");
}
/**
 * 把容器内的表格包进 .表格滚动 容器（幂等）：宽表只在容器内横向滚动，长表在容器内纵向滚动并吸附表头
 * @param {ParentNode} 容器 - 搜索范围，如正文元素、评论正文
 * @returns {void}
 */
function 包裹表格(容器) {
	for (const 表格 of qsa("table", 容器)) {
		if (表格.parentElement?.classList.contains("表格滚动")) continue;
		const 滚动容器 = ce("div");
		滚动容器.className = "表格滚动";
		表格.replaceWith(滚动容器);
		滚动容器.append(表格);
	}
}
//#endregion

//#region 主题相关
/**
 * 切换背景模式并持久化
 * @param {"自动" | "浅色" | "深色"} 模式
 */
function 应用背景模式(模式) {
	localStorage.setItem("主题背景", 模式);
	// 同步缓存，避免 刷新主题 回读刚写入的值
	更新主题设置缓存("主题背景", 模式);
	刷新主题();
}
/**
 * 设置强调色并持久化
 * @param {string} hex - 强调色，如 "#66ccff"
 */
function 应用强调色(hex) {
	localStorage.setItem("强调色", hex);
	更新主题设置缓存("强调色", hex);
	写入强调色变量(hex);
}
/**
 * 切换设计风格并持久化
 * @param {"新" | "旧"} 设计
 */
function 应用设计(设计) {
	localStorage.setItem("设计", 设计);
	更新主题设置缓存("设计", 设计);
	应用设计类(设计);
	// 切换设计会改变根元素行内主题变量的去留，需立即刷新
	刷新主题();
}
// 自动模式下跟随系统深浅色变化
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", 刷新主题);
// 跨标签页同步主题设置：事件已携带新值，直接同步缓存，无需回读 localStorage
addEventListener("storage", 事件 => {
	if (事件.key === "主题背景" || 事件.key === "强调色" || 事件.key === "设计")
		更新主题设置缓存(事件.key, 事件.newValue);
	刷新主题();
	应用设计类();
});
//#endregion

//#region 动态添加脚本、样式
let /** @type {Map<string, Promise<Event>>} */ 已添加的脚本 = new Map(),
	/** @type {Map<string, Promise<Event | {}>>} */ 已添加的样式 = new Map();
/**
 * 动态添加一个外部样式表，若样式表已添加或正在加载则不会重复添加，而是等待其完成或失败
 * 加载失败的 Promise 同样会被缓存，之后对同一 url 的调用会得到同一个失败的 Promise 而不会重新加载，由调用方自行处理失败
 * @param {string} url - 样式表 URL
 * @param {"anonymous" | "use-credentials" | null} [crossOrigin="use-credentials"] - 跨域属性
 * @returns {Promise<Event | {}>} 在样式表加载完成时 resolve，失败时 reject
 */
function 添加样式(url, crossOrigin = "use-credentials", 使用缓存 = true) {
	console.time("添加样式 " + url);
	let 已缓存 = 已添加的样式.get(url);
	if (使用缓存 && 已缓存) return 已缓存;
	/** @type {Promise<Event | {}>} */
	let 加载 = new Promise((resolve, reject) => {
		// 用 href*= 子串匹配判断样式表是否已在文档中，调用方需自行保证按一定规范传入 url
		// （如传入完整路径），使其能唯一匹配目标样式表而不误伤其他链接
		if (qs("link[href*='" + url + "'][rel='stylesheet']")) return resolve({});
		let l = ce("link");
		l.onload = 事件 => resolve(事件);
		l.onerror = 事件 => {
			l.remove();
			reject(事件);
		};
		l.href = url;
		l.rel = "stylesheet";
		l.crossOrigin = crossOrigin;
		document.head.append(l);
	});
	已添加的样式.set(url, 加载);
	console.timeEnd("添加样式 " + url);
	return 加载;
}
/**
 * 动态添加一个外部脚本，若脚本已加载或正在加载则不会重复添加，而是等待其完成或失败
 * 加载失败的 Promise 不会被缓存（失败时清除缓存条目），调用方可在稍后重试，
 * 避免一次网络抖动导致整个会话内对同一 url 永久失败，重复失败由调用方自行处理
 * @param {string} url - 脚本 URL
 * @param {"anonymous" | "use-credentials" | null} [crossOrigin="use-credentials"] - 跨域属性
 * @returns {Promise<Event>} 在脚本加载完成时 resolve，失败时 reject
 */
function 添加脚本(url, crossOrigin = "use-credentials", 使用缓存 = true) {
	console.time("添加脚本 " + url);
	let 已缓存 = 已添加的脚本.get(url);
	if (使用缓存 && 已缓存) return 已缓存;
	/** @type {Promise<Event>} */
	let 加载 = new Promise((resolve, reject) => {
		let s = ce("script");
		s.onload = 事件 => resolve(事件);
		s.onerror = 事件 => {
			s.remove();
			reject(事件);
		};
		s.src = url;
		s.crossOrigin = crossOrigin;
		document.head.append(s);
	});
	已添加的脚本.set(url, 加载);
	// 失败时清除缓存，允许调用方重试；仅当缓存仍指向本次加载时才删除，避免误删并发发起的新加载
	加载.catch(() => {
		if (已添加的脚本.get(url) === 加载) 已添加的脚本.delete(url);
	});
	console.timeEnd("添加脚本 " + url);
	return 加载;
}
//#endregion

//#region 动态添加小组件
/**
 * 添加一个悬浮卡片到页面
 * @param {string} html - 要显示的 HTML 内容
 * @param {number} [x=0] - 水平位置（像素）
 * @param {number} [y=0] - 垂直位置（像素），超过视口高度的 67% 时会被限制到 67% 处
 * @param {boolean} [失去焦点时隐藏=true] - 是否失去焦点时隐藏卡片
 * @returns {{ 卡片: HTMLDivElement, 关闭: () => void }} 卡片元素与关闭卡片的函数
 */
function 添加悬浮卡片(/** @type {string} */ html, x = 0, y = 0, 失去焦点时隐藏 = true) {
	let div = ce("div");
	div.className = "悬浮卡片";
	div.innerHTML = html;
	div.style.left = x + "px";
	// 卡片最大高度为 33vh，顶部最靠下只能到视口 64px - 67% 处，否则底部会超出视口/被导航栏遮挡
	div.style.top = Math.min(Math.max(64, y), window.innerHeight * 0.67) + "px";
	div.tabIndex = 0;
	div.role = "dialog";
	// 记录打开前的焦点，关闭后归还，避免焦点掉到 body
	const 打开前的焦点 = document.activeElement;
	document.body.append(div);
	div.focus();
	/** 关闭卡片（移除元素），并把焦点归还给打开前的焦点 */
	function 关闭() {
		div.remove();
		if (打开前的焦点 instanceof HTMLElement && document.contains(打开前的焦点))
			打开前的焦点.focus();
	}
	// Esc 关闭：监听挂在卡片上，焦点位于卡片内任意子元素时事件都会冒泡到这里
	div.addEventListener("keydown", 事件 => {
		if (事件.key !== "Escape") return;
		关闭();
	});
	// 失焦关闭只移除元素，不归还焦点——此时焦点已经落在用户新点击/切换到的元素上，抢回来反而会打断操作
	失去焦点时隐藏 && div.addEventListener("focusout", () => div.remove());
	return { 卡片: div, 关闭 };
}
/**
 * 在页面底部添加一个横幅通知，10 秒后自动隐藏
 * @param {string} html - 横幅内容的 HTML
 * @returns {HTMLDivElement} 创建的横幅元素
 */
function 添加横幅(/** @type {string} */ html) {
	let div = ce("div");
	div.className = "横幅";
	div.innerHTML = `<span>${html}</span>`;
	div.role = "alert";
	document.body.append(div);
	/** 播放隐藏动画后移除横幅 */
	function 隐藏() {
		div.style.animationName = "隐藏";
		setTimeout(() => {
			div.remove();
		}, 500);
	}
	div.addEventListener("click", 隐藏);
	setTimeout(隐藏, 10000);
	return div;
}
/**
 * 显示一个临时的通知消息，3 秒后自动隐藏
 * @param {string} m - 要显示的 HTML 内容
 * @param {boolean} [不可见=false] - true 时元素保持透明，仅供读屏用户播报（视觉上的状态变化由页面自身呈现）
 */
function 提示(m, 不可见 = false) {
	let 元素 = ce("div");
	元素.innerHTML = m;
	元素.classList.add("通知");
	元素.ariaLive = "assertive";
	元素.role = "alert";
	if (不可见) 元素.classList.add("不可见");
	document.body.append(元素);
	setTimeout(function () {
		元素.style.animationName = "隐藏";
		setTimeout(function () {
			元素.remove();
		}, 500);
	}, 3000);
}
/**
 * 创建一段视觉隐藏的文字（读屏可读、不影响布局），用于给元素补充可访问名
 * @param {string} 文本 - 隐藏文字的内容
 * @returns {HTMLSpanElement}
 */
function 创建隐藏文字(文本) {
	const span = ce("span");
	span.className = "隐藏文字";
	span.textContent = 文本;
	return span;
}
//#endregion

//#region 统计埋点
/**
 * 埋点队列：统计脚本（umami）就绪前产生的事件暂存于此，就绪后按顺序补发。
 * 脚本被拦截或当前域名不在统计范围内时队列不会补发，因此限制长度，满后丢弃最旧的事件
 */
const /** @type {{ 事件名: string, 数据?: Record<string, string | number | boolean> }[]} */ 埋点队列 =
		[];
const 埋点队列上限 = 50;
/** 按去抖键挂起的事件：键 → 定时器与待上报内容 */
const /** @type {Map<string, { 定时器: ReturnType<typeof setTimeout>, 事件名: string, 数据?: Record<string, string | number | boolean> }>} */ 挂起埋点 =
		new Map();

/**
 * 打印埋点日志：仅在本地开发域名下输出，便于开发调试，也不给线上控制台制造噪音
 * @param {string} 事件名 - 英文事件名
 * @param {Record<string, string | number | boolean>} [数据] - 英文键值对
 */
function 打印埋点日志(事件名, 数据) {
	if (!本地开发域名.includes(location.hostname)) return;
	if (数据) console.log(`埋点: ${事件名}`, 数据);
	else console.log(`埋点: ${事件名}`);
}

/**
 * 真正把事件交给统计脚本上报；统计脚本不存在（未启用、被拦截、尚未就绪）时什么都不做
 * @param {string} 事件名 - 英文事件名
 * @param {Record<string, string | number | boolean>} [数据] - 英文键值对
 */
function _上报埋点(事件名, 数据) {
	const 统计 = window.umami;
	if (!统计) return;
	if (数据) 统计.track(事件名, 数据);
	else 统计.track(事件名);
}

/**
 * 上报一个自定义统计事件；统计脚本未就绪时先入队，就绪后由 刷新埋点队列 补发。
 * 本地开发域名下无论统计脚本是否可用都会打印日志，便于开发调试
 * 事件名与数据键一律使用英文，避免 Umami 后台筛选、导出时出现兼容性问题
 * @param {string} 事件名 - 英文事件名，不超过 50 字符
 * @param {Record<string, string | number | boolean>} [数据] - 英文键值对，字符串值不超过 500 字符
 */
function 埋点(事件名, 数据) {
	if (!网页访问者不为爬虫) return;
	打印埋点日志(事件名, 数据);
	if (!window.umami) {
		if (埋点队列.length >= 埋点队列上限) 埋点队列.shift();
		// 快照数据：调用方复用同一对象时，补发内容不会随之后的修改而漂移
		埋点队列.push({ 事件名, 数据: 数据 ? { ...数据 } : undefined });
		return;
	}
	_上报埋点(事件名, 数据);
}

/**
 * 延迟上报：同一键在延迟时间内多次调用只报最后一次，用于主题切换这类连续点击
 * @param {string} 键 - 去抖键，同一键共享计时
 * @param {string} 事件名 - 英文事件名
 * @param {Record<string, string | number | boolean>} [数据]
 * @param {number} [延迟=7000] - 静默多久后上报（毫秒）
 */
function 延迟埋点(键, 事件名, 数据, 延迟 = 7000) {
	if (!网页访问者不为爬虫) return;
	const 旧 = 挂起埋点.get(键);
	if (旧) clearTimeout(旧.定时器);
	const 快照 = 数据 ? { ...数据 } : undefined;
	const 定时器 = setTimeout(() => {
		挂起埋点.delete(键);
		埋点(事件名, 快照);
	}, 延迟);
	挂起埋点.set(键, { 定时器, 事件名, 数据: 快照 });
}

/** 立即上报所有挂起的延迟事件；在换页、页面隐藏前调用，避免事件被归到换页后的 URL 上 */
function 结算挂起埋点() {
	// 先快照并清空：单条上报抛错也不会把已结算的事件留在 Map 中，避免下次重复上报
	const 快照 = [...挂起埋点.values()];
	挂起埋点.clear();
	for (const 挂起 of 快照) {
		clearTimeout(挂起.定时器);
		try {
			埋点(挂起.事件名, 挂起.数据);
		} catch {}
	}
}

/** 统计脚本加载成功后补发队列中的事件 */
function 刷新埋点队列() {
	if (!window.umami) return;
	// 先出队并快照：单条上报抛错、或 umami 中途消失导致重新入队时，不会重复补发
	const 快照 = 埋点队列.splice(0);
	// 入队时已打印过日志，补发直接上报以免重复打印
	for (const 事件 of 快照)
		try {
			_上报埋点(事件.事件名, 事件.数据);
		} catch {}
}

/** 统计脚本加载失败时清空队列并取消挂起的定时器，避免事件堆积或 7s 后重新入队 */
function 清空埋点队列() {
	埋点队列.length = 0;
	for (const 挂起 of 挂起埋点.values()) clearTimeout(挂起.定时器);
	挂起埋点.clear();
}
//#endregion

//#region 调度类
let /** @type {延迟执行状态类型} */ 延迟执行状态 = {
		DOMContentLoaded: {
			回调: new Map(),
			已触发: false,
			低优池: new Map(),
			池定时器: null,
			池执行中: false,
			上次高优时间: Number.NEGATIVE_INFINITY,
		},
		关键任务完成: {
			回调: new Map(),
			已触发: false,
			低优池: new Map(),
			池定时器: null,
			池执行中: false,
			上次高优时间: Number.NEGATIVE_INFINITY,
		},
	};
/** 安静窗口时长（毫秒）：低优任务需在距离上次高优任务超过该时长后才执行 */
const 安静窗口 = 16;
/**
 * 启动低优池检查定时器（幂等：已有定时器或无任务时不重复启动）
 * @param {"DOMContentLoaded" | "关键任务完成"} 事件名
 */
function _启动低优池定时器(事件名) {
	const 状态 = 延迟执行状态[事件名];
	if (状态.池定时器 === null && 状态.低优池.size > 0)
		状态.池定时器 = setTimeout(() => _检查低优池(事件名), 安静窗口);
}
/**
 * 触发一个事件：高优（优先级 <= 0）回调按优先级升序尽快执行（同优先级并行），
 * 低优（优先级 > 0）回调统一转入低优池等待安静窗口。
 * @param {"DOMContentLoaded" | "关键任务完成"} 事件名
 */
async function _触发事件(事件名) {
	console.log(`触发事件: ${事件名}`);
	const 状态 = 延迟执行状态[事件名];
	if (!状态 || 状态.已触发) return;
	状态.已触发 = true;

	// 分离高低优：高优进入本次执行批次，低优转入低优池等待安静窗口
	const /** @type {Map<number, (() => void)[]>} */ 高优快照 = new Map();
	for (const [优先级, 回调列表] of 状态.回调)
		if (优先级 <= 0) 高优快照.set(优先级, 回调列表);
		else {
			if (!状态.低优池.has(优先级)) 状态.低优池.set(优先级, []);
			状态.低优池.get(优先级)?.push(...回调列表);
		}

	状态.回调.clear();

	// 高优批次：按优先级数值升序处理，同优先级并行
	const 优先级列表 = [...高优快照.keys()].sort((a, b) => a - b);
	if (优先级列表.length > 0)
		await 批量低阻塞操作(优先级列表, async 优先级 => {
			const 回调列表 = 高优快照.get(优先级) || [];
			await Promise.all(
				回调列表.map(async 回调 => {
					try {
						const _通用计数器 = ++通用计数器;
						console.time(`高优回调 id:${_通用计数器}`);
						await Promise.resolve().then(() => 回调());
						// console.log(_通用计数器, 回调, 优先级);
						console.timeEnd(`高优回调 id:${_通用计数器}`);
					} catch (e) {
						console.error(`[${事件名}] 优先级 ${优先级} 回调执行失败:`, e);
					}
				})
			);
		});

	// 触发前积压的低优任务（以及执行期间新注册的低优任务）统一等待安静窗口
	if (状态.低优池.size > 0) _启动低优池定时器(事件名);

	// 事件链：DOMContentLoaded 的高优任务全部完成后，触发下一阶段
	if (事件名 === "DOMContentLoaded") await _触发事件("关键任务完成");
}
/**
 * 检查低优池：若距离上次高优任务注册已超过安静窗口，则按优先级升序执行池中所有回调
 * （同优先级并行）；否则再等一个窗口。执行完毕后若池中有新任务，自动开启下一轮。
 * @param {"DOMContentLoaded" | "关键任务完成"} 事件名
 */
async function _检查低优池(事件名) {
	const 状态 = 延迟执行状态[事件名];
	状态.池定时器 = null;

	if (performance.now() - 状态.上次高优时间 < 安静窗口 || 状态.池执行中) {
		// 尚未安静满一个窗口，或上一批低优任务仍在执行，再等一个窗口
		状态.池定时器 = setTimeout(() => _检查低优池(事件名), 安静窗口);
		return;
	}

	// 快照当前池并清空，防止执行期间新增回调干扰（新增回调会重新入池并启动新定时器）
	const 队列快照 = new Map(状态.低优池);
	状态.低优池.clear();
	if (队列快照.size === 0) return;

	状态.池执行中 = true;
	try {
		const 优先级列表 = [...队列快照.keys()].sort((a, b) => a - b);
		await 批量低阻塞操作(优先级列表, async 优先级 => {
			const 回调列表 = 队列快照.get(优先级) || [];
			await Promise.all(
				回调列表.map(async 回调 => {
					try {
						const _通用计数器 = ++通用计数器;
						console.time(`低优池回调 id:${_通用计数器}`);
						await 回调();
						// console.log(_通用计数器, 回调, 优先级);
						console.timeEnd(`低优池回调 id:${_通用计数器}`);
					} catch (e) {
						console.error(`[${事件名}] 低优池优先级 ${优先级} 回调执行失败:`, e);
					}
				})
			);
		});
	} finally {
		状态.池执行中 = false;
		// 执行期间有新任务入池则开启下一轮（此刻定时器必为 null，不会重复启动）
		if (状态.低优池.size > 0) _启动低优池定时器(事件名);
	}
}
/**
 * 批量处理元素，避免长时间阻塞主线程。
 * @template T
 * @param {ArrayLike<T>} 待处理元素 - 需要被处理的元素数组或类数组对象
 * @param {(元素: T, 索引: number) => any} 回调 - 对每个元素执行的操作
 * @param {Object} [选项] - 可选配置
 * @param {number} [选项.时间片=8] - 每次让出主线程前允许占用的最大毫秒数
 * @returns {Promise<void>}
 */
async function 批量低阻塞操作(待处理元素, 回调, { 时间片 = 8 } = {}) {
	const 总数 = 待处理元素.length;
	let 索引 = 0;

	while (索引 < 总数) {
		const 截止时间 = performance.now() + 时间片;
		// 至少处理一个元素，避免时间片为 0 时死循环
		do {
			await 回调(待处理元素[索引], 索引);
			索引++;
		} while (索引 < 总数 && performance.now() < 截止时间);
		// 时间片耗尽且仍有剩余，让出主线程后继续
		if (索引 < 总数) await schedulerYield();
	}
}
/**
 * 延迟执行一个函数，优先级语义统一：
 * - 优先级 <= 0（高优）：尽快执行——事件未触发则排队等触发，已触发则立即执行并刷新安静窗口
 * - 优先级 > 0（低优）：进入低优池等待安静窗口（入池即返回，不等待执行完成）
 * @param {"DOMContentLoaded" | "关键任务完成"} 事件名
 * @param {() => any} 回调
 * @param {number} [优先级=0] - 数值越小越先执行；<= 0 视为高优
 */
async function 延迟执行(事件名, 回调, 优先级 = 0) {
	const 状态 = 延迟执行状态[事件名];
	if (!状态) throw new Error(`未知事件: ${事件名}`);

	if (优先级 <= 0) {
		if (!状态.已触发) {
			// 高优排队：事件触发时按优先级升序执行
			if (!状态.回调.has(优先级)) 状态.回调.set(优先级, []);
			状态.回调.get(优先级)?.push(回调);
			return;
		}
		// 高优立即执行，并刷新安静窗口计时起点
		状态.上次高优时间 = performance.now();
		try {
			await 回调();
			await schedulerYield();
		} catch (e) {
			console.error(`[${事件名}] 高优回调执行失败:`, e);
		}
	} else {
		// 低优入池等待安静窗口（触发前后语义一致）
		if (!状态.低优池.has(优先级)) 状态.低优池.set(优先级, []);
		状态.低优池.get(优先级)?.push(回调);
		_启动低优池定时器(事件名);
	}
}
DOMContentLoaded
	? _触发事件("DOMContentLoaded")
	: addEventListener("DOMContentLoaded", () => _触发事件("DOMContentLoaded"));
//#endregion

//#region 图标相关
/** 图标数据：图标名 → SVG 字符串，另有 "_别名" 元数据键（别名 → 本体图标名），由 main.js 拉取 /json/icon.json 后赋值 @type {Record<string, string | Record<string, string> | undefined>} */
let 图标 = {};
/**
 * 图标字符串的解析结果：symbol 侧只留 viewBox 与内部结构，占位元素侧留类、根属性和无障碍信息。
 * 同一图标的字符串只解析一次，各根（文档 / 各个 ShadowRoot）共用这份内容并各自克隆。
 * @typedef {{ 视图框: string | null, 附加属性: Record<string, string>, 类: string[], 尺寸类: string[], 隐藏: boolean, 内容: DocumentFragment }} 图标定义项
 */
const /** @type {Record<string, 图标定义项 | undefined>} */ 图标定义 = {};
/**
 * 图标根（Document 或 ShadowRoot）→ 该根内的隐藏 sprite 与其已建符号。
 * use 的片段标识符按 tree scope 解析，shadow 内看不到文档级符号，故每个根各建一份。
 * @type {WeakMap<Document | ShadowRoot, { 精灵: SVGSVGElement, 符号: Map<string, SVGSymbolElement> }>}
 */
const 图标精灵 = new WeakMap();
/** SVG 命名空间，创建 symbol / use 时使用 */
const SVG命名空间 = "http://www.w3.org/2000/svg";
/** 匹配图标定义中的完整尺寸类 token（特小尺寸 / 小尺寸 / 中尺寸 / 大尺寸），构建符号时与其余类分开处理 */
const 尺寸类正则 = /^(?:特?小|中|大)尺寸$/;
/** 匹配标题标签（h1~h6），用于判断图标是否直接位于标题内 */
const 标题标签正则 = /^H[1-6]$/;
/**
 * 把图标名解析为本体图标名
 * 别名表来自 icon.json 的 "_别名" 键（别名 → 本体），只做一次跳转，别名不得指向别名
 * @param {string} 名
 * @returns {string} 本体图标名；不是别名时原样返回
 */
function _解析图标别名(名) {
	const 别名表 = 图标["_别名"];
	if (typeof 别名表 !== "object" || !别名表) return 名;
	const 本体名 = 别名表[名];
	return typeof 本体名 === "string" ? 本体名 : 名;
}
/**
 * 解析图标定义（带缓存）
 * @param {string} 名
 * @returns {图标定义项 | undefined}
 */
function _解析图标定义(名) {
	if (图标定义[名]) return 图标定义[名];
	const h = 图标[名];
	if (typeof h !== "string") return;
	const 模板 = ce("template");
	模板.innerHTML = h;
	const 源 = 模板.content.firstElementChild;
	if (!源) return;
	const 类名们 = (源.getAttribute("class") || "").split(/\s+/).filter(Boolean),
		附加属性 = /** @type {Record<string, string>} */ ({});
	for (const { name, value } of Array.from(源.attributes))
		if (name !== "class" && name !== "aria-hidden" && name !== "viewBox")
			附加属性[name] = value;
	const 内容 = document.createDocumentFragment();
	内容.append(...Array.from(源.childNodes));
	图标定义[名] = {
		视图框: 源.getAttribute("viewBox"),
		附加属性,
		类: 类名们.filter(类名 => !尺寸类正则.test(类名)),
		尺寸类: 类名们.filter(类名 => 尺寸类正则.test(类名)),
		隐藏: 源.getAttribute("aria-hidden") === "true",
		内容,
	};
	return 图标定义[名];
}
/**
 * 取得某个根（文档或 ShadowRoot）的图标精灵；精灵被清空（如重建 shadow 内容）时重新挂回
 * @param {Document | ShadowRoot} 根
 * @returns {{ 精灵: SVGSVGElement, 符号: Map<string, SVGSymbolElement> }}
 */
function _取图标精灵(根) {
	let 记录 = 图标精灵.get(根);
	if (!记录) {
		const 精灵 = /** @type {SVGSVGElement} */ (document.createElementNS(SVG命名空间, "svg"));
		精灵.setAttribute("aria-hidden", "true");
		精灵.style.display = "none";
		记录 = { 精灵, 符号: new Map() };
		图标精灵.set(根, 记录);
	}
	if (记录.精灵.getRootNode() !== 根)
		if (根 instanceof Document)
			// 根的子树可能被整体重建（如 ncm 小组件重设 shadow.innerHTML），此时精灵已脱离该根，需重新挂回；
			// 统一放在最前面，让定义位于使用之前，也避免精灵成为正文末尾的额外子元素
			(根.body || 根.documentElement).prepend(记录.精灵);
		else 根.prepend(记录.精灵);
	return 记录;
}
/**
 * 在指定根内取得（必要时创建）图标的 symbol
 * @param {Document | ShadowRoot} 根
 * @param {string} 名
 * @param {图标定义项} 定义
 * @returns {SVGSymbolElement | undefined}
 */
function _确保图标符号(根, 名, 定义) {
	const 记录 = _取图标精灵(根);
	let 符号 = 记录.符号.get(名);
	if (符号) return 符号;
	符号 = /** @type {SVGSymbolElement} */ (document.createElementNS(SVG命名空间, "symbol"));
	符号.id = "图标-" + 名;
	if (定义.视图框) 符号.setAttribute("viewBox", 定义.视图框);
	符号.append(定义.内容.cloneNode(true));
	记录.精灵.append(符号);
	记录.符号.set(名, 符号);
	return 符号;
}
/** 在新增元素时调用，为其补上 <use> 图标；占位元素本身保留，不再被替换 @param {渲染图标选项} 选项 */
function 渲染图标(选项 = {}) {
	const 全部元素 = /** @type {ArrayLike<SVGSVGElement>} */ (
		选项.要渲染图标的元素?.[0] ? 选项.要渲染图标的元素 : qsa("svg[data-icon]")
	);
	批量低阻塞操作(全部元素, 元素 => {
		const 原始名 = 元素.dataset.icon;
		if (!原始名) return;
		// 批量处理是异步分批的，期间元素可能已被并发的其他操作移出文档，对游离元素补图标纯属浪费
		if (!元素.isConnected) return;
		// 别名先解析成本体名：symbol 按本体名建立，多个别名共用同一份符号，不会重复定义
		const 名 = _解析图标别名(原始名);
		const 定义 = _解析图标定义(名);
		if (!定义) return;
		// 先保证 symbol 已建好再挂 use，避免依赖“后插入的符号能刷新已存在的 use”这一时序
		const 根 = /** @type {Document | ShadowRoot} */ (元素.getRootNode());
		const 符号 = _确保图标符号(根, 名, 定义);
		if (!符号) return;
		// use 实例的继承来自宿主（外层 svg），symbol 上的类不作用于实例，
		// 故图标定义里的尺寸兜底、fill/stroke 等类和根属性都补到占位元素上
		if (!元素.getAttribute("class")) 元素.classList.add(...定义.尺寸类);
		元素.classList.add(...定义.类);
		for (const [属性名, 属性值] of Object.entries(定义.附加属性))
			元素.setAttribute(属性名, 属性值);
		if (定义.隐藏 && !元素.hasAttribute("aria-hidden"))
			元素.setAttribute("aria-hidden", "true");
		const use = /** @type {SVGUseElement} */ (document.createElementNS(SVG命名空间, "use"));
		use.setAttribute("href", "#" + 符号.id);
		元素.append(use);
		// data-icon 同时充当“已渲染”标记，删掉后重复调用不会再处理该元素
		元素.removeAttribute("data-icon");
		// 标题图标：图标若是 h1~h6 的直接子元素，就由 JS 给标题打类，
		// 让 CSS 无需依赖 :has() 也能识别这类标题（Chrome 86 不支持 :has()）
		const 父元素 = 元素.parentElement;
		if (父元素 && 标题标签正则.test(父元素.tagName)) 父元素.classList.add("含图标");
	});
}
//#endregion

//#region 顶部大图相关
/**
 * 顶部大图容器：#顶部大图 下的每个 .顶部大图层 都是一条封面注册项，
 * 注册信息一律写在 data-* 属性上，构建产物可据此在首屏直接声明好封面与优先级
 */
const /** @type {HTMLElement | null} */ 顶部大图 = gd("顶部大图");
/** 顶部大图默认优先级：数值越小越优先，未声明 data-优先级 的层按此值处理 */
const 顶部大图默认优先级 = 9000;
/** 顶部大图生命周期：永久，不随导航失效，直到被同优先级顶掉或被 撤销顶部大图 撤销 */
const 顶部大图永久 = "永久";
/** 顶部大图生命周期：仅当前页，离开注册时所在的路径后由 清理过期顶部大图层 回收 */
const 顶部大图仅当前页 = "仅当前页";
/** 顶部大图优先级梯度：数值越小越优先，调用方与构建产物共用同一套取值 */
const 顶部大图优先级 = {
	/** 文章自带的封面 */
	文章封面: 100,
	/** 网易云音乐正在播放的歌曲封面 */
	网易云封面: 1000,
	/** 无封面文章随机挑出的默认封面 */
	文章随机封面: 1001,
	/** HTML 里写死的基线图，始终兜底 */
	基线: 顶部大图默认优先级,
};
/** 等待层淡出动画结束的兜底超时（毫秒），需大于 CSS 的 --transition-slow */
const 顶部大图层淡出超时 = 1200;
/**
 * 备用图属性名：主图加载失败时改用的地址（如浏览器不支持 avif 时回退 webp）。
 * 读一次即删，保证只回退一次；只有顶部大图层的 img 才需要声明——og:image 等场景
 * 拿不到这里的回退能力，其地址必须选各方都支持的格式（如 webp）
 */
const 顶部大图回退属性 = "data-回退src";
/**
 * 接管 HTML 里声明的层：补全缺省的注册信息、兜住首屏封面加载失败，并结算初始赢家
 * @returns {void}
 */
function _初始化顶部大图() {
	if (!顶部大图) return;
	const 当前路径 = 获取清理后当前路径();
	for (const 层 of _取顶部大图层()) {
		const 信息 = _读取顶部大图信息(层);
		// 构建产物里的 仅当前页 层不写 data-注册路径，此处按下直接访问时的路径补全
		if (信息.生命周期 === 顶部大图仅当前页 && !信息.注册路径)
			层.setAttribute("data-注册路径", 当前路径);

		const 图片 = /** @type {HTMLImageElement | null} */ (层.querySelector("img"));
		if (!图片?.getAttribute("src")) continue;
		// 封面加载失败（含在脚本执行前就已失败）时先回退到 data-回退src 声明的备用图，
		// 备用图也失败才回收该层，回落到优先级更低的层
		图片.addEventListener("error", () => _顶部大图图片出错(层, 图片));
		if (图片.complete && !图片.naturalWidth) _顶部大图图片出错(层, 图片);
	}
	_应用顶部大图赢家();
}
/**
 * 回收过期层：移除 仅当前页 且注册路径不是当前路径的层，永久 层不受影响
 * @returns {void}
 */
function _清理过期顶部大图层() {
	if (!顶部大图) return;
	const 当前路径 = 获取清理后当前路径();
	for (const 层 of _取顶部大图层()) {
		const 信息 = _读取顶部大图信息(层);
		if (信息.生命周期 === 顶部大图永久 || 信息.注册路径 === 当前路径) continue;
		_移除顶部大图层(层);
	}
}
/**
 * 取得顶部大图的全部层（含正在淡出的层）
 * @returns {HTMLElement[]}
 */
function _取顶部大图层() {
	return 顶部大图
		? /** @type {HTMLElement[]} */ (Array.from(顶部大图.querySelectorAll(".顶部大图层")))
		: [];
}
/**
 * 读取一个层的注册信息，属性缺失时按默认值处理
 * @param {HTMLElement} 层
 * @returns {{ 优先级: number, 生命周期: string, 注册路径: string }} 注册信息
 */
function _读取顶部大图信息(层) {
	const 声明值 = 层.getAttribute("data-优先级"),
		声明优先级 = 声明值 === null ? Number.NaN : Number(声明值);
	return {
		优先级: Number.isFinite(声明优先级) ? 声明优先级 : 顶部大图默认优先级,
		生命周期:
			层.getAttribute("data-生命周期") === 顶部大图永久 ? 顶部大图永久 : 顶部大图仅当前页,
		注册路径: 层.getAttribute("data-注册路径") || "",
	};
}
/**
 * 让最优层显示：仅赢家持有 .显示，其余层由 CSS 过渡淡出（多层叠放与渐变见 global-fp.css）
 * @returns {void}
 */
function _应用顶部大图赢家() {
	/**
	 * 选出应当显示的层：优先级数值最小者胜出，同优先级时 DOM 中靠前者胜出
	 * （同优先级的重复注册由 写入顶部大图层 顶掉，此处的先后次序只用于异常情况下也有图可显示）；
	 * 正在淡出的层不参与评选
	 * @returns {HTMLElement | null} 胜出的层，没有可显示的层时为 null
	 */
	function _选出顶部大图赢家() {
		let 赢家 = null,
			赢家优先级 = Number.POSITIVE_INFINITY;
		for (const 层 of _取顶部大图层()) {
			if (层.classList.contains("淡出中")) continue;
			const 优先级 = _读取顶部大图信息(层).优先级;
			if (优先级 < 赢家优先级) {
				赢家优先级 = 优先级;
				赢家 = 层;
			}
		}
		return 赢家;
	}

	const 赢家 = _选出顶部大图赢家();
	for (const 层 of _取顶部大图层()) 层.classList.toggle("显示", 层 === 赢家);
}
/**
 * 移除一个层：显示中的层先淡出再移除，其余立即移除；移除后立刻结算赢家，让下层接管
 * @param {HTMLElement} 层
 * @returns {void}
 */
function _移除顶部大图层(层) {
	if (!层.isConnected) return;
	const 需要淡出 = 层.classList.contains("显示") && !用户已禁用动画特效;
	// 打上标记立刻退出赢家评选，下层随即淡入，与本次淡出形成交叉渐变
	层.classList.add("淡出中");
	层.classList.remove("显示");
	_应用顶部大图赢家();
	if (!需要淡出) {
		层.remove();
		return;
	}
	let 已移除 = false,
		/** @type {ReturnType<typeof setTimeout> | undefined} */ 超时定时器;
	const 清理 = () => {
		if (已移除) return;
		已移除 = true;
		clearTimeout(超时定时器);
		层.remove();
	};
	层.addEventListener("transitionend", 清理, { once: true });
	超时定时器 = setTimeout(清理, 顶部大图层淡出超时);
}
/**
 * 把图片换成 data-回退src 声明的备用图，并删除该属性，使备用图再失败时不会无限回退
 * @param {HTMLImageElement} 图片
 * @returns {boolean} 是否已改用备用图；false 表示没有可用的备用图
 */
function _应用顶部大图回退(图片) {
	const 备用图 = 图片.getAttribute(顶部大图回退属性);
	if (!备用图) return false;
	图片.removeAttribute(顶部大图回退属性);
	图片.src = 备用图;
	return true;
}
/**
 * 顶部大图层的图片加载失败：先改用备用图，备用图也失败才回收该层，让优先级更低的层接管
 * @param {HTMLElement} 层
 * @param {HTMLImageElement} 图片
 * @returns {void}
 */
function _顶部大图图片出错(层, 图片) {
	if (!_应用顶部大图回退(图片)) _移除顶部大图层(层);
}
/**
 * 更新顶部大图：注册一张封面，由优先级决定显示哪一层
 * - 不同优先级：优先级数值最小者显示，其余层留在 DOM 中，待高优层失效后自动接管
 * - 同优先级：后注册者顶掉先注册者
 * 图片预加载失败时不会写入任何层，当前显示保持不变
 * @param {Object} 选项 - 选项
 * @param {string} [选项.url] - 封面图片 URL
 * @param {number} [选项.优先级=顶部大图默认优先级] - 优先级，数值越小越优先
 * @param {"永久" | "仅当前页"} [选项.生命周期="仅当前页"] - 永久 或 仅当前页
 * @returns {void}
 */
function 更新顶部大图(
	{ url, 优先级 = 顶部大图默认优先级, 生命周期 = 顶部大图仅当前页 } = { url: "" }
) {
	/**
	 * 写入一个新层并接管显示：同优先级的旧层被顶掉
	 * @param {HTMLImageElement} 图片 - 已预加载完成的图片
	 * @param {number} 优先级
	 * @param {string} 生命周期
	 * @param {string} 注册路径
	 * @returns {Promise<void>}
	 */
	async function _写入顶部大图层(图片, 优先级, 生命周期, 注册路径) {
		if (!顶部大图) return;
		const 层 = ce("div");
		层.className = "顶部大图层";
		层.setAttribute("data-优先级", String(优先级));
		层.setAttribute("data-生命周期", 生命周期);
		if (注册路径) 层.setAttribute("data-注册路径", 注册路径);
		层.append(图片);
		await schedulerYield();
		顶部大图.append(层);
		// 先撑出 opacity: 0 的初始样式，再加 .显示，新层才是淡入而非瞬现
		层.offsetHeight;
		_应用顶部大图赢家();
		for (const 旧层 of _取顶部大图层())
			if (旧层 !== 层 && _读取顶部大图信息(旧层).优先级 === 优先级) _移除顶部大图层(旧层);
	}

	if (!顶部大图 || !url) return;
	const 目标url = new URL(url, location.href).href,
		// 仅当前页 的层记下注册时的路径，导航离开后由 清理过期顶部大图层 回收
		注册路径 = 生命周期 === 顶部大图永久 ? "" : 获取清理后当前路径();

	// 已有同优先级、同一张图的层：无需重复注册，避免无谓的交叉渐变
	if (
		_取顶部大图层().some(
			层 =>
				_读取顶部大图信息(层).优先级 === 优先级 && 层.querySelector("img")?.src === 目标url
		)
	)
		return;

	const 预加载图片 = new Image();
	预加载图片.alt = "";
	预加载图片.decoding = "async";
	预加载图片.onload = () => {
		// 竞态：预加载期间已经导航到别的路径，仅当前页 的封面不再有意义
		if (生命周期 === 顶部大图仅当前页 && 注册路径 !== 获取清理后当前路径()) return;
		_写入顶部大图层(预加载图片, 优先级, 生命周期, 注册路径);
	};
	预加载图片.src = 目标url;
}
/**
 * 撤销顶部大图：移除指定优先级的全部层（显示中的先淡出），随后由更低优先级的层接管
 * @param {number} 优先级 - 要撤销的优先级
 * @returns {void}
 */
function 撤销顶部大图(优先级) {
	for (const 层 of _取顶部大图层())
		if (_读取顶部大图信息(层).优先级 === 优先级) _移除顶部大图层(层);
}
// 顶部大图：接管 HTML 里声明的层，并在导航（pushState 与 popstate 都会派发该事件）后回收过期层
延迟执行("DOMContentLoaded", _初始化顶部大图, 0);
addEventListener("URL发生变化", _清理过期顶部大图层);
//#endregion

//#region 动画特效相关
/** 用户是否禁用了动画特效：跟随系统「减少动态效果」偏好（prefers-reduced-motion: reduce）实时更新 */
let 用户已禁用动画特效 = matchMedia("(prefers-reduced-motion: reduce)").matches;
matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", 事件 => {
	用户已禁用动画特效 = 事件.matches;
});
//#endregion

//#region 自定义元素
/**
 * 剧透元素：鼠标悬停（:hover）或键盘聚焦（:focus-visible）时由 css 展示内容。
 * 这里只负责让它可聚焦，视觉效果全部交给 css 的 x-spoiler 规则
 */
class 剧透元素 extends HTMLElement {
	connectedCallback() {
		// 尊重作者显式设置的 tabindex/title
		if (!this.hasAttribute("tabindex")) this.tabIndex = 0;
		if (!this.hasAttribute("title")) this.title = "你知道的太多了";
	}
}

customElements.define("x-spoiler", 剧透元素);
//#endregion

//#region 样式预加载
const /** @type {NodeListOf<HTMLLinkElement>} */ 样式链接 = qsa("link[data-preload='style']");
const 支持预加载 = 样式链接[0]?.relList.supports?.("preload") ?? false;
/** preload 链接迟迟不派发 load 时的兜底超时（毫秒）：到点直接改 rel，避免样式永远不生效 */
const 样式预加载超时 = 5000;
样式链接.forEach(元素 => {
	if (!(元素 instanceof HTMLLinkElement)) return;
	const 加载样式 = () => {
		// 页面中已存在同 href 的样式表时忽略，避免重复应用
		if (qs(`link[rel='stylesheet'][href='${元素.getAttribute("href")}']`)) return;
		元素.rel = "stylesheet";
	};

	if (!支持预加载) return 加载样式();
	const 已加载 = Array.from(performance.getEntriesByName(元素.href)).some(
		entry => entry.entryType === "resource"
	);
	if (已加载) return 加载样式();

	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let 超时句柄;
	const 完成加载 = () => {
		clearTimeout(超时句柄);
		加载样式();
	};
	元素.addEventListener("load", 完成加载, { once: true });
	超时句柄 = setTimeout(() => {
		元素.removeEventListener("load", 完成加载);
		加载样式();
	}, 样式预加载超时);
});
//#endregion
