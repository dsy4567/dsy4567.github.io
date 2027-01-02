/**
 * @fileoverview 主题模块：计算主题颜色并持久化为预计算快照、应用主题变量、读写主题设置、跟随系统与跨标签页变更，以及渲染主题切换控件
 * 首屏着色由 js/doc-start.js 直接读取本模块写入的快照完成；本模块在「关键任务完成」之后才加载，只负责运行期切换
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

//#region 常量
/** 默认强调色（天依蓝） */
const 默认强调色 = "#66ccff";
/**
 * 强调色透明底的不透明度：配合 opacity + --accent-color 绘制透明色，
 * 同时折算为十六进制 alpha，供无法使用 opacity 的边框、渐变、阴影等场景使用
 */
const 强调色透明度 = 0.18;
/** 实验前的背景色：作为所有半透明色的叠加基准，也是背景色的实际底色 */
const 底色hex_深 = "#18171c",
	底色hex_浅 = "#f7f7f7";
/** 全部可能被写入行内样式的主题变量名：写入前先清空，避免切换设计、深浅或回到默认设置后残留上一次的值 */
const 全部主题变量名 = [
	"--accent-color",
	"--accent-color-transparent",
	"--accent-color-opacity",
	"--accent-text-color",
	"--box-shadow-color",
	"--link-color",
	"--bg-color",
	"--bg-color-translucent",
	"--nav-bg",
	"--overlay-soft",
	"--overlay",
	"--overlay-strong",
];
//#endregion

//#region 颜色格式转换
/**
 * 将十六进制颜色拆为 RGB 分量
 * @param {string} hex - 形如 "#66ccff" 的颜色
 * @returns {[number, number, number]} [红, 绿, 蓝]，范围 0-255
 */
