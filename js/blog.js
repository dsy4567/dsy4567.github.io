/**
 * @fileoverview 为 /blog.html 渲染博客相关元素
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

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

const og域名 = "dsy4567.github.io",
	github仓库 = "dsy4567/dsy4567.github.io";

/**
 * 强制预览文章：为 true 时，在白名单域名下拉取本地文章的博客 Markdown 源文件
 * （/blog/<id>/index.md）就地渲染，覆盖页面已有的构建产物，便于本地预览编辑中的文章。
 * 有远程地址的外链文章不受此开关影响，始终按 url 加载
 */
const 免构建预览文章 = true;
/**
 * 强制预览文章的域名白名单：仅本地与开发域名，避免线上直接读取未构建的源文件。
 * 与 location.hostname 严格全等匹配（不含端口）
 */
const 预览白名单域名 = ["localhost", "127.0.0.1", "dev.dsy4567.icu"];
/** 强制预览时追加到 Markdown 最前面的警告提示，提醒尽快运行构建命令 */
const 预览警告 = "> ⚠️正在预览编辑中的文章，请记得运行构建命令\n\n";
/** 博客列表每页展示的文章数 */
const 每页文章数 = 5;

/** 注意同步修改 [/tools/build.js](../tools/build.js) */
const 博客默认封面 = [
	"https://qwq.dsy4567.icu/files-2/63936697_p0.webp",
	"/img/bg.webp",
	"https://qwq.dsy4567.icu/files-2/95681846.webp",
	"https://qwq.dsy4567.icu/files-2/90904448_p0.webp",
];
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

添加脚本("/js/lib/highlight.min.js");
添加样式("/css/hl.min.css");
添加样式(
	"https://dsy4567.icu/google-fonts?family=Source+Code+Pro:wght@400&display=swap",
	"anonymous"
);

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
		return u.protocol === "https:" &&
			/(^|\.)(github\.com|githubusercontent\.com)$/.test(u.hostname)
			? u.href
			: "";
	} catch (e) {
		return "";
	}
}
/**
 *
 * @param {文章信息} 当前文章信息
 */
