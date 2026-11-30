/**
 * @fileoverview markdown-test 的交互脚本示例：定义自定义元素 <x-demo-clock>，显示精确到秒的当前时间。
 * 由 article.json 的 scripts 字段声明，正文挂载后由 js/blog.js 调用 main
 * @author dsy4567
 * @license
 * Copyright (c) 2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

/** 自定义元素的标签名，同时用于在容器里查找实例 */
const 时钟标签 = "x-demo-clock";

/**
 * 把元素文本更新为当前时间
 * @param {Element} 元素
 */
function 渲染时间(元素) {
	元素.textContent = new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

// 同一标签在页面中只能注册一次：站内换页不会重新求值本模块，此处仍做一次保护
if (!customElements.get(时钟标签))
	customElements.define(
		时钟标签,
		class 时钟元素 extends HTMLElement {
			connectedCallback() {
				// 换页后正文是新节点，由新实例自行完成首帧渲染
				渲染时间(this);
			}
		}
	);

/**
 * 正文挂载后由 js/blog.js 调用，返回的函数在换页或重新渲染前执行。
 * 只负责脚本自己创建的状态，期间插入的 link 由页面统一保留复用
 * @param {{ 容器: HTMLElement }} 上下文
 * @returns {() => void} 清理函数
 */
export function main({ 容器 }) {
	/** @type {ReturnType<typeof setTimeout> | 0} */
	let 定时器 = 0;
	const 同步 = () => {
		for (const 元素 of 容器.querySelectorAll(时钟标签)) 渲染时间(元素);
		// 对齐到下一个整秒再刷新，长时间停留也不会累积漂移
		定时器 = setTimeout(同步, 1000 - (Date.now() % 1000));
	};
	同步();
	return () => clearTimeout(定时器);
}
