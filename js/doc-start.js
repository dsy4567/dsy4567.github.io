/**
 * @fileoverview 文档开始时执行的代码，负责初始化主题、事件状态等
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
//#endregion

//#region 颜色格式转换
/**
 * 将十六进制颜色拆为 RGB 分量
 * @param {string} hex - 形如 "#66ccff" 的颜色
 * @returns {[number, number, number]} [红, 绿, 蓝]，范围 0-255
 */
function hex转rgb(hex) {
	return [
		parseInt(hex.slice(1, 3), 16),
		parseInt(hex.slice(3, 5), 16),
		parseInt(hex.slice(5, 7), 16),
	];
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

//#region 主题设置读取与缓存
/**
 * 主题设置缓存：把「背景模式、强调色、设计」键合并成一次读取后缓存，
 * 避免刷新主题、控件渲染等路径反复访问同步阻塞的 localStorage。
 * 本标签页写入或跨标签页变更（storage 事件）时用 更新主题设置缓存 同步。
 * @type {{背景模式: "自动" | "浅色" | "深色", 强调色: string, 设计: "新" | "旧"} | null}
 */
let 主题设置缓存 = null;
/**
 * 批量读取主题相关设置，命中缓存时不再访问 localStorage
 * @returns {{背景模式: "自动" | "浅色" | "深色", 强调色: string, 设计: "新" | "旧"}}
 */
function 读取主题设置() {
	if (主题设置缓存) return 主题设置缓存;
	const 模式 = localStorage.getItem("主题背景"),
		颜色 = localStorage.getItem("强调色"),
		设计 = localStorage.getItem("设计");
	return (主题设置缓存 = {
		背景模式: 模式 === "浅色" || 模式 === "深色" ? 模式 : "自动",
		强调色: 颜色 || 默认强调色,
		设计: 设计 === "旧" ? "旧" : "新",
	});
}
/**
 * 就地更新主题设置缓存中的一项，供本标签页写入与跨标签页变更后同步，
 * 使刷新主题无需回读 localStorage
 * @param {"主题背景" | "强调色" | "设计"} 键 - localStorage 键名
 * @param {string | null} 值 - storage 事件被删除时为 null
 */
function 更新主题设置缓存(键, 值) {
	const 设置 = 读取主题设置();
	if (键 === "主题背景") 设置.背景模式 = 值 === "浅色" || 值 === "深色" ? 值 : "自动";
	else if (键 === "强调色") 设置.强调色 = 值 || 默认强调色;
	else if (键 === "设计") 设置.设计 = 值 === "旧" ? "旧" : "新";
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
//#endregion

//#region 主题应用
/**
 * 旧设计下需从根元素行内样式中移除的主题变量。
 * 这些变量在新设计里由 JS 派生，旧设计的样式表 `:root.旧设计` 覆盖层有其自己的取值，
 * 行内样式优先级更高会压过覆盖层，故必须移除；强调色相关变量仍保留行内值
 */
const 旧设计移除的行内变量名 = [
	"--accent-text-color",
	"--box-shadow-color",
	"--bg-color",
	"--bg-color-translucent",
	"--nav-bg",
	"--overlay-soft",
	"--overlay",
	"--overlay-strong",
];
/**
 * 系统是否启用了强制配色（如 Windows 高对比度）。此时颜色由系统接管，
 * 主题固定等同「自动」，只跟随系统深浅色，且界面隐藏主题切换入口
 * @returns {boolean}
 */
function 系统强制配色() {
	return matchMedia("(forced-colors: active)").matches;
}
/**
 * 判断当前生效的背景是否为深色（自动模式跟随系统偏好）
 * @returns {boolean}
 */
function 当前是否深色() {
	// 强制配色下忽略用户设置，固定按「自动」处理（不覆写 localStorage，关闭后恢复原设置）
	const 模式 = 系统强制配色() ? "自动" : 读取背景模式();
	if (模式 === "深色") return true;
	if (模式 === "浅色") return false;
	return matchMedia("(prefers-color-scheme: dark)").matches;
}
/**
 * 按背景深浅对强调色做方向调整（浅色背景上加深、深色背景上提亮），
 * 连同衍生色一起写入 CSS 变量
 * @param {string} hex - 强调色原色，如 "#66ccff"
 */
function 写入强调色变量(hex, 深 = 当前是否深色()) {
	const 底色hex = 深 ? 底色hex_深 : 底色hex_浅;
	// 主色用作链接/图标等前景文字
	const 主色 = 调整亮度以满足对比度(hex, 底色hex, 4.5);
	const 根 = document.documentElement.style;

	// 旧设计：背景与叠层等由样式表覆盖层提供，移除对应行内值；强调色仍保留行内值，延续用户的强调色设置
	if (读取设计() === "旧") {
		for (const 变量名 of 旧设计移除的行内变量名) 根.removeProperty(变量名);
		根.setProperty("--accent-color", 主色);
		根.setProperty("--accent-color-transparent", 附加透明度(hex, 强调色透明度));
		根.setProperty("--accent-color-opacity", `${强调色透明度}`);
		根.setProperty("--link-color", 主色);
		// 移动端地址栏跟随旧设计的固定底色
		document.getElementById("主题色")?.setAttribute("content", 底色hex);
		return;
	}

	/* 叠加透明度按深浅色分开：浅色主题的底色和强调色都亮，需要更大的透明度才有区分度，
	   深色相反。三档叠在 --surface-1 上分别约 1.15 / 1.35 / 1.9 的对比度 */
	const 背景透明度 = 深 ? 0.05 : 0.1;
	const 导航背景透明度 = 0.1;
	const 叠层透明度 = 深 ? [0.07, 0.28, 0.35] : [0.07, 0.22, 0.44];

	根.setProperty("--accent-color", 主色);
	// 原色低透明度，用作高亮底色（保持原色不变，因为透明度会降低对比度要求）
	根.setProperty("--accent-color-transparent", 附加透明度(hex, 强调色透明度));
	// 配合 opacity + --accent-color 绘制透明色（如伪元素底色）
	根.setProperty("--accent-color-opacity", `${强调色透明度}`);
	// 强调色背景上的文字色：纯黑、纯白中取对比度更高的一个
	根.setProperty(
		"--accent-text-color",
		对比度("#000000", 主色) > 对比度("#ffffff", 主色) ? "#000" : "#fff"
	);
	根.setProperty("--link-color", 主色);

	// 背景色背后只有画布，故预先叠加成不透明色
	const 背景色 = 叠加色(hex, 底色hex, 背景透明度);
	根.setProperty("--bg-color", 背景色);
	根.setProperty("--bg-color-translucent", 底色hex + "e6");
	// 导航栏背景叠在背景色上且需要 backdrop-filter，须保留透明通道
	根.setProperty("--nav-bg", 附加透明度(hex, 导航背景透明度));
	/* 叠层用主色而非原色：浅色主题下原色叠白底的对比度天花板只有 1.8，做不出「强」档。
	   先取带透明度的叠层色，再与背景色叠加成不透明等价色，避免同一色在不同底色上偏色 */
	const 叠层色 = 叠层透明度.map(透明度 => 叠加色(主色, 背景色, 透明度));
	根.setProperty("--overlay-soft", 叠层色[0]);
	根.setProperty("--overlay", 叠层色[1]);
	根.setProperty("--overlay-strong", 叠层色[2]);
	// 浅色阴影用未经对比度处理的强调色原色；深色移除行内值，交回样式表的 #000
	if (深) 根.removeProperty("--box-shadow-color");
	else 根.setProperty("--box-shadow-color", hex);
	// 移动端地址栏跟随实际背景色，避免与页面出现色差
	document.getElementById("主题色")?.setAttribute("content", 背景色);
}
/**
 * 依据 localStorage 重算背景类、meta 主题色和强调色变量
 */
function 刷新主题() {
	console.time("刷新主题");
	const 深 = 当前是否深色();
	// 自动模式也解析为具体类，保证 hljs 等只认类的地方能跟随
	document.documentElement.classList.toggle("深色", 深);
	document.documentElement.classList.toggle("浅色", !深);
	// meta 主题色在写入强调色变量里随背景色一起更新
	写入强调色变量(读取强调色(), 深);
	console.timeEnd("刷新主题");
}
/**
 * 把设计风格同步为根元素的类名，供样式表启用旧设计覆盖层
 * @param {"新" | "旧"} [设计] - 默认读取当前设置
 */
function 应用设计类(设计 = 读取设计()) {
	document.documentElement.classList.toggle("旧设计", 设计 === "旧");
}
//#endregion

//#region 初始化
// 尽早应用主题与设计风格，避免加载闪烁
刷新主题();
应用设计类();
// 强制配色开启/关闭时立即重算主题（开启即等同切到「自动」）
matchMedia("(forced-colors: active)").addEventListener("change", 刷新主题);

let DOMContentLoaded = false,
	loaded = false;
addEventListener("load", () => {
	loaded = true;
});
document.addEventListener("DOMContentLoaded", () => {
	DOMContentLoaded = true;
});
//#endregion