async function 渲染文章(当前文章信息) {
	// /blog/<id>/
	try {
		const 动态加载自增计数器拷贝 = 动态加载自增计数器;
		// 直接访问文章页时，构建产物已声明好封面层；此处只为 SPA 换页补注册，优先级见 global.js 的 顶部大图优先级
		if (入口函数首次调用)
			更新顶部大图({
				url: 当前文章信息.cover || 获取默认封面(当前文章信息.id),
				优先级: 当前文章信息.cover ? 顶部大图优先级.文章封面 : 顶部大图优先级.文章随机封面,
			});
		await new Promise(
			/** @type {() => void} */ resolve => {
				延迟执行("DOMContentLoaded", resolve, 0);
			}
		);
		const _通用计数器 = 通用计数器++;
		// console.time(`渲染文章 id:${_通用计数器}`);
		if (!location.pathname.endsWith("/")) location.href = `/blog/${当前文章信息.id}/`;
		const 右 = qs("main > .右", true);
		if (!右) return;

		//#region 渲染文章正文
		// 强制预览：白名单域名下拉取 Markdown 源文件并覆盖构建产物；
		// 有远程地址的外链文章不受开关影响，始终按 url 加载
		const 免构建预览 =
			免构建预览文章 &&
			预览白名单域名.includes(location.hostname) &&
			!当前文章信息.url;
		let 文章源文本 = /** @type {string | null} */ (null);
		if (免构建预览) {
			const res = await fetch(`/blog/${encodeURIComponent(当前文章信息.id)}/index.md`).catch(
				() => null
			);
			if (res?.ok) 文章源文本 = 预览警告 + (await res.text());
		}
		if (文章源文本 === null && 当前文章信息.url)
			文章源文本 = await (await fetch(当前文章信息.url)).text();

		if (文章源文本 !== null) {
			let t = 文章源文本;
			if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;

			// 解析 Markdown、追加许可与元信息
			let arti = ce("section"),
				html = t && marked.parse(t),
				span = ce("span");
			arti.innerHTML =
				html +
				(html.includes('<nocopyright value="true"></nocopyright>')
					? ""
					: '<hr />如无特别说明，本作品采用<a rel="license" href="https://www.creativecommons.org/licenses/by-sa/4.0/">CC BY-NC-SA 4.0</a>进行许可。<br />');

			const 标签html = (() => {
				let html = "";
				for (const 标签 of 当前文章信息.tags || [])
					html += `<a href="/blog.html?tag=${标签}">${标签}</a> `;
				return html.trim();
			})();
			const 发表时间 = new Date(当前文章信息.date),
				更新时间 = new Date(当前文章信息.updated);
			span.innerHTML = `发表于: <time datetime="${发表时间.toISOString()}">${发表时间.toLocaleString()}</time>, 更新于: <time datetime="${更新时间.toISOString()}">${更新时间.toLocaleString()}</time>${标签html ? `</br>标签: ${标签html}` : ""}`;
			span.classList.add("元数据");
			arti.append(span);
			// 设置大小和懒加载
			for (const img of arti.getElementsByTagName("img")) {
				const m = img.alt.match(/^s:[0-9]+(\.[0-9]+)?x[0-9]+(\.[0-9]+)?/gi);
				if (!m) continue;
				img.alt = img.alt.replace(m[0], "");
				img.loading = "lazy";
				[img.width, img.height] = m[0]
					.replaceAll("s:", "")
					.split("x")
					.map(s => +s);
			}
			// 在游离节点里先把公式渲染好再插入文档，用户看不到未渲染的 TeX，也不会产生布局偏移。
			// 构建期已渲染的公式带 data-已渲染，这里不会重复处理
			await 渲染数学(arti);
			// 优先整体替换构建产物正文；尚未构建的文章（如新文章）只有加载提示，退回替换提示
			(qs("main > .右 > article") || gd("正在加载文章提示"))?.replaceWith(arti);

			// 更新 SEO 元数据
			qs("meta[name='description']")?.setAttribute(
				"content",
				获取纯文本(arti.querySelector("p")) || "此文章无法提供描述"
			);
			qs('meta[property="og:description"]')?.setAttribute(
				"content",
				获取纯文本(arti.querySelector("p")) || "此文章无法提供描述"
			);
			qs('meta[property="og:title"]')?.setAttribute(
				"content",
				(获取纯文本(arti.querySelector("h1")) || "无标题") + " | " + document.title
			);
			qs('meta[property="og:url"]')?.setAttribute(
				"content",
				`https://${og域名}/blog/${当前文章信息.id}/`
			);
			qs('meta[property="og:image"]')?.setAttribute(
				"content",
				new URL(当前文章信息.cover || 获取默认封面(当前文章信息.id), location.href).href
			);
		}
		const 文章元素 = qs("main > .右 > article", true);
		if (文章元素) 文章元素.classList.add("博客正文");
		// 供 main.js 的「复制代码」埋点读取文章 id；挂在正文容器上，外链文章/免构建预览替换 article 后仍可读取
		右.dataset.articleId = 当前文章信息.id;
		// 供文章级样式定位：交互样式表加载后不随换页移除，靠 html 上的文章 id 天然避免残留到其他页面
		document.documentElement.dataset.文章id = 当前文章信息.id;
		// 正文已挂载：执行文章声明的交互脚本（脚本与样式的下载在 _main 中已提前发起）
		await 执行交互脚本(当前文章信息, 右, 动态加载自增计数器拷贝);
		// 脚本加载可能较慢：期间若已换页，后续步骤不得再往新页面上写
		if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
		//#endregion

		//#region 文章编辑历史
		// 文章源文件位于 blog/<id>/index.md，链接到 GitHub 上该文件的提交历史
		const 编辑历史元素 = ce("span"),
			编辑历史链接 = ce("a");
		编辑历史链接.href = `https://github.com/${github仓库}/commits/main/blog/${encodeURIComponent(
			当前文章信息.id
		)}/index.md`;
		编辑历史链接.textContent = "查看文章编辑历史";
		编辑历史元素.className = "元数据";
		编辑历史元素.append(编辑历史链接);
		qs("main > .右 > article")?.append(编辑历史元素);
		//#endregion

		//#region 目录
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
				// 回退: 裁掉栈中更深层的列表
				列表栈.length = 级别 + 1;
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
		//#endregion

		// console.log(_通用计数器, 当前文章信息);
		// console.timeEnd(`渲染文章 id:${_通用计数器}`);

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
			if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
			埋点("article-read-complete", { articleId: 当前文章信息.id });
		});
		观察器.observe(哨兵);

		// if (location.hash)
		// 滚动到hash位置
		// 不能通过赋值 location.hash（置空再恢复）触发滚动：赋值 hash 属于 fragment 导航，
		// 会 push 新历史条目，既污染后退栈，也会清空前进栈（导致后退后前进按钮变灰）
		// try {
		// 	let 目标 = qs(`[id="${decodeURI(location.hash.substring(1))}"]`);
		// 	目标?.nextElementSibling?.classList.add("标记");
		// 	目标?.scrollIntoView({
		// 		behavior: "smooth",
		// 	});
		// } catch (e) {}
		// else if (已触发动态加载) {
		// 右.scrollIntoView({
		// 	behavior: "smooth",
		// });
		// }
		//#endregion

		//#region 评论区
		if (当前文章信息.issue) 渲染评论区(当前文章信息, 动态加载自增计数器拷贝);
		//#endregion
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

