/**
 * @fileoverview markdown-test 的交互脚本示例：定义自定义元素 <x-demo-clock> 显示精确到秒的当前时间，
 * 以及 <x-demo-playlist> 点击后批量加载网易云歌单的前 100 首歌曲。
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

/** 要批量加载的歌单 id */
const 歌单id = 8219428260;
/** 最多加载的歌曲数 */
const 最大歌曲数 = 100;
/** 按钮恢复用的默认文案 */
const 默认按钮文案 = "加载歌单 " + 歌单id + " 的前 " + 最大歌曲数 + " 首";

/**
 * 取歌单前 最大歌曲数 首歌的歌曲 id。
 * 复用 js/ncm.js 的 请求接口（自带 randomCNIP 查询参数并解析 json）；该模块由 main.js 动态 import，
 * 本脚本执行时可能尚未求值，故只能可选调用，未就绪时抛错交由调用方提示重试
 * @returns {Promise<number[]>}
 */
async function 获取歌单歌曲id() {
	const 请求接口 = _global["ncm.js"]?.()?.网易云音乐?.请求接口;
	if (typeof 请求接口 !== "function") throw new Error("网易云音乐模块尚未就绪");
	const 响应 = await 请求接口("/playlist/track/all", { id: 歌单id, limit: 最大歌曲数 });
	const 歌曲列表 = 响应?.songs;
	if (!Array.isArray(歌曲列表)) throw new Error("歌单接口返回的数据中没有歌曲");
	return 歌曲列表
		.slice(0, 最大歌曲数)
		.map(歌曲 => 歌曲?.id)
		.filter(id => typeof id === "number");
}

/**
 * 把歌曲 id 批量渲染成 <x-163music>：整个列表只写一次 DOM，
 * 卡片的数据请求由小组件自行按聚合窗口合并，无需在此逐个等待
 * @param {HTMLElement} 宿主 - 自定义元素自身
 * @param {number[]} 歌曲id列表
 */
function 渲染歌单卡片(宿主, 歌曲id列表) {
	let 容器 = 宿主.querySelector(".歌单批量加载-容器");
	if (!容器) {
		容器 = document.createElement("div");
		容器.className = "歌单批量加载-容器";
		宿主.append(容器);
	}
	const 文档片段 = document.createDocumentFragment();
	for (const id of 歌曲id列表) {
		const 卡片 = document.createElement("x-163music");
		卡片.setAttribute("data-id", "" + id);
		文档片段.append(卡片);
	}
	容器.replaceChildren(文档片段);
}

/** 自定义元素的标签名，同时用于在正文里查找实例 */
const 歌单标签 = "x-demo-playlist";

// 与时钟一致：同一标签在页面中只能注册一次，站内换页不会重新求值本模块
if (!customElements.get(歌单标签))
	customElements.define(
		歌单标签,
		class 歌单加载元素 extends HTMLElement {
			constructor() {
				super();
				/** connectedCallback 可能因元素被移动而多次触发，用此标记确保只创建一次按钮 @type {boolean} */
				this.已处理 = false;
			}

			connectedCallback() {
				if (this.已处理) return;
				this.已处理 = true;

				const 按钮 = ce("button");
				按钮.type = "button";
				按钮.textContent = 默认按钮文案;
				this.append(按钮);

				按钮.addEventListener("click", async () => {
					if (按钮.disabled) return;
					按钮.disabled = true;
					按钮.textContent = "正在加载…";
					try {
						const 歌曲id列表 = await 获取歌单歌曲id();
						渲染歌单卡片(this, 歌曲id列表);
						按钮.textContent = "已加载 " + 歌曲id列表.length + " 首";
					} catch (错误) {
						console.error(错误);
						按钮.textContent = 默认按钮文案;
						提示("歌单加载失败，请稍后重试");
					} finally {
						按钮.disabled = false;
					}
				});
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
