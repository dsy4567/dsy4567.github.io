/**
 * @fileoverview 为 /friends.html 自动填充好友链图片
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

/** 「单击复制」的委托监听只需注册一次：main() 每次进入页面都会被调用，重复注册会导致一次单击复制多次 */
let 已注册单击复制 = false;

/**
 * 注册「单击复制」的事件委托：单击 #友链 内带 .可复制 的元素时复制其纯文本。
 * 用文档级委托而非逐个绑定，这样正文被换页重建后无需重新绑定
 */
function 注册单击复制() {
	addEventListener("click", 事件 => {
		const 目标 = 事件.target;
		if (!(目标 instanceof Element)) return;
		const 元素 = 目标.closest("#友链 .可复制");
		if (!元素) return;
		事件.preventDefault();
		// textContent 会把 HTML 换行缩进产生的空白一起带上，复制前去掉首尾空白
		navigator.clipboard.writeText(元素.textContent?.trim() || "").then(
			() => 提示("复制成功"),
			() => 提示("复制失败")
		);
	});
}

export async function main(/** @type {String} */ 路径) {
	显示或隐藏进度条(false);
	if (!已注册单击复制) {
		已注册单击复制 = true;
		注册单击复制();
	}
	qsa("#友链 ~ section")?.forEach(元素 => {
		let a = 元素.querySelector("a"),
			img = 元素.querySelector("img");
		if (!a || !img) return;
		img.src =
			img.src ||
			`https://t1.gstatic.cn/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${a.host}&size=48`;
		img.alt = img.title = a.innerText;
		// 友链点击用 JS 埋点（记录链接文字与完整地址），避免 data-umami-event 属性干扰外链的新标签页行为
		// 标记后 main.js 的通用外链埋点会跳过该链接，避免重复上报
		a.dataset.已埋点 = "";
		a.addEventListener("click", () => {
			埋点("friend-link-click", { text: a.innerText, url: a.href });
		});
	});
	// if (!location.hash && 已触发动态加载)
	// 	qs("main .右", true)?.scrollIntoView({
	// 		behavior: "smooth",
	// 	});
}

_global["friends.js"] = () => ({});