/** 评论区的提前触发距离：评论区距视口这么近才请求并渲染评论 */
const 评论提前触发距离 = "600px";
/** 每篇文章最多展示的评论条数，超出的部分只追加一条文字提醒 */
const 最多展示评论数 = 10;
/** 当前文章页的评论区观察器；换页重建评论区时需重新创建 */
let /** @type {IntersectionObserver | null} */ 评论区观察器 = null;

/**
 * 从 GitHub API 的 Link 响应头中取出最后一页的页码
 * @param {string | null} link - Link 响应头，如 `<...page=2>; rel="next", <...page=3>; rel="last"`
 * @returns {number} 末页页码；没有分页（只有一页）时为 0
 */
function 解析末页页码(link) {
	for (const 片段 of (link || "").split(",")) {
		const 匹配 = 片段.match(/<[^>]*[?&]page=(\d+)[^>]*>\s*;\s*rel="last"/);
		if (匹配) return Number(匹配[1]);
	}
	return 0;
}

/**
 * 请求文章对应的评论，只下载最后 最多展示评论数 条。
 * 利用 per_page 限制单页返回量：先取第一页并借 Link 头得知末页，
 * 末页不足一页时再补齐上一页，从而在不下载全部评论的情况下凑出完整的「最后 10 条」
 * @param {string} 评论接口 - issues/<编号>/comments 接口地址
 * @returns {Promise<{ 评论列表: any[], 总数: number }>}
 */
async function 请求最后评论(评论接口) {
	const 每页 = 最多展示评论数,
		// 单个 issue 的评论接口固定按 ID 升序返回，不支持 sort/direction，只能翻页取末页
		请求页 = async (/** @type {number} */ 页码) => {
			const res = await fetch(`${评论接口}?per_page=${每页}&page=${页码}`);
			// GitHub API 在限流、异常等情况下返回非 2xx，统一抛错交由调用方渲染提示
			if (!res.ok) throw new Error("评论请求失败, 状态码: " + res.status);
			return res;
		},
		解析评论数组 = (/** @type {Response} */ res) =>
			new Promise(resolve => {
				延迟执行("关键任务完成", () => resolve(res.json()), 3);
			}).then(j => (Array.isArray(j) ? j : []));

	const 首页响应 = await 请求页(1);
	const 末页页码 = 解析末页页码(首页响应.headers.get("Link"));
	// 只有一页：首页即为全部评论
	if (!末页页码) {
		const 评论列表 = await 解析评论数组(首页响应);
		return { 评论列表, 总数: 评论列表.length };
	}

	const 末页响应 = await 请求页(末页页码);
	const 末页评论 = await 解析评论数组(末页响应),
		总数 = (末页页码 - 1) * 每页 + 末页评论.length;
	if (末页评论.length >= 每页) return { 评论列表: 末页评论, 总数 };

	// 末页不满一页：再取上一页拼在后面，凑够最后 每页 条（末页为第 2 页时上一页就是首页）
	const 上一页评论 =
		末页页码 === 2
			? await 解析评论数组(首页响应)
			: await 解析评论数组(await 请求页(末页页码 - 1));
	return { 评论列表: 上一页评论.concat(末页评论).slice(-每页), 总数 };
}