function hex转rgb(hex) {
	return /** @type {[number, number, number]} */ (
		[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
	);
}
/**
 * 将 RGB 颜色转换为 HSL 颜色
 * @param {number} 红 - 红色分量，范围 0-255
 * @param {number} 绿 - 绿色分量，范围 0-255
 * @param {number} 蓝 - 蓝色分量，范围 0-255
 * @returns {[number, number, number]} [色相(0-1), 饱和度(0-1), 亮度(0-1)]
 */
function rgb转hsl(红, 绿, 蓝) {
	红 /= 255;
	绿 /= 255;
	蓝 /= 255;

	const 最大 = Math.max(红, 绿, 蓝);
	const 最小 = Math.min(红, 绿, 蓝);
	const 亮度 = (最大 + 最小) / 2;
	const 差值 = 最大 - 最小;

	// 非彩色：灰、白、黑
	if (差值 === 0) return [0, 0, 亮度];

	const 饱和度 = 亮度 > 0.5 ? 差值 / (2 - 最大 - 最小) : 差值 / (最大 + 最小);

	let 色相;
	if (最大 === 红) 色相 = (绿 - 蓝) / 差值 + (绿 < 蓝 ? 6 : 0);
	else if (最大 === 绿) 色相 = (蓝 - 红) / 差值 + 2;
	else 色相 = (红 - 绿) / 差值 + 4;

	色相 /= 6;

	return [色相, 饱和度, 亮度];
}
/**
 * 将 HSL 颜色转换为十六进制颜色
 * @param {number} 色相 - 0-1
 * @param {number} 饱和度 - 0-1
 * @param {number} 亮度 - 0-1
 * @returns {string} 形如 "#66ccff" 的颜色
 */
function hsl转hex(色相, 饱和度, 亮度) {
	const 分量 = (/** @type {number} */ n) => {
		const k = (n + 色相 * 12) % 12;
		const a = 饱和度 * Math.min(亮度, 1 - 亮度);
		return Math.round((亮度 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255)
			.toString(16)
			.padStart(2, "0");
	};
	return "#" + 分量(0) + 分量(8) + 分量(4);
}
//#endregion

//#region 对比度计算
/**
 * 将 hex 颜色转换为 WCAG 相对亮度（0~1）
 * @param {string} hex - 形如 "#66ccff"
 * @returns {number} 相对亮度
 */
function 相对亮度(hex) {
	const [r, g, b] = hex转rgb(hex).map(v => {
		v /= 255;
		return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/**
 * 计算两个颜色之间的 WCAG 对比度（1~21）
 * @param {string} 颜色1
 * @param {string} 颜色2
 * @returns {number} 对比度
 */
function 对比度(颜色1, 颜色2) {
	const L1 = 相对亮度(颜色1);
	const L2 = 相对亮度(颜色2);
	const 亮 = Math.max(L1, L2);
	const 暗 = Math.min(L1, L2);
	return (亮 + 0.05) / (暗 + 0.05);
}
/**
 * 保持色相和饱和度不变，调整亮度使前景色与背景色达到目标对比度。
 * 若原始颜色已满足对比度，则原样返回；否则沿正确方向微调，直至刚好达标。
 * @param {string} 前景hex - 原始强调色
 * @param {string} 背景hex - 背景色
 * @param {number} 目标对比度 - 默认 4.5（WCAG AA 文字）
 * @returns {string} 调整后的 hex
 */
function 调整亮度以满足对比度(前景hex, 背景hex, 目标对比度 = 4.5) {
	const [h, s, l原始] = rgb转hsl(...hex转rgb(前景hex));

	// 当前对比度
	const 当前对比度 = 对比度(前景hex, 背景hex);
	if (当前对比度 >= 目标对比度) return 前景hex;

	// 背景亮度决定调整方向：亮背景需变暗，暗背景需变亮
	const 背景相对亮度 = 相对亮度(背景hex);
	const 需要变暗 = 背景相对亮度 > 0.5; // 浅色背景

	// 二分查找临界亮度（在保证对比度达标的前提下，最小化与原亮度的差异）
	let 低 = 需要变暗 ? 0 : l原始;
	let 高 = 需要变暗 ? l原始 : 1;

	for (let i = 0; i < 20; i++) {
		const 中 = (低 + 高) / 2;
		const 候选hex = hsl转hex(h, s, 中);
		const 候选对比度 = 对比度(候选hex, 背景hex);
		if (候选对比度 >= 目标对比度)
			if (需要变暗)
				低 = 中; // 达标，尝试更接近原始亮度
			else 高 = 中;
		else if (需要变暗)
			高 = 中; // 未达标，需要更极端的亮度
		else 低 = 中;
	}

	// 取满足条件且最接近原始亮度的值（取高侧或低侧边界）
	const 最终亮度 = 需要变暗 ? 低 : 高;
	return hsl转hex(h, s, 最终亮度);
}
//#endregion

//#region 颜色叠加与透明度
/**
 * 把带透明通道的前景色叠加到不透明背景色上，得到不透明的等价色。
 * 用于 `--bg-color` 这类背后只有画布、必须给出确定颜色的场景：
 * 半透明色的观感取决于画布底色，而画布底色各浏览器不一致，无法稳定。
 * @param {string} 前景hex - 形如 "#66ccff"
 * @param {string} 背景hex - 形如 "#f7f7f7"
 * @param {number} 透明度 - 0~1
 * @returns {string} 形如 "#e8f3f8" 的不透明颜色
 */
function 叠加色(前景hex, 背景hex, 透明度) {
	const 前景 = hex转rgb(前景hex),
		背景 = hex转rgb(背景hex);
	return (
		"#" +
		前景
			.map((值, 序号) =>
				Math.round(值 * 透明度 + 背景[序号] * (1 - 透明度))
					.toString(16)
					.padStart(2, "0")
			)
			.join("")
	);
}
/**
 * 给不透明 hex 附加 8 位 hex 的 alpha 后缀，得到带透明通道的颜色
 * @param {string} hex - 形如 "#66ccff"
 * @param {number} 透明度 - 0~1
 * @returns {string} 形如 "#66ccff2e"
 */
function 附加透明度(hex, 透明度) {
	return (
		hex +
		Math.round(透明度 * 255)
			.toString(16)
			.padStart(2, "0")
	);
}
//#endregion

//#region 主题设置读写
/**
 * 主题设置缓存：把「背景模式、强调色、设计」合并成一次读取后缓存，
 * 避免刷新主题、控件渲染等路径反复访问同步阻塞的 localStorage。
 * 本标签页写入或跨标签页变更（storage 事件）时失效缓存，由 读取主题设置 重新解析快照。
 * @type {主题快照["设置"] | null}
 */
let 主题设置缓存 = null;
/**
 * 读取主题设置（命中缓存时不再访问 localStorage）；快照不存在、损坏或版本不符时回到默认设置
 * @returns {主题快照["设置"]}
 */
function 读取主题设置() {
	if (主题设置缓存) return 主题设置缓存;
	/** @type {主题快照 | null} */
	let 快照 = null;
	try {
		快照 = JSON.parse(localStorage.getItem(主题快照键) || "null");
	} catch (e) {
		console.error(e);
	}
	// 版本不符的快照视为无设置，与 doc-start.js 的判定保持一致
	if (快照?.版本 !== 主题快照版本) 快照 = null;
	const 设置 = 快照?.设置,
		模式 = 设置?.背景模式;
	return (主题设置缓存 = {
		背景模式: 模式 === "浅色" || 模式 === "深色" ? 模式 : "自动",
		强调色: 设置?.强调色 || 默认强调色,
		设计: 设置?.设计 === "旧" ? "旧" : "新",
	});
}
/**
 * 读取背景模式设置
 * @returns {"自动" | "浅色" | "深色"}
 */
function 读取背景模式() {
	return 读取主题设置().背景模式;
}
/**
 * 读取强调色设置
 * @returns {string} 强调色的 hex 值，如 "#66ccff"
 */
function 读取强调色() {
	return 读取主题设置().强调色;
}
/**
 * 读取设计风格设置
 * @returns {"新" | "旧"}
 */
function 读取设计() {
	return 读取主题设置().设计;
}
/**
 * 判断设置是否全为默认值：是则首屏直接沿用 css/global-fp.css 的默认值，不写行内变量
 * @param {主题快照["设置"]} 设置
 * @returns {boolean}
 */
function 是否默认主题设置(设置) {
	return (
		设置.背景模式 === "自动" &&
		设置.强调色.toLowerCase() === 默认强调色 &&
		设置.设计 === "新"
	);
}
//#endregion

//#region 主题变量计算、应用与快照
/**
 * 计算某组设置在某深浅下的全部主题变量与 meta 主题色。
 * 结果既用于运行期写入，也作为预计算快照持久化，供 js/doc-start.js 首屏直接应用
 * @param {string} hex - 强调色原色
 * @param {boolean} 深 - 是否深色
 * @param {"新" | "旧"} 设计 - 设计风格
 * @returns {主题颜色结果}
 */
function 计算主题变量(hex, 深, 设计) {
	const 底色hex = 深 ? 底色hex_深 : 底色hex_浅;
	// 主色用作链接/图标等前景文字
	const 主色 = 调整亮度以满足对比度(hex, 底色hex, 4.5);

	// 旧设计：背景与叠层等由样式表覆盖层提供，只写强调色相关变量，延续用户的强调色设置
	if (设计 === "旧")
		return {
			主题色: 底色hex,
			变量: {
				"--accent-color": 主色,
				"--accent-color-transparent": 附加透明度(hex, 强调色透明度),
				"--accent-color-opacity": `${强调色透明度}`,
				"--link-color": 主色,
			},
		};

	/* 叠加透明度按深浅色分开：浅色主题的底色和强调色都亮，需要更大的透明度才有区分度，
	   深色相反。三档叠在 --surface-1 上分别约 1.15 / 1.35 / 1.9 的对比度 */
	const 背景透明度 = 深 ? 0.05 : 0.1;
	const 导航背景透明度 = 0.1;
	const 叠层透明度 = 深 ? [0.07, 0.28, 0.35] : [0.07, 0.22, 0.44];

	// 背景色背后只有画布，故预先叠加成不透明色
	const 背景色 = 叠加色(hex, 底色hex, 背景透明度);
	/* 叠层用主色而非原色：浅色主题下原色叠白底的对比度天花板只有 1.8，做不出「强」档。
	   先取带透明度的叠层色，再与背景色叠加成不透明等价色，避免同一色在不同底色上偏色 */
	const 叠层色 = 叠层透明度.map(透明度 => 叠加色(主色, 背景色, 透明度));

	/** @type {Record<string, string>} */
	const 变量 = {
		"--accent-color": 主色,
		// 原色低透明度，用作高亮底色（保持原色不变，因为透明度会降低对比度要求）
		"--accent-color-transparent": 附加透明度(hex, 强调色透明度),
		// 配合 opacity + --accent-color 绘制透明色（如伪元素底色）
		"--accent-color-opacity": `${强调色透明度}`,
		// 强调色背景上的文字色：纯黑、纯白中取对比度更高的一个
		"--accent-text-color":
			对比度("#000000", 主色) > 对比度("#ffffff", 主色) ? "#000" : "#fff",
		"--link-color": 主色,
		"--bg-color": 背景色,
		"--bg-color-translucent": 底色hex + "e6",
		// 导航栏背景叠在背景色上且需要 backdrop-filter，须保留透明通道
		"--nav-bg": 附加透明度(hex, 导航背景透明度),
		"--overlay-soft": 叠层色[0],
		"--overlay": 叠层色[1],
		"--overlay-strong": 叠层色[2],
	};
	// 浅色阴影用未经对比度处理的强调色原色；深色不写行内值，交回样式表的 #000
	if (!深) 变量["--box-shadow-color"] = hex;
	return { 主题色: 背景色, 变量 };
}
/**
 * 把设置与预计算的颜色写入 localStorage 快照，供 js/doc-start.js 首屏直接应用；
 * 设置全为默认时删除快照，首屏直接沿用 css/global-fp.css 的默认值
 * @param {主题快照["设置"]} 设置
 */
function 写入主题快照(设置) {
	if (是否默认主题设置(设置)) {
		localStorage.removeItem(主题快照键);
		return;
	}
	/** @type {主题快照} */
	const 快照 = {
		版本: 主题快照版本,
		设置,
		浅: 计算主题变量(设置.强调色, false, 设置.设计),
		深: 计算主题变量(设置.强调色, true, 设置.设计),
	};
	localStorage.setItem(主题快照键, JSON.stringify(快照));
}
/**
 * 依据当前设置重算并应用根元素类名、行内主题变量与 meta 主题色，同时更新预计算快照
 */
function 刷新主题() {
	console.time("刷新主题");
	const 设置 = 读取主题设置(),
		深 = 当前是否深色(设置.背景模式),
		根元素 = document.documentElement,
		根样式 = 根元素.style;
	// 自动模式也解析为具体类，保证 hljs 等只认类的地方能跟随
	根元素.classList.toggle("深色", 深);
	根元素.classList.toggle("浅色", !深);
	根元素.classList.toggle("旧设计", 设置.设计 === "旧");

	// 默认设置不写行内变量，直接沿用 css/global-fp.css 的默认值（与 doc-start 无快照时的行为一致）
	const 结果 = 是否默认主题设置(设置)
		? null
		: 计算主题变量(设置.强调色, 深, 设置.设计);
	// 先清空全部变量，避免切换设计、深浅或回到默认设置后残留上一次的行内值
	for (const 变量名 of 全部主题变量名) 根样式.removeProperty(变量名);
	let 主题色 = 默认主题色[深 ? "深" : "浅"];
	if (结果) {
		for (const [变量名, 值] of Object.entries(结果.变量)) 根样式.setProperty(变量名, 值);
		主题色 = 结果.主题色;
	}
	// 移动端地址栏跟随实际背景色，避免与页面出现色差
	document.getElementById("主题色")?.setAttribute("content", 主题色);

	try {
		写入主题快照(设置);
	} catch (e) {
		console.error(e);
	}
	console.timeEnd("刷新主题");
}
//#endregion

//#region 主题设置应用
/** 本页或跨标签页变更设置后同步控件状态；控件尚未渲染时为空操作 */
let 同步控件状态 = () => {};
/**
 * 修改一项或多项主题设置并立即应用
 * @param {Partial<主题快照["设置"]>} 变更
 */
function 更新主题设置(变更) {
	Object.assign(读取主题设置(), 变更);
	刷新主题();
	同步控件状态();
}
/**
 * 切换背景模式并持久化
 * @param {"自动" | "浅色" | "深色"} 模式
 */
function 应用背景模式(模式) {
	更新主题设置({ 背景模式: 模式 });
}
/**
 * 设置强调色并持久化
 * @param {string} hex - 强调色，如 "#66ccff"
 */
function 应用强调色(hex) {
	更新主题设置({ 强调色: hex });
}
/**
 * 切换设计风格并持久化
 * @param {"新" | "旧"} 设计
 */
function 应用设计(设计) {
	更新主题设置({ 设计 });
}
//#endregion

//#region 主题控件
/** 切换背景模式时临时插入的过渡样式：10 秒内没有再次切换就移除，避免长期开启过渡引入意外动画 */
const 主题过渡样式文本 =
	"html,body,div,section,article,nav,main > .右::before,main > .右::after{transition:var(--transition) background-color}";
/** @type {HTMLStyleElement | null} */
let 主题过渡样式元素 = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let 主题过渡移除定时器;
/**
 * 启用 background-color 过渡并重置「10 秒后移除」的计时器，供切换背景模式前调用
 */
function 启用主题过渡() {
	if (!主题过渡样式元素) {
		主题过渡样式元素 = ce("style");
		主题过渡样式元素.textContent = 主题过渡样式文本;
		document.head.append(主题过渡样式元素);
		// 强制一次样式计算，确保紧接着的主题切换能命中过渡，而不是瞬间变色
		void getComputedStyle(document.documentElement).transition;
	}
	clearTimeout(主题过渡移除定时器);
	主题过渡移除定时器 = setTimeout(() => {
		主题过渡样式元素?.remove();
		主题过渡样式元素 = null;
	}, 7000);
}
fetch("/json/theme.json")
	.then(
		res =>
			new Promise((resolve, reject) => {
				延迟执行("关键任务完成", () => resolve(res.json()), 3);
			})
	)
	.then(
		/** @type {Record<string, string>} */ 主题表 => {
			const 控件容器 = gd("主题控件", true),
				主题容器 = gd("所有主题", true);
			if (!控件容器 || !主题容器) return;

			const f = () => {
				//#region 第一行：背景模式切换、新设计开关
				/** @type {HTMLButtonElement} */
				let 模式按钮 = ce("button");
				模式按钮.id = "背景模式";
				模式按钮.className = "侧边按钮容器-更多选项-按钮";
				const 更新模式按钮 = () => {
					const 模式 = 读取背景模式();
					模式按钮.title = "背景: " + 模式 + (模式 === "自动" ? "（跟随系统）" : "");
				};
				模式按钮.onclick = () => {
					// 自动 → 浅色 → 深色 循环
					const 列表 = /** @type {("自动" | "浅色" | "深色")[]} */ ([
						"自动",
						"浅色",
						"深色",
					]);
					const 下一个 = 列表[(列表.indexOf(读取背景模式()) + 1) % 列表.length];
					启用主题过渡();
					应用背景模式(下一个);
					提示("背景模式: " + 下一个);
					// 连续切换只报最终停留的模式；值用英文，便于后台按固定枚举筛选
					延迟埋点("背景模式", "theme-mode-change", {
						mode: 下一个 === "自动" ? "auto" : 下一个 === "浅色" ? "light" : "dark",
					});
				};
				更新模式按钮();
				控件容器.append(模式按钮);

				/** @type {HTMLButtonElement} */
				let 新设计开关按钮 = ce("button");
				新设计开关按钮.type = "button";
				新设计开关按钮.className = "侧边按钮容器-更多选项-按钮";
				新设计开关按钮.setAttribute("role", "checkbox");
				新设计开关按钮.innerHTML = "<svg class='特小尺寸' data-icon='新设计'></svg>";
				/** 把当前设计风格同步到按钮的可访问状态、激活样式与 title */
				const 同步新设计开关外观 = () => {
					const 新设计开启 = 读取设计() === "新";
					新设计开关按钮.setAttribute("aria-checked", "" + 新设计开启);
					新设计开关按钮.classList.toggle("激活", 新设计开启);
					新设计开关按钮.title = "新设计开关: " + (新设计开启 ? "开" : "关");
				};
				同步新设计开关外观();
				新设计开关按钮.onclick = () => {
					const 下一个设计 = 读取设计() === "新" ? "旧" : "新";
					应用设计(下一个设计);
					提示("设计风格: " + (下一个设计 === "新" ? "新设计" : "旧设计"));
					延迟埋点("设计风格", "design-change", {
						design: 下一个设计 === "新" ? "new" : "old",
					});
				};
				控件容器.append(新设计开关按钮);
				//#endregion

				//#region 下方：预设强调色色板、自定义强调色调色盘
				/** @type {HTMLButtonElement[]} */
				let 待添加元素 = [];
				Object.entries(主题表).forEach(([名字, hex]) => {
					/** @type {HTMLButtonElement} */
					let btn = ce("button");
					btn.dataset.hex = hex;
					btn.style.backgroundColor = hex;
					btn.title = "强调色: " + 名字;
					btn.setAttribute("role", "radio");
					btn.setAttribute("aria-checked", "false");
					btn.className = "切换主题-所有主题-切换强调色 侧边按钮容器-更多选项-按钮";
					btn.onclick = () => {
						应用强调色(hex);
						提示("已切换强调色: " + 名字);
						延迟埋点("强调色", "accent-color-change", { color: hex, preset: 名字 });
					};
					待添加元素.push(btn);
				});

				/** @type {HTMLButtonElement} */
				let 调色盘按钮 = ce("button");
				调色盘按钮.className = "切换主题-所有主题-切换强调色 侧边按钮容器-更多选项-按钮";
				调色盘按钮.title = "自定义强调色";
				调色盘按钮.setAttribute("role", "radio");
				调色盘按钮.setAttribute("aria-checked", "false");
				调色盘按钮.innerHTML =
					"<svg class='特小尺寸' data-icon='调色盘'></svg><input aria-label='自定义强调色调色盘' style='opacity:0;pointer-events:none;position:absolute;top:0;width:0;height:0' tabindex='-1' id='自定义强调色' type='color' />";
				调色盘按钮.onclick = () => {
					let 输入 = /** @type {HTMLInputElement} */ (gd("自定义强调色", true));
					if (!输入) return;
					输入.value = 读取强调色().toLowerCase();
					输入.click();
					输入.onchange = () => {
						应用强调色(输入.value);
						提示("已切换自定义强调色");
						延迟埋点("强调色", "accent-color-change", {
							color: 输入.value,
							preset: "",
						});
					};
				};
				待添加元素.push(调色盘按钮);

				/** 根据当前强调色高亮对应色板，为自定义色时高亮调色盘 */
				const 同步选中态 = () => {
					const 当前 = 读取强调色().toLowerCase();
					let 命中预设 = false;
					主题容器.querySelectorAll("button").forEach(元素 => {
						if (!元素.dataset.hex) return; // 跳过调色盘按钮，它由下方单独设置
						const 命中 = 元素.dataset.hex === 当前;
						元素.setAttribute("aria-checked", "" + 命中);
						if (命中) 命中预设 = true;
					});
					调色盘按钮.setAttribute("aria-checked", "" + !命中预设);
				};
				主题容器.append(...待添加元素);
				同步选中态();
				//#endregion

				// 本页或跨标签页变更设置后同步三个控件的状态
				同步控件状态 = () => {
					更新模式按钮();
					同步新设计开关外观();
					同步选中态();
				};

				// 渲染图标();
				// 此前指定元素渲染报“没有父节点”，根因是多个“渲染图标”调用并发时，
				// 异步分批处理会处理到已被替换而脱离文档的元素，现已在“渲染图标”内跳过
				渲染图标({
					要渲染图标的元素: [
						...新设计开关按钮.getElementsByTagName("svg"),
						...调色盘按钮.getElementsByTagName("svg"),
					],
				});
			};
			// 首次鼠标移动或首次按键时渲染一次主题控件：
			// 键盘用户不会产生 mousemove，需额外用一次性全局按键监听兜底
			let 已渲染主题控件 = false;
			const 渲染主题控件 = () => {
				if (已渲染主题控件) return;
				已渲染主题控件 = true;
				f();
			};
			gd("切换主题", true)?.addEventListener("mousemove", 渲染主题控件, { once: true });
			document.addEventListener("keydown", 渲染主题控件, { once: true });
			// 展开容器的可访问名与展开/收起播报由 interactions.js 的 设置展开容器可访问名 统一维护
		}
	)
	.catch(e => console.error(e));
//#endregion

//#region 初始化与监听
// 立即按当前设置应用一次：修正本模块加载前（跨标签页变更、快照版本升级后缺失等）可能已过期的一次渲染
刷新主题();
// 自动模式下跟随系统深浅色变化
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => 刷新主题());
// 跨标签页同步主题设置：失效缓存后按最新快照重算
addEventListener("storage", 事件 => {
	if (事件.key !== 主题快照键) return;
	主题设置缓存 = null;
	刷新主题();
	同步控件状态();
});
//#endregion

_global["theme.js"] = () => ({
	刷新主题,
	读取主题设置,
	应用背景模式,
	应用强调色,
	应用设计,
});

export {};
