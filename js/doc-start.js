/**
 * @fileoverview 文档开始时执行的代码，负责依据预计算的主题快照初始化主题、事件状态等
 * 这里只读取 js/main/theme.js 提前算好的颜色，不做任何颜色计算，以尽量减小首屏阻塞脚本体积
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

//#region 常量
/**
 * 主题快照的 localStorage 键：由 js/main/theme.js 计算并写入，仅在用户手动改过主题时存在；
 * 不存在或版本不符时首屏直接沿用 css/global-fp.css 的默认值
 */
const 主题快照键 = "主题";
/** 主题快照版本：颜色变量集或算法变更时递增，旧版本快照直接忽略（按默认主题渲染） */
const 主题快照版本 = 1;
/** 默认主题色（未手动设置主题时）：须与 css/global-fp.css 的 --bg-color 默认值一致 */
const 默认主题色 = { 浅: "#e9f3f8", 深: "#1c2027" };
//#endregion

//#region 主题初始化
/**
 * 读取主题快照；不存在、损坏或版本不符时返回 null
 * @returns {主题快照 | null}
 */
function 读取主题快照() {
	try {
		const 原始 = localStorage.getItem(主题快照键);
		if (!原始) return null;
		/** @type {any} */
		const 解析 = JSON.parse(原始);
		if (
			解析?.版本 !== 主题快照版本 ||
			typeof 解析.设置?.背景模式 !== "string" ||
			typeof 解析.浅?.变量 !== "object" ||
			typeof 解析.深?.变量 !== "object"
		)
			return null;
		return 解析;
	} catch (e) {
		console.error(e);
		return null;
	}
}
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
 * @param {"自动" | "浅色" | "深色"} [背景模式="自动"] - 背景模式设置，缺省按自动处理
 * @returns {boolean}
 */
function 当前是否深色(背景模式 = "自动") {
	// 强制配色下忽略用户设置，固定按「自动」处理（不覆写 localStorage，关闭后恢复原设置）
	const 模式 = 系统强制配色() ? "自动" : 背景模式;
	if (模式 === "深色") return true;
	if (模式 === "浅色") return false;
	return matchMedia("(prefers-color-scheme: dark)").matches;
}
/**
 * 按主题快照（无快照则按默认主题）切换根元素类名，并写入行内主题变量与 meta 主题色。
 * 每次都重新读取快照：运行期设置变更由 js/main/theme.js 写入 localStorage，这里不持有过期副本
 */
function 应用主题快照() {
	const 快照 = 读取主题快照(),
		深 = 当前是否深色(快照?.设置.背景模式),
		根元素 = document.documentElement,
		根样式 = 根元素.style;
	// 自动模式也解析为具体类，保证 hljs 等只认类的地方能跟随
	根元素.classList.toggle("深色", 深);
	根元素.classList.toggle("浅色", !深);
	根元素.classList.toggle("旧设计", 快照?.设置.设计 === "旧");

	let 主题色 = 默认主题色[深 ? "深" : "浅"];
	if (快照) {
		const 选中 = 深 ? 快照.深 : 快照.浅;
		// 先清空浅/深两套快照出现过的全部变量，避免残留上一次的行内值（如深色不写 --box-shadow-color）
		for (const 变量名 of new Set([
			...Object.keys(快照.浅.变量),
			...Object.keys(快照.深.变量),
		]))
			根样式.removeProperty(变量名);
		for (const [变量名, 值] of Object.entries(选中.变量)) 根样式.setProperty(变量名, 值);
		主题色 = 选中.主题色;
	}
	// 移动端地址栏跟随实际背景色，避免与页面出现色差
	document.getElementById("主题色")?.setAttribute("content", 主题色);
}
//#endregion

//#region 初始化
// 尽早应用主题，避免加载闪烁
应用主题快照();
// 强制配色开启/关闭时立即重算主题（开启即等同切到「自动」）
matchMedia("(forced-colors: active)").addEventListener("change", 应用主题快照);

// 用 readyState 初始化：若本脚本执行时事件已过（被延迟或动态注入等），标志仍能反映真实状态，
// 且不会注册永远不会触发的监听（global.js 依赖 DOMContentLoaded 决定是否立即触发延迟执行的事件链）
let DOMContentLoaded = document.readyState !== "loading",
	loaded = document.readyState === "complete";
if (!DOMContentLoaded)
	document.addEventListener("DOMContentLoaded", () => {
		DOMContentLoaded = true;
	});
if (!loaded)
	addEventListener("load", () => {
		loaded = true;
	});
//#endregion