/**
 * 渲染评论区框架：标题、发表评论链接与「加载中」占位。
 * 评论正文等评论区滚动接近视口时，才由 加载并渲染评论 请求并写入
 * @param {文章信息} 当前文章信息
 * @param {number} 动态加载自增计数器拷贝
 */
function 渲染评论区(当前文章信息, 动态加载自增计数器拷贝) {
	const 右元素 = qs("main > .右", true),
		issue = Number(当前文章信息.issue);
	// issue 必须是有效的正整数，避免把非预期内容拼进链接
	if (!右元素 || !Number.isInteger(issue) || issue <= 0) return;
	const sect = ce("section");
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
</section>
<p id="评论加载中提示">加载中</p>`;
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
			加载并渲染评论(sect, issue, 动态加载自增计数器拷贝);
		},
		{ rootMargin: `${评论提前触发距离} 0px` }
	);
	评论区观察器.observe(sect);
}

/**
 * 请求并渲染评论：仅在评论区滚动接近视口时由观察器调用
 * @param {HTMLElement} 评论区元素 - 已渲染好的评论区框架
 * @param {number} issue - 已校验的 issue 编号
 * @param {number} 动态加载自增计数器拷贝
 */
async function 加载并渲染评论(评论区元素, issue, 动态加载自增计数器拷贝) {
	try {
		// 净化模块与 DOMPurify 并行加载，两者均在请求 GitHub API 之前完成
		const [净化模块] = await Promise.all([
			import("./purify-comments.js"),
			添加脚本("/js/lib/purify.min.js"),
		]);
		if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
		const { 评论列表, 总数 } = await 请求最后评论(
			`https://api.github.com/repos/${github仓库}/issues/${issue}/comments`
		);
		// 避免加载太晚导致评论区显示错误
		if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;

		const 待展示评论 = 评论列表.slice(-最多展示评论数);
		// 评论区框架已被换页移除时放弃渲染
		if (!评论区元素.isConnected) return;
		评论区元素.querySelector("#评论加载中提示")?.remove();

		// 评论数据来自 GitHub API，属不可信输入：文本一律 textContent，链接一律属性赋值，不拼接 HTML
		for (const 评论 of 待展示评论) {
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

			评论区元素.append(评论元素);
		}

		if (总数 > 待展示评论.length) {
			const 提醒 = ce("p"),
				全部评论链接 = ce("a");
			提醒.className = "元数据";
			提醒.append(`仅展示最后 ${待展示评论.length} 条评论（共 ${总数} 条），`);
			全部评论链接.href = `https://github.com/${github仓库}/issues/${issue}`;
			全部评论链接.textContent = "前往 GitHub 查看全部评论";
			提醒.append(全部评论链接);
			评论区元素.append(提醒);
		}

		// 高亮
		高亮代码(评论区元素);
	} catch (e) {
		处理评论加载失败(e, issue, 动态加载自增计数器拷贝);
	}
}

/**
 * 评论加载失败时的兜底：在评论区渲染提示信息，并给出指向 GitHub Issue 的链接
 * @param {unknown} e - 失败原因，仅用于控制台输出
 * @param {number} issue - 已校验的 issue 编号，用于拼接 GitHub Issue 地址
 * @param {number} 动态加载自增计数器拷贝 - 发起评论加载时的代次，用于判断页面是否已切换
 */
