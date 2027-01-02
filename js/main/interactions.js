/**
 * @fileoverview 全局交互模块：侧边栏与左栏、导航栏与标题高亮、图片与代码复制等与具体页面无关的运行期交互
 * 由 js/main.js 在「关键任务完成」之后动态加载，整个会话只执行一次（动态换页只替换 main > .右 的 innerHTML）
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

/** 备案文案用的脏话数组 */
const 脏话数组 = ["\u4f60\u5988", "\u5c3c\u739b", "\u4f60\u5927\u7237", "\u5bc4\u5427"];
/** 「复制代码」事件在当前页面代次内是否已上报：直到下次导航只报首次 */
let 已上报复制代码 = false;

/**
 * 为展开容器（.侧边按钮容器-拥有更多选项，如 网易云音乐、切换主题）维护可访问名：组件名取自容器 id，
 * 鼠标移入移出时写入 展开态/收起态 文案，并用不可见提示向读屏用户播报状态变化。
 * 「已展开」需指针停留满 展开播报延迟 才播报：快速划过容器不该打断读屏用户；
 * 一次未播报过的划过，收起时也不播报，避免抛出一对无意义的状态提示。
 * 容器视觉上的展开/收起由 CSS 的 :hover 呈现，故这里只补读屏可感知的部分
 * @param {HTMLElement} 展开容器
 */
function 设置展开容器可访问名(展开容器) {
	const 组件名 = 展开容器.id;
	/**
	 * 生成某个展开状态下的可访问名
	 * @param {boolean} 已展开
	 * @returns {string}
	 */
	const 取可访问名 = 已展开 =>
		组件名 +
		(已展开
			? "（已展开，触屏+读屏用户，向前聚焦到收起按钮并 长按 以收起）"
			: "（已收起，触屏+读屏用户，长按 展开）");
	/** @param {boolean} 已展开 @param {boolean} 播报 - 是否用不可见提示向读屏用户播报本次状态变化 */
	const 更新 = (已展开, 播报) => {
		const 可访问名 = 取可访问名(已展开);
		// 同名不重复写：属性写入会让浏览器按该属性重算样式（含祖先的 :has() 失效），
		// 而展开/收起两态的值本就不同，跳过冗余写入不会丢状态
		if (展开容器.getAttribute("aria-label") !== 可访问名)
			展开容器.setAttribute("aria-label", 可访问名);
		// 展开/收起在视觉上是即时的，读屏用户看不到，用不可见提示补一次状态播报
		if (播报)
			提示(
				组件名 +
					(已展开
						? " 已展开，触屏+读屏用户，向前聚焦到收起按钮并 长按 以收起）"
						: " 已收起"),
				true
			);
	};
	/** 展开态的播报延迟（毫秒）：指针在容器上停留满该时长才播报「已展开」 */
	const 展开播报延迟 = 500;
	/** 待播报「已展开」的定时器；快速划过时由 mouseleave 取消 */
	let /** @type {ReturnType<typeof setTimeout> | undefined} */ 播报定时器;
	/** 本轮停留是否已播报过「已展开」：未播报过则收起时也静默，保证播报成对出现 */
	let 已播报展开 = false;
	// 初始写入收起态可访问名，但不播报：避免每次进入页面都向读屏用户抛出两条 assertive 提示
	更新(false, false);
	展开容器.addEventListener("mouseenter", () => {
		更新(true, false);
		clearTimeout(播报定时器);
		播报定时器 = setTimeout(() => {
			已播报展开 = true;
			更新(true, true);
		}, 展开播报延迟);
	});
	展开容器.addEventListener("mouseleave", () => {
		clearTimeout(播报定时器);
		更新(false, 已播报展开);
		已播报展开 = false;
	});
}

