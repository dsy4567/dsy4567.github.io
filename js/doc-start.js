/**
 * @fileoverview 文档开始时执行的代码：按预计算的主题快照初始化主题与事件状态
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

// 约束：为控制体积，仅编写「预防踩坑」类注释、少数内部变量使用英文，在用骚操作压体积同时尽力保证可读性

const d = document;
/** 与 js/main/theme.js 共用的快照键与版本，颜色变量集或算法变更时递增版本 */
const 主题快照键 = "主题";
const 主题快照版本 = 1;
/** 须与 css/global-fp.css 的 --bg-color 默认值一致 */
const 默认主题色 = { 浅: "#e9f3f8", 深: "#1c2027" };

/** @returns {主题快照 | null} */
function 读取主题快照() {
	try {
		const j = localStorage.getItem(主题快照键);
		if (!j) return null;
		/** @type {any} */
		const p = JSON.parse(j);
		if (
			p?.版本 !== 主题快照版本 ||
			typeof p.设置?.背景模式 !== "string" ||
			typeof p.浅?.变量 !== "object" ||
			typeof p.深?.变量 !== "object"
		)
			return null;
		return p;
	} catch (e) {
		console.error(e);
		return null;
	}
}
/** @returns {boolean} */
function 系统强制配色() {
	return matchMedia("(forced-colors: active)").matches;
}
/**
 * @param {"自动" | "浅色" | "深色"} [背景模式="自动"]
 * @returns {boolean}
 */
function 当前是否深色(背景模式 = "自动") {
	const m = 系统强制配色() ? "自动" : 背景模式; // 强制配色下忽略用户设置
	if (m === "深色") return !!1;
	if (m === "浅色") return !!0;
	return matchMedia("(prefers-color-scheme: dark)").matches;
}
/** 每次都重新读取快照：运行期变更由 js/main/theme.js 写入 localStorage，这里不持有过期副本 */
function 应用主题快照() {
	const snap = 读取主题快照(),
		深 = 当前是否深色(snap?.设置.背景模式),
		根 = d.documentElement,
		根样式 = 根.style;
	// 自动模式也解析为具体类，保证 hljs 等只认类的地方能跟随
	const t = 根.classList.toggle.bind(根.classList);
	t("深色", 深);
	t("浅色", !深);
	t("旧设计", snap?.设置.设计 === "旧");

	let 主题色 = 默认主题色[深 ? "深" : "浅"];
	if (snap) {
		const 选中 = 深 ? snap.深 : snap.浅;
		// 先清空浅/深两套出现过的全部变量，避免残留上一次的行内值（如深色不写 --box-shadow-color）
		for (const k of new Set([...Object.keys(snap.浅.变量), ...Object.keys(snap.深.变量)]))
			根样式.removeProperty(k);
		for (const [k, v] of Object.entries(选中.变量)) 根样式.setProperty(k, v);
		主题色 = 选中.主题色;
	}
	d.getElementById("主题色")?.setAttribute("content", 主题色);
}

应用主题快照();
matchMedia("(forced-colors: active)").addEventListener("change", 应用主题快照);

const rs = d.readyState[0];
let DOMContentLoaded = rs !== "l",
	loaded = rs === "c";
d.addEventListener("DOMContentLoaded", () => {
	DOMContentLoaded = !!1;
});
addEventListener("load", () => {
	loaded = !!1;
});