function 处理评论加载失败(e, issue, 动态加载自增计数器拷贝) {
	console.error(e);
	// 加载期间已切换页面则放弃渲染，避免污染新页面
	if (动态加载自增计数器拷贝 !== 动态加载自增计数器) return;
	const 评论提示 = `评论加载失败，可能是网络异常或 GitHub 接口访问受限，<a href="https://github.com/${github仓库}/issues/${issue}">前往 GitHub 查看评论</a>。`;
	// 「加载中」占位还在时直接改成失败提示，避免出现两个评论区
	const 加载中提示 = gd("评论加载中提示");
	if (加载中提示) {
		加载中提示.innerHTML = 评论提示;
		return;
	}
	// 评论区已渲染（失败发生在后续步骤）时只补一条提示，避免出现两个评论区
	const 已有评论区 = gd("评论区");
	if (已有评论区) {
		// 提示放在「发表评论」section 之后，保持该 section 只包含链接
		已有评论区.querySelector("section")?.insertAdjacentHTML("afterend", `<p>${评论提示}</p>`);
		return;
	}
	let sect = ce("section");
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
</section>
<p>${评论提示}</p>`;
	qs("main > .右", true)?.append(sect);
	渲染图标();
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
/**
 * 渲染列表底部的分页条：首页、上一页、页码（可点击输入）、下一页、末页。
 * 页码按钮旁另有一个默认隐藏的输入区，点击页码后显示并聚焦输入框
 * @param {number} 当前页
 * @param {number} 总页数
 * @param {string | null} 限定标签
 * @returns {HTMLElement}
 */
function 渲染分页(当前页, 总页数, 限定标签) {
	const 容器 = ce("nav"),
		页码按钮 = ce("button"),
		输入容器 = ce("span"),
		页码输入 = ce("input");
	容器.className = "分页";
	容器.setAttribute("aria-label", "分页");

	/**
	 * 创建翻页链接
	 * @param {number} 目标页
	 * @param {string} 图标名
	 * @param {string} 标题
	 * @param {boolean} 镜像 - 是否水平镜像（右侧图标直接复用左侧图标）
	 * @param {boolean} 禁用 - 已达到该方向的边界时标记禁用
	 * @returns {HTMLAnchorElement}
	 */
	const 创建翻页链接 = (目标页, 图标名, 标题, 镜像, 禁用) => {
		const a = ce("a");
		a.className = "分页按钮" + (镜像 ? " 镜像" : "") + (禁用 ? " 禁用" : "");
		a.href = 生成分页地址(目标页, 限定标签);
		a.title = 标题;
		a.setAttribute("aria-label", 标题);
		a.insertAdjacentHTML("afterbegin", `<svg data-icon="${图标名}"></svg>`);
		if (禁用) {
			a.setAttribute("aria-disabled", "true");
			// 边界态的具体样式留待 css 补充；点击时提示并拦下跳转，避免动态加载重复渲染当前页。
			// 必须同时阻止冒泡：站内链接的动态加载由 main.js 在 window 上统一接管，不会检查 defaultPrevented
			a.addEventListener("click", 事件 => {
				事件.preventDefault();
				事件.stopPropagation();
				提示(当前页 === 1 ? "已位于第一页" : "已位于最后一页");
			});
		}
		return a;
	};

	页码按钮.type = "button";
	页码按钮.className = "分页按钮 分页页码";
	页码按钮.title = "点击以输入页码";
	页码按钮.textContent = `第${当前页}页，共${总页数}页`;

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
		页码输入.value = String(当前页);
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
		if (!Number.isInteger(目标页) || 目标页 < 1 || 目标页 > 总页数) {
			提示(`请输入 1 到 ${总页数} 之间的页码`);
			return;
		}
		if (目标页 === 当前页) return 收起输入();
		跳转到分页(目标页, 限定标签);
	});

	容器.append(
		创建翻页链接(1, "双左", "转到第一页", false, 当前页 === 1),
		创建翻页链接(Math.max(1, 当前页 - 1), "左", "上一页", false, 当前页 === 1),
		页码按钮,
		输入容器,
		创建翻页链接(
			Math.min(总页数, 当前页 + 1),
			"左",
			"下一页",
			true,
			当前页 === 总页数
		),
		创建翻页链接(总页数, "双左", "转到最后一页", true, 当前页 === 总页数)
	);
	return 容器;
}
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
					br = ce("br"),
					预览 = ce("div"),
					span = ce("span"),
					arti = ce("article"),
					封面 = ce("img"),
					鼠标已移动 = false,
					鼠标按下时存在选中 = false;
				a.href = `/blog/${文章.id}/`;
				a.innerText = "阅读更多";
				预览.innerHTML = marked.parse(
					(是已归档 && 限定标签 !== "已归档"
						? "> ⚠️ 本文章已归档\n\n"
						: "") + 文章.desc
				);
				// 列表页不为公式加载 KaTeX，直接换成占位文案，避免预览里出现大段 TeX 源码
				数学扩展.填充占位公式(预览);
				const 发表时间 = new Date(文章.date),
					更新时间 = new Date(文章.updated);
				span.innerHTML = `发表于: <time datetime="${发表时间.toISOString()}">${发表时间.toLocaleString()}</time>, 更新于: <time datetime="${更新时间.toISOString()}">${更新时间.toLocaleString()}</time></br>标签: ${(() => {
					let html = "";
					文章标签.forEach(标签 => {
						html += `<a href="/blog.html?tag=${标签}">${标签}</a> `;
					});
					return html;
				})()}`;
				span.classList.add("元数据");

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
					span.prepend(封面);
					arti.append(预览, a, br, span);
				} else arti.append(预览, a, br, span);
				//#endregion

				//#region 设置大小和懒加载、文字选中优化
				for (const img of arti.getElementsByTagName("img")) {
					const m = img.alt.match(/^s:[0-9]+(\.[0-9]+)?x[0-9]+(\.[0-9]+)?/gi);
					if (!m) continue;
					img.alt = img.alt.replace(m[0], "");
					img.loading = "lazy";
					[img.width, img.height] = m[0]
						.replaceAll("s:", "")
						.split("x")
						.map(s => +s);
				}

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
			if (总页数 > 1) 右.append(渲染分页(当前页, 总页数, 限定标签));
			await schedulerYield();

			// 筛选结果为空（如标签只存在于隐藏文章）时也要替换骨架屏，否则页面会一直停在加载态
			if (!骨架屏已移除) {
				const 空状态 = ce("section"),
					提示 = ce("p"),
					全部文章链接 = ce("a"),
					操作提示 = ce("p");
				提示.innerText = 限定标签
					? `没有找到标签为「${限定标签}」的文章。`
					: "暂无文章。";
				全部文章链接.href = "/blog.html";
				全部文章链接.innerText = "查看全部文章";
				操作提示.append(全部文章链接);
				空状态.append(提示, 操作提示);
				gd("正在加载文章提示")?.replaceWith(空状态);
			}

			//#region 渲染标签列表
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

let 入口函数首次调用 = false;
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
	if (当前文章信息) 预加载交互资源(当前文章信息);

	await 添加脚本("/js/lib/marked.min.js");
	await 添加脚本("/js/lib/marked-math.js");
	// 浏览器端先产出待渲染节点：文章页在插入文档前用 KaTeX 填充，列表页则由
	// 数学扩展.填充占位公式 换成文案，两处共用同一份公式语法
	if (!数学扩展已注册) {
		数学扩展已注册 = true;
		数学扩展.注册数学扩展(marked, { 渲染公式: 数学扩展.创建待渲染公式 });
	}

	if (当前文章信息) 渲染文章(当前文章信息);
	else if (获取清理后一级路径() === "/blog" && !旧版id) 渲染文章列表(U);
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
		]?.forEach(元素 => {
			元素.remove();
		});
	}
});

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