try {
	// 宽屏（隐藏左栏、右栏占满整行）状态：用变量维护而非读 class，重复设置时直接返回，不做多余的 class 写入；
	// 视口收窄时需要据此立即取消宽屏（见下方 resize），否则会与移动端单栏布局冲突
	let 宽屏已开启 = false;
	/** 设置宽屏状态 @param {boolean} 开启 */
	const 设置宽屏 = 开启 => {
		if (宽屏已开启 === 开启) return;
		宽屏已开启 = 开启;
		document.body.classList.toggle("宽屏", 开启);
	};

	//#region 核心元素、事件、字体css等
	gd("回到顶部")?.addEventListener("click", () => {
		回到顶部();
		左栏回顶();
	});
	// 展开入口：容器是 div，补分组语义（避免 button 角色把内部控件当装饰而屏蔽）与键盘激活；
	// 视觉上的收起仍靠指针离开让 hover 自然清除，可访问名与展开/收起播报交给 设置展开容器可访问名
	qsa(".侧边按钮容器-拥有更多选项").forEach(el => {
		const 展开容器 = /** @type {HTMLElement} */ (el);
		展开容器.setAttribute("role", "group");
		展开容器.tabIndex = 0;
		设置展开容器可访问名(展开容器);
	});

	//#region 侧边遮罩
	// 黑色半透明全屏遮罩：面板（.侧边按钮容器-拥有更多选项）展开时挡住页面其他位置的点击，收起后淡出。
	// 由 JS 一次性创建、而非写进各页 HTML——blog 的文章页是构建产物，写 HTML 还得重跑构建；
	// 插在 #侧边按钮容器 之后，使之与容器同为 body 的直接子元素且紧邻（样式见 global-nfp.css 的兄弟选择器）
	const 侧边按钮容器 = gd("侧边按钮容器");
	if (侧边按钮容器 && !gd("侧边遮罩")) {
		const 遮罩 = ce("div");
		遮罩.id = "侧边遮罩";
		遮罩.ariaHidden = "true"; // 装饰性元素，不接收交互，也不进可访问性树
		侧边按钮容器.after(遮罩);
		/** 指针是否停在某个面板上；触摸屏上由浏览器合成的鼠标事件同步维护 */
		let 面板被悬停 = false;
		/** 当前键盘聚焦（:focus-visible）的元素；鼠标点击得到的焦点不是 :focus-visible，不计入 */
		const 取键盘聚焦元素 = () => {
			const 焦点 = document.activeElement;
			return 焦点 instanceof Element && 焦点.matches(":focus-visible") ? 焦点 : null;
		};
		/** 焦点是否在某个面板内（面板自身可聚焦，故含面板本身）。只认键盘聚焦，
		   避免鼠标点击面板或面板内控件后留下的焦点在指针移出后继续撑着遮罩 */
		const 面板被键盘聚焦 = () =>
			!!取键盘聚焦元素()?.closest(".侧边按钮容器-拥有更多选项");
		/** 按「悬停或键盘聚焦于面板」重算遮罩显隐，与 CSS 里 侧边按钮容器.有键盘焦点 的展开判定一致 */
		const 更新遮罩 = () => {
			const 遮罩应当显示 = 面板被悬停 || 面板被键盘聚焦();
			遮罩.classList.toggle("显示", 遮罩应当显示);
			遮罩.classList.toggle("隐藏", !遮罩应当显示);
			侧边按钮容器.classList.toggle("更多选项已激活", 遮罩应当显示);
		};
		// 监听面板自身的 mouseenter/mouseleave 而非容器的：容器的 mouseenter 只在指针进出容器时触发，
		// 指针在容器内部由某个按钮移到另一个按钮时不会再触发，无法据此判断面板是否展开。
		// 面板的 mouseleave 同时覆盖点击遮罩/收起按钮的收起：指针（触摸屏上是粘滞的悬停）转移到别处即触发
		qsa(".侧边按钮容器-拥有更多选项").forEach(面板 => {
			面板.addEventListener("mouseenter", () => {
				面板被悬停 = true;
				更新遮罩();
			});
			面板.addEventListener("mouseleave", () => {
				面板被悬停 = false;
				更新遮罩();
			});
		});
		// 焦点进出容器时同步类名与遮罩。键盘聚焦（:focus-visible）时给容器加 有键盘焦点，
		// 供 CSS 以类名取代 :has(:focus-visible) 判断面板是否展开；鼠标点击得到的焦点不加，
		// 避免其错误地把面板当成展开；键盘用户没有指针悬停，聚焦面板内控件时同样应显示遮罩
		const 同步焦点状态 = () => {
			侧边按钮容器.classList.toggle(
				"有键盘焦点",
				!!侧边按钮容器.querySelector(":focus-visible")
			);
			更新遮罩();
		};
		侧边按钮容器.addEventListener("focusin", 同步焦点状态);
		侧边按钮容器.addEventListener("focusout", 同步焦点状态);
	}
	//#endregion

	// 分界线（切换宽屏）：div 充当按钮，动态补角色、可访问名与键盘支持
	const 分界线 = gd("分界线");
	if (分界线) {
		// 可聚焦元素不得 aria-hidden，移除后改用真正的按钮语义
		分界线.removeAttribute("aria-hidden");
		分界线.setAttribute("role", "button");
		分界线.setAttribute("aria-label", "切换宽屏");
		分界线.tabIndex = 0;
		const 切换宽屏 = () => 设置宽屏(!宽屏已开启);
		分界线.addEventListener("click", 切换宽屏);
		分界线.addEventListener("keydown", 事件 => {
			// 只响应 Enter/Space；preventDefault 阻止 Space 滚动页面
			if (事件.key !== "Enter" && 事件.key !== " ") return;
			事件.preventDefault();
			// 长按产生的重复事件不再触发切换，避免连续翻转宽屏
			if (事件.repeat) return;
			切换宽屏();
		});
	}
	// 收起按钮只服务触摸屏：视觉透明但保持可点、保留在 AT 树中；
	// 注入的不可见提示点明「点此收起」，而收起本身靠指针离开（零 JS）
	const 收起按钮 = gd("关闭侧边按钮");
	if (收起按钮) {
		收起按钮.tabIndex = 0;
		收起按钮.setAttribute("aria-label", "触屏+读屏用户，长按 此按钮以收起侧边按钮");
	}
	// 左栏在移动端滚动后会被滚动动画淡出、又被正文盖住，且 sticky 定位让浏览器以为它已在视口内，
	// 故 Shift+Tab 聚焦左栏元素时不会自动滚动。这里手动兜底：先把文档滚回顶部露出左栏，
	// 再把已聚焦元素滚进左栏自身的滚动容器
	const 左栏 = qs("main > .左", true);
	左栏?.addEventListener("focusin", () => {
		// 只在移动端断点内兜底，与 css 的 1080px 断点一致；实时判断以兼容旋转屏幕、改窗口宽度。
		// 桌面端左栏始终可见，浏览器会自行滚动，无需干预
		if (!matchMedia("(max-width: 1080px)").matches) return;
		if (!(document.activeElement instanceof HTMLElement)) return;
		const 行为 = 用户已禁用动画特效 ? "auto" : "smooth";
		document.documentElement.scrollTo({ top: 0, behavior: 行为 });
		document.activeElement.scrollIntoView({ block: "nearest", behavior: 行为 });
	});

	// 移动端左栏滚动到底部时给 body 加类名，让末项淡出、正文与页脚下移（样式见 global-nfp.css）
	if (左栏) {
		const 左栏到底类名 = "左栏滚动到底部";
		/**
		 * 按左栏滚动位置与当前断点更新「到底部」类名：
		 * 未在移动端或已离开底部时立即移除，不做延迟，状态即刻复原
		 */
		const 更新左栏是否到底 = () => {
			if (!移动端媒体查询.matches) {
				document.body.classList.remove(左栏到底类名);
				return;
			}
			// 内容不足一屏时不存在「底部」，不应触发；比较时留 1px 余量兼容小数滚动位置
			document.body.classList.toggle(
				左栏到底类名,
				左栏.scrollHeight > 左栏.clientHeight &&
					左栏.scrollTop + 左栏.clientHeight >= 左栏.scrollHeight - 1
			);
		};
		// 滚动中只读滚动位置并写类名，同一状态下 toggle 不产生 DOM 变更，无需节流
		左栏.addEventListener("scroll", 更新左栏是否到底, { passive: true });
		// 旋转屏幕、拖动窗口宽度跨过断点时重新判定，避免非移动端残留平移
		addEventListener("resize", 更新左栏是否到底, { passive: true });
		更新左栏是否到底();

		// 下移 25vh 露出的空白带里的「向上滚动」入口。挂到 body 而非 .左：
		// 作为 .左 的子元素会抢走 :last-child 选择器，让上面的「末项淡出」淡错元素；
		// 动态创建也免去改各页 HTML 与重跑博客页构建
		// TODO: 此入口及相关CSS诱发了 bug，已暂时停用；后续要么修复并优化，要么连同相关样式和图标一并删除
		// if (!gd("左栏向上滚动")) {
		// 	const 向上滚动图标 = ce("div");
		// 	向上滚动图标.id = "左栏向上滚动";
		// 	向上滚动图标.innerHTML = '<svg class="中尺寸" data-icon="向上滚动"></svg>';
		// 	document.body.append(向上滚动图标);
		// 	向上滚动图标.addEventListener("click", () => {
		// 		滚动到可见区域("#main", true);
		// 	});
		// 	渲染图标({ 要渲染图标的元素: 向上滚动图标.getElementsByTagName("svg") });
		// }
	}
	//#endregion

	//#region 左栏更多卡片胶囊
	// 移动端贴在左栏右上角的胶囊按钮：提示第 3 张及以后的卡片，点击统一滚到第 3 张；
	// 卡片 = 左栏的直接子元素中的 section/article（如 文章页的目录、列表页的搜索与标签），
	// 由各子模块异步追加，故用 MutationObserver 跟随卡片增删重建内容，与写入方、写入时机解耦
	if (左栏) {
		const 胶囊 = ce("button");
		胶囊.type = "button";
		胶囊.classList.add("按钮", "按钮-小", "左栏更多卡片", "隐藏");
		/** 取左栏内的卡片 @returns {HTMLElement[]} */
		const 取左栏卡片 = () =>
			/** @type {HTMLElement[]} */
			(Array.from(左栏.querySelectorAll(":scope > section, :scope > article")));
		/** 取卡片的图标名：兼容图标渲染前（data-icon）与渲染后（use href）两态 @param {HTMLElement} 卡片 */
		const 取卡片图标名 = 卡片 => {
			const svg = /** @type {SVGSVGElement} */ (卡片.querySelector("h2 svg"));
			if (!svg) return "";
			if (svg.dataset.icon) return svg.dataset.icon;
			const href = svg.querySelector("use")?.getAttribute("href") || "";
			return href.startsWith("#图标-") ? href.slice(4) : "";
		};
		/** 取卡片的标题 @param {HTMLElement} 卡片 */
		const 取卡片标题 = 卡片 => 卡片.querySelector("h2 span")?.textContent?.trim() || "";
		胶囊.addEventListener("click", () => {
			if (!移动端媒体查询.matches) return;
			const 第三张卡片 = 取左栏卡片()[2];
			if (!第三张卡片) return;
			// 与 滚动左栏到第三项或顶部 相同的两矩形差值法，只在左栏容器内滚动
			左栏滚动到(
				左栏.scrollTop +
					第三张卡片.getBoundingClientRect().top -
					左栏.getBoundingClientRect().top +
					2
			);
		});
		左栏.prepend(胶囊);

		/** 内容签名：各卡片的图标名与标题。卡片增删或图标渲染完成后签名才会变化，
		 * 期间的重算在签名不变时直接跳过，避免无谓的 DOM 写入反过来触发观察器 */
		let /** @type {string | null} */ 胶囊签名 = null;
		/** 依据当前卡片列表重建胶囊内容与显隐 */
		const 更新胶囊 = () => {
			const 卡片列表 = 取左栏卡片();
			const 签名 = 卡片列表
				.map(卡片 => `${取卡片图标名(卡片)}\u0000${取卡片标题(卡片)}`)
				.join("\u0001");
			if (签名 === 胶囊签名) return;
			胶囊签名 = 签名;
			// 少于 3 张：隐藏
			if (卡片列表.length < 3) {
				胶囊.classList.add("隐藏");
				胶囊.replaceChildren();
				return;
			}
			const 标题 = 取卡片标题(卡片列表[2]);
			胶囊.ariaLabel = `滚动到${标题 || "第三张卡片"}`;
			胶囊.title = 胶囊.ariaLabel;
			胶囊.replaceChildren(
				...卡片列表.slice(2).map((卡片, 序号) => {
					const 项 = ce("span");
					项.className = "左栏更多卡片-项";
					const 图标名 = 取卡片图标名(卡片);
					if (图标名) {
						const svg = /** @type {SVGSVGElement} */ (
							document.createElementNS(SVG命名空间, "svg")
						);
						svg.dataset.icon = 图标名;
						项.append(svg);
					}
					// 文字仅恰好 3 张时随首项展示；多于 3 张时各项仅图标，竖线由 CSS 相邻伪元素绘制
					if (卡片列表.length === 3 && 序号 === 0 && 标题) {
						const 文字 = ce("span");
						文字.className = "左栏更多卡片-文字";
						文字.textContent = 标题;
						项.append(文字);
					}
					return 项;
				})
			);
			胶囊.classList.remove("隐藏");
			渲染图标({ 要渲染图标的元素: 胶囊.getElementsByTagName("svg") });
		};
		// 只观察子节点增删、不观察 attributes：卡片的追加/重建与 渲染图标 往卡内 svg 补 use
		// 都会触发，而胶囊自身改类名不会；重算推迟到 rAF，天然完成防抖
		let 胶囊待更新 = false;
		new MutationObserver(() => {
			if (胶囊待更新) return;
			胶囊待更新 = true;
			requestAnimationFrame(() => {
				胶囊待更新 = false;
				更新胶囊();
			});
		}).observe(左栏, { childList: true, subtree: true });
		更新胶囊();
	}
	//#endregion

	//#region 备案
	let fuck = gd("fuck");
	if (fuck)
		fuck.innerText = 脏话数组[随机含零自然数(脏话数组.length - 1)] || "\u4f60\u5988";
	//#endregion

	//#region 导航栏、标题高亮

	/** 记录上一次触发样式切换时的滚动位置，作为累计滚动幅度的基准（不在每次滚动时更新） */
	let scrollTop = 0,
		/**
		 * 当前导航栏的显示模式
		 *  - -1：初始状态（尚未判断过）
		 *  -  0：页面位于顶部（显示顶部样式）
		 *  -  1：向下滚动（隐藏导航栏）
		 *  -  2：向上滚动（显示导航栏，但不含顶部样式）
		 */
		状态 = -1;
	let 顶部一定范围不隐藏阈值 = 518;

	/** 触发样式切换所需的最小滚动幅度（px），避免小幅滚动频繁切换导致导航栏抖动 */
	const 滚动阈值 = 25;
	/**
	 * 两次更新之间的最小间隔（毫秒）：高亮只在标题顶端越过判定线时才变化，
	 * 导航栏同样不需要逐帧跟手，故不再逐帧（rAF）更新，改为按最小间隔时间节流
	 */
	const 更新最小间隔 = 100;
	const 类列表 = document.body.classList;

	/**
	 * 首次监听滚动前的延迟时长（毫秒）：首屏（含动态换页重建正文）期间浏览器可能派发滚动事件，
	 * 此时读取 scrollY 会强制同步布局而引发重排，故延迟注册监听器，期间的滚动事件一律忽略
	 */
	const 滚动监听延迟 = 3000;

	/**
	 * 标题高亮判定线所在的视口高度百分比：标题顶端超过该线即视为“已滚过”，
	 * 取最后一个已滚过的标题作为当前阅读位置（可视需要调整）
	 */
	const 滚动高亮视口百分比 = 0.65;
	/** 参与高亮的标题选择器，与 global-nfp.css 中 ::before 的样式规则保持一致 */
	const 标题选择器 = 支持has选择器
		? ":is(h1, h2, h3, h4, h5, h6):not(:has(svg))"
		: "h1, h2, h3, h4, h5, h6";

	// 滚动与鼠标各自维护一个高亮类，互不干扰，因此无需在两者之间做竞争仲裁
	/** 上一次被滚动逻辑高亮的标题 @type {Element | null} */
	let 上次滚动高亮标题 = null;
	/** 上一次被鼠标逻辑高亮的标题 @type {Element | null} */
	let 上次鼠标高亮标题 = null;
	/** 参与高亮的标题元素列表缓存 @type {Element[]} */
	let 标题元素列表 = [];
	/** 各标题顶端在文档中的 Y 坐标缓存，与 标题元素列表 一一对应 @type {number[]} */
	let 标题顶端列表 = [];
	/** 标题缓存（元素列表与其文档坐标）是否仍与正文、布局一致；正文变化或视口尺寸变化后置否 */
	let 标题缓存有效 = false;

	/**
	 * 重新采集正文内参与高亮的标题，并缓存各自的文档坐标
	 * 正文常由其他模块异步写入（如 blog.js 拉取完文章后才替换加载提示），
	 * 换页计数器无法预知这种迟到写入，故由观察正文子节点变化的 MutationObserver 置否
	 * 坐标用 getBoundingClientRect().top + scrollY 求得（offsetTop 相对 offsetParent，跨容器不可靠）；
	 * 统一读完所有坐标再交由调用方改类名，避免逐元素读写交替造成的布局抖动
	 */
	const 重建标题缓存 = () => {
		标题缓存有效 = true;
		const 滚动位置 = scrollY;
		const 匹配到的标题 = Array.from(
			qs("main > .右", true)?.querySelectorAll(标题选择器) || []
		);
		// 不支持 :has() 时选择器退化为纯标签列表，需在 JS 侧剔除含 svg 图标的标题，保证两端集合一致
		标题元素列表 = 支持has选择器
			? 匹配到的标题
			: 匹配到的标题.filter(元素 => !元素.querySelector("svg"));
		标题顶端列表 = 标题元素列表.map(
			标题 => 标题.getBoundingClientRect().top + 滚动位置
		);
		// 不重置 上次滚动高亮标题/上次鼠标高亮标题：正文局部增删时旧高亮节点可能仍在文档中，
		// 保留引用才能让 切换标题高亮 从它身上移除高亮类
	};

	/**
	 * 取「文档坐标判定线」上方最靠下的一个标题，作为当前命中项
	 * 标题在文档中自上而下排列、其文档坐标单调递增，顺序读取即可提前 break；
	 * 比较用的是缓存坐标，循环内不再读取布局，避免每次节流都强制同步布局
	 * @param {number} 文档判定线 判定线在文档中的 Y 坐标
	 * @returns {Element | null}
	 */
	const 查找命中标题 = 文档判定线 => {
		if (!标题缓存有效) 重建标题缓存();
		/** @type {Element | null} */
		let 命中 = null;
		for (let 索引 = 0; 索引 < 标题顶端列表.length; 索引++) {
			if (标题顶端列表[索引] > 文档判定线) break;
			命中 = 标题元素列表[索引];
		}
		return 命中;
	};

	/**
	 * 把某个高亮类从旧目标迁移到新目标，新旧相同时不做任何事
	 * @param {"高亮-滚动" | "高亮-鼠标"} 类名
	 * @param {Element | null} 旧目标
	 * @param {Element | null} 新目标
	 * @returns {Element | null} 新目标
	 */
	const 切换标题高亮 = (类名, 旧目标, 新目标) => {
		if (旧目标 === 新目标) return 新目标;
		旧目标?.classList.remove(类名);
		新目标?.classList.add(类名);
		return 新目标;
	};

	setTimeout(() => {
		const 窗口尺寸变化 = () => {
			标题缓存有效 = false; // 尺寸变化引起回流，标题的文档坐标随之改变，缓存失效
			顶部一定范围不隐藏阈值 =
				(qs("main > .右")?.offsetTop || 0) - 64 || 顶部一定范围不隐藏阈值;
			排队更新();
			// 以 innerWidth 判断是否落入移动端断点：innerWidth 与 css 的 max-width 媒体查询同为「含滚动条」的视口宽度，
			// 二者判定一致，避免在断点附近 JS 认为已进移动端、css 仍按桌面布局渲染
			if (innerWidth > 移动端界面最大宽度) return;
			// 移动端是单栏布局（分界线被隐藏、左右栏各自占满整行），继续挂着宽屏会隐藏左栏并把右栏收窄，故立即退出宽屏
			设置宽屏(false);
		};
		addEventListener("resize", 窗口尺寸变化);

		/** 根据当前滚动位置更新导航栏的显示模式 */
		const 更新导航栏 = () => {
			const 当前滚动位置 = scrollY;

			// 情况一：滚动到页面顶部（scrollTop <= 顶部一定范围不隐藏阈值）且当前状态不是“顶部”
			if (当前滚动位置 <= 顶部一定范围不隐藏阈值) {
				if (状态 !== 0) {
					类列表.add("顶部");
					类列表.remove("隐藏导航栏");
					状态 = 0;
				}
				scrollTop = 0;
			}
			// 情况二：向下滚动且累计幅度超过阈值，状态不是“隐藏导航栏”
			else if (当前滚动位置 - scrollTop > 滚动阈值) {
				if (状态 !== 1) {
					类列表.remove("顶部");
					类列表.add("隐藏导航栏");
					状态 = 1;
				}
				scrollTop = 当前滚动位置;
			}
			// 情况三：向上滚动且累计幅度超过阈值，状态不是“显示导航栏”
			else if (scrollTop - 当前滚动位置 > 滚动阈值) {
				if (状态 !== 2) {
					类列表.remove("顶部", "隐藏导航栏");
					状态 = 2;
				}
				scrollTop = 当前滚动位置;
			}
		};

		/** 高亮判定线上方最后一个标题，作为当前阅读位置 */
		const 更新滚动高亮 = () => {
			// 判定线在文档中的坐标 = 当前滚动位置 + 视口内的判定线，坐标比较由 查找命中标题 用缓存完成
			上次滚动高亮标题 = 切换标题高亮(
				"高亮-滚动",
				上次滚动高亮标题,
				查找命中标题(scrollY + innerHeight * 滚动高亮视口百分比)
			);
		};

		/** 高亮光标上方最近的标题；光标位于所有标题之上时清除高亮 @param {number} 光标Y */
		const 更新鼠标高亮 = 光标Y => {
			// 光标Y 是视口内坐标，加上滚动位置换算成文档坐标再与缓存比较
			// 命中为 null（光标在所有标题之上）时，切换标题高亮 会顺带移除旧目标的高亮
			上次鼠标高亮标题 = 切换标题高亮(
				"高亮-鼠标",
				上次鼠标高亮标题,
				查找命中标题(scrollY + 光标Y)
			);
		};

		/**
		 * 「立即执行 + 尾随合并」的时间节流器：首次调用立即执行，
		 * 间隔内的后续调用只登记一次尾随执行，保证停下后的最终状态也能被应用
		 * @param {() => void} 任务
		 */
		const 创建节流器 = 任务 => {
			/** @type {ReturnType<typeof setTimeout> | null} */
			let 定时器 = null;
			let 上次执行 = Number.NEGATIVE_INFINITY;
			const 执行 = () => {
				上次执行 = performance.now();
				任务();
			};
			return () => {
				if (定时器 !== null) return; // 已有尾随执行在等待，本次触发合并进去即可
				const 剩余 = 更新最小间隔 - (performance.now() - 上次执行);
				if (剩余 <= 0) {
					执行();
					return;
				}
				定时器 = setTimeout(() => {
					定时器 = null;
					执行();
				}, 剩余);
			};
		};

		/** 把导航栏与滚动高亮的更新合并到同一次节流执行中（滚动、正文变化共用） */
		const 排队更新 = 创建节流器(() => {
			更新导航栏();
			更新滚动高亮();
		});
		窗口尺寸变化();
		addEventListener("scroll", 排队更新, { passive: true });

		// 正文内图片等资源加载会改变标题的文档坐标，令缓存的坐标失真，故加载完成后失效缓存并补一次更新。
		// 用捕获阶段监听：资源 load 事件不冒泡，只有捕获阶段的 window 监听器能收到
		addEventListener(
			"load",
			() => {
				标题缓存有效 = false;
				排队更新();
			},
			true
		);

		// 观察正文子节点增删，覆盖换页以外的写入（含其他模块的异步写入与局部追加）；
		// 正文元素自身不随换页替换（动态换页只替换其 innerHTML），故可长期观察，
		// 且只观察子节点、不观察属性，避免高亮类名的增删反过来触发观察器。
		// 配合 ResizeObserver 覆盖不产生子节点增删的高度变化（details 展开/收起、属性/样式变化、
		// 阴影 DOM 内部伸缩、CSS 过渡等）：.右 有 min-height 兜底时由直接子元素（article 等）的尺寸变化补充感知
		const 正文元素 = qs("main > .右", true);
		if (正文元素) {
			const 尺寸观察器 = new ResizeObserver(() => {
				标题缓存有效 = false;
				排队更新();
			});
			const /** @type {Set<Element>} */ 已观察尺寸元素 = new Set([正文元素]);
			尺寸观察器.observe(正文元素);
			const 同步尺寸观察目标 = () => {
				for (const 元素 of 已观察尺寸元素)
					if (元素 !== 正文元素 && !元素.isConnected) {
						尺寸观察器.unobserve(元素);
						已观察尺寸元素.delete(元素);
					}
				for (const 子元素 of 正文元素.children) {
					if (已观察尺寸元素.has(子元素)) continue;
					已观察尺寸元素.add(子元素);
					尺寸观察器.observe(子元素);
				}
			};
			同步尺寸观察目标();
			new MutationObserver(() => {
				标题缓存有效 = false;
				// 正文写入时用户未必会滚动或移动鼠标，这里补一次更新，避免高亮长时间缺席
				排队更新();
				同步尺寸观察目标();
			}).observe(正文元素, { childList: true, subtree: true });
		}

		let 光标Y = 0;
		/** 把鼠标高亮的更新合并到同一次节流执行中（每次读取最新的 光标Y） */
		const 排队鼠标更新 = 创建节流器(() => 更新鼠标高亮(光标Y));
		// 用 pointermove 而非 mousemove：除鼠标外还能覆盖手写笔的悬浮；
		// 过滤 pointerType 排除触摸，触摸拖动不参与高亮（触摸也没有真正的「悬浮」）
		addEventListener(
			"pointermove",
			事件 => {
				if (事件.pointerType !== "mouse" && 事件.pointerType !== "pen") return;
				光标Y = 事件.clientY;
				排队鼠标更新();
			},
			{ passive: true }
		);
	}, 滚动监听延迟);
	//#endregion

	//#region 单击打开图片/双击复制代码
	// 正文（.右）内的图片单击即可在新标签页打开；排除博客列表项与已包裹 <a> 链接的图片，避免与原有跳转冲突
	addEventListener("click", 事件 => {
		if (事件.button !== 0 || 事件.ctrlKey || 事件.metaKey || 事件.shiftKey || 事件.altKey)
			return;
		const 图片 = 事件.target;
		if (!(图片 instanceof HTMLImageElement)) return;
		if (!图片.closest("main .右") || 图片.closest(".博客列表项, a")) return;
		open(图片.src, "_blank");
	});

	addEventListener("dblclick", 事件 => {
		// 复制代码
		const /** @type {HTMLImageElement | undefined} */ t2 =
				// @ts-ignore
				事件.target?.classList.contains("hljs")
				? 事件.target
				: // @ts-ignore
					事件.target?.parentElement.classList.contains("hljs")
					? // @ts-ignore
						事件?.target.parentElement
					: undefined;
		if (t2) {
			t2.classList.add("已复制");
			setTimeout(() => {
				t2?.classList.remove("已复制");
			}, 3000);
			// 仅复制成功才上报；每个页面代次只报首次，且只统计文章页（正文带 data-article-id）
			navigator.clipboard.writeText(t2.innerText).then(
				() => {
					if (已上报复制代码) return;
					const 文章 = t2.closest("[data-article-id]");
					if (!(文章 instanceof HTMLElement)) return;
					const 文章id = 文章.dataset.articleId;
					if (!文章id) return;
					已上报复制代码 = true;
					埋点("copy-code", { articleId: 文章id });
				},
				() => {}
			);
			事件.preventDefault();
		}
	});
	// 每次导航重置「复制代码」的首次标记
	addEventListener("URL发生变化", () => {
		已上报复制代码 = false;
	});
	//#endregion
} catch (e) {
	console.error(e);
}

export {};
