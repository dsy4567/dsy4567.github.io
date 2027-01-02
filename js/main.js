/**
 * @fileoverview 核心脚本，负责加载子模块与动态换页，并调度主题、交互、页脚信息等非关键模块
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

const /** @type {Record<string, string[]>} */ 加载清单 = {
	"/": ["home"],
	"/blog": ["blog"],
	"/friends": ["friends"],
};
let 路径 = 获取清理后当前路径(),
	正在动态加载 = false;

//#region 加载模块、动态加载
/** 加载失败的模块名集合：因网络等问题导致 import 失败的模块记录在此，下次加载时为其附加随机查询字符串重试 */
const 加载失败的模块 = new Set();
/** 模块名 → 加载该模块时成功用过的随机查询字符串：一旦某个随机地址加载成功就固定复用它，之后不再重新生成随机值，
 * 避免同一模块出现两个 URL——那会重复请求，并让浏览器重新求值出第二个模块实例（模块级状态被复制） */
const 模块随机查询 = new Map();
async function 加载模块() {
	路径 = 获取清理后一级路径();
	let 路径2 = 获取清理后当前路径();
	for (const s of 加载清单[路径] || []) {
		// 只用成功过的随机 query（如有）；曾加载失败但尚无成功记录的，才生成新的随机 query：
		// 浏览器会按 URL 缓存失败的模块请求，复用上次失败的地址不会重新发起请求，故每次重试都换一个未请求过的 URL
		const 随机查询 =
			模块随机查询.get(s) || (加载失败的模块.has(s) ? String(Math.random()) : "");
		const i = import(`/js/${s}.js${随机查询 ? "?r=" + 随机查询 : ""}`);
		await schedulerYield();
		/** @type {{ main: (路径2: string) => any }} */
		let 模块;
		try {
			模块 = await i;
		} catch (e) {
			加载失败的模块.add(s);
			throw e;
		}
		// 本次导入用的随机 query 确实成功了，记下来供后续复用；无随机 query 的模块不记录，下次仍按原地址导入
		if (随机查询) 模块随机查询.set(s, 随机查询);
		加载失败的模块.delete(s);
		模块.main(路径2);
	}
	路径 = 路径2;
}
/** 动态加载内容缓存：键为「清理后的路径不含查询字符串」，值为匹配到的正文与标题；仅存于内存，页面关闭时随会话销毁 */
const 动态加载缓存 = /** @type {Map<string, { 正文: string, 标题: string }>} */ (new Map());
/** @param {{ href: string; popstate?: boolean, replaceState?: boolean }} 元素 */
function 动态加载(元素) {
	if (正在动态加载) {
		open(元素.href, "_self");
		return 显示或隐藏进度条(false);
	}
	const 目标url = new URL(元素.href, location.href),
		键 = 清理路径(目标url.pathname),
		// 历史状态与页面的 路径（清理后路径 + search）保持同构：只存不含 search 的路径，
		// 会让 ?tag= 这类同 pathname、不同查询串的往返被 popstate 误判为「仅 hash 变化」，
		// 导致后退后再前进时正文不更新
		状态路径 = 键 + 目标url.search;
	正在动态加载 = true;
	已触发动态加载 = true;
	本次导航来自历史 = !!元素.popstate;
	显示或隐藏进度条(true);

	gd("robots", true)?.setAttribute("content", "");

	/** 将取得的页面正文应用到当前页面：更新历史状态、标题、正文并加载模块 @param {string} 正文 @param {string} 标题 */
	const 应用正文 = (正文, 标题) => {
		if (元素.replaceState) history.replaceState({ 路径: 状态路径 }, "", 元素.href);
		else if (!元素.popstate) history.pushState({ 路径: 状态路径 }, "", 元素.href);
		document.title = 标题 || 默认标题;
		dispatchEvent(URL发生变化事件);
		try {
			let 右 = qs("main > .右", true);
			if (!右) return;
			// 前进/后退导航时，滚动位置由浏览器按历史条目自行恢复，这里不再干预，否则会把已恢复的位置顶回顶部；
			// 但带 hash 时浏览器无法定位动态换入后才出现的锚点，仍需自行处理
			if (!元素.popstate && !location.hash) 回到顶部();
			动态加载自增计数器++;
			右.innerHTML = 正文;
			// 文章页写入的埋点标记只对当前文章有效，换页后清除，避免复制代码事件带上旧文章 id
			delete 右.dataset.articleId;
			// 动态换页后把焦点移入新正文：键盘/屏幕阅读器用户据此感知内容已更换。
			// 先让正文容器可编程聚焦；preventScroll 避免打断 popstate 的历史滚动恢复与上面的回到顶部
			右.tabIndex = -1;
			右.focus({ preventScroll: true });
			加载模块()
				.then(() => {
					document.body.classList.toggle("模块加载失败", false);
				})
				.catch(e => {
					document.body.classList.toggle("模块加载失败", true);
					显示或隐藏进度条(false);
					console.error(e);
				})
				.finally(() => {
					正在动态加载 = false;

					if (location.hash) {
						schedulerYield();

						let /** @type {Element | null} */ 目标 = null,
							选择器 = `[id="${decodeURI(location.hash.substring(1))}"]`;
						// 滚动到hash位置
						// 不能通过赋值 location.hash（置空再恢复）触发滚动：赋值 hash 属于 fragment 导航，
						// 会 push 新历史条目，既污染后退栈，也会清空前进栈（导致后退后前进按钮变灰）
						try {
							目标 = 右.querySelector(选择器);
							目标?.nextElementSibling?.classList.add("标记");
							目标?.scrollIntoView({
								behavior: "smooth",
							});
						} catch (e) {
							console.error(e);
						}
						if (!目标) console.warn("找不到元素", 选择器);
					}

					渲染图标();
				});
		} catch (e) {
			console.error(e);
			open(元素.href, "_self");
			显示或隐藏进度条(false);
		}
	};

	// 命中缓存则不再发起请求
	const 缓存 = 动态加载缓存.get(键);
	if (缓存) return 应用正文(缓存.正文, 缓存.标题);

	fetch(元素.href)
		.then(res => {
			// 校验响应类型：请求失败、或并非 HTML 文档（如内链图片、静态资源等）时应拒绝，
			// 避免将非 HTML 内容当作页面正文动态加载
			if (!res.ok || !res.headers.get("content-type")?.toLowerCase().includes("html")) {
				// 此时只收到了响应头，正文还没下载完；对大文件（压缩包、视频等）立即取消响应体，
				// 避免明知不是 HTML 还把整个文件拉下来
				res.body?.cancel().catch(() => {});
				throw new Error("动态加载失败: 响应类型非 HTML");
			}
			return res.text();
		})
		.then(html => {
			let m = html.match(/<!-- BEGIN MAIN -->.+<!-- END MAIN -->/s),
				mt = html.match(/<title>.+<\/title>/s);
			if (!m) throw new Error("动态加载失败: 匹配结果为空");
			const 条目 = {
				正文: m[0],
				标题: mt ? mt[0].replaceAll("<title>", "").replaceAll("</title>", "") : "",
			};
			动态加载缓存.set(键, 条目);
			应用正文(条目.正文, 条目.标题);
		})
		.catch(e => {
			console.error(e);
			// 目标可能是浏览器直接下载的文件（页面不会跳走），需复位状态，
			// 否则后续所有站内链接点击都会退化成整页跳转
			正在动态加载 = false;
			显示或隐藏进度条(false);
			open(元素.href, "_self");
		});
}
//#endregion

//#region 导出和加载模块
_global["main.js"] = () => ({
	loaded,
	DOMContentLoaded,
	路径,
	图标,
	正在动态加载,
	加载模块,
	动态加载,
});

加载模块()
	.then(() => {
		document.body.classList.toggle("模块加载失败", false);
	})
	.catch(e => {
		document.body.classList.toggle("模块加载失败", true);
		console.error(e);
	});
//#endregion

//#region 网易云音乐
网页访问者不为爬虫 && import("./ncm.js");
//#endregion

//#region 图标
fetch("/json/icon.json")
	.then(
		res =>
			new Promise((resolve, reject) => {
				延迟执行(
					"DOMContentLoaded",
					() => {
						resolve(res.json());
					},
					1
				);
			})
	)
	.then(j => {
		图标 = j;
		渲染图标();
	})
	.catch(e => console.error(e));
//#endregion

//#region reCAPTCHA 获取邮箱/tg
// 卡片代码较大且绝大多数访客不会点开，点击时才加载对应模块
[gd("电子邮箱"), gd("tg")].forEach(元素 =>
	元素?.addEventListener("click", 事件 => {
		事件.preventDefault();
		import("./main/recaptcha.js")
			.then(模块 => 模块.打开验证卡片(事件))
			.catch(e => console.error(e));
	})
);
//#endregion

//#region 非关键模块
// 主题、交互、页脚信息、域名迁移与清理都只影响运行期表现，统一延迟到「关键任务完成」之后加载，不占用首屏关键路径
延迟执行(
	"关键任务完成",
	() => {
		import("./main/theme.js");
		import("./main/interactions.js");
		import("./main/footer-info.js");
		import("./main/domain-migration.js");
		import("./main/cleanup.js");
		// 引入统计脚本
		import("./analytics.js");
	},
	3
);
//#endregion

addEventListener("copy", () => {
	提示("复制成功");
});
addEventListener("pagehide", 结算挂起埋点);
addEventListener("popstate", 事件 => {
	结算挂起埋点();
	// hash 变化执行默认行为
	if (获取清理后当前路径() === 路径 || 事件.state?.路径 === 路径) return 事件.preventDefault();
	动态加载({
		href: location.href,
		popstate: true,
	});
});
/** 用事件委托统一处理动态加载链接的点击，避免给每个链接单独绑定监听器和闭包 */
addEventListener("click", 事件 => {
	const 目标 = 事件.target;
	if (!(目标 instanceof Element)) return;
	const a = 目标.closest("a");
	if (!a) return;
	// 下载链接不发起动态加载，也不算外链点击
	if (a.hasAttribute("download")) return;

	const 本站 = location.host,
		当前路径 = location.pathname;

	if (a.host !== 本站) {
		// 外链点击：记录链接文字与完整地址。自身模块已埋点的链接（data-已埋点，如友链）不重复上报
		if (!a.dataset.已埋点)
			埋点("outbound-link-click", { text: a.innerText.trim(), url: a.href });
		// 已指定其他打开方式的保持原样，其余用新标签页打开
		if (!a.target || a.target === "_self") a.target = "_blank";
		return;
	}

	// 指定了非 _self 打开方式的站内链接交给浏览器自行处理
	if (a.target && a.target !== "_self") return;
	// hash 变化执行默认行为
	if (a.pathname === 当前路径 && a.hash) return;

	// 换页前先结算挂起的去抖事件，避免被归到新页面的 URL 上
	结算挂起埋点();
	事件.preventDefault();
	动态加载(a);
});

export {};
