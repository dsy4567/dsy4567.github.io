/**
 * @fileoverview 清理模块：清理已被取代的旧版 localStorage 键，并注销 Service Worker、清理其缓存
 * 由 js/main.js 在「关键任务完成」之后动态加载
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

try {
	// 清理旧版主题键：旧模型为多键存储（主题背景/强调色/设计），已被 js/main/theme.js 的单键快照取代，
	// 读到旧键的老用户按默认主题重置；再早的多键模型键名一并清理
	[
		"theme",
		"主题色",
		"主题色h",
		"主题色s",
		"主题色l",
		"透明色",
		"字体色",
		"主题背景",
		"强调色",
		"设计",
	].forEach(键 => localStorage.removeItem(键));

	// "serviceWorker" in navigator && navigator.serviceWorker.register("/sw.js");

	// 移除 Service Worker 并清理缓存
	async function removeServiceWorker() {
		if ("serviceWorker" in navigator) {
			// 1. 获取所有注册
			const registrations = await navigator.serviceWorker.getRegistrations();

			// 2. 逐个注销
			for (let registration of registrations) await registration.unregister();

			// 3. 清理所有缓存；站点数据缓存（读取缓存 / 写入缓存）与 SW 无关，需保留
			const cacheNames = await caches.keys();
			await Promise.all(
				cacheNames
					.filter(name => name !== 站点数据缓存名)
					.map(name => caches.delete(name))
			);
			console.log("Service Worker 已移除，缓存已清空");
		}
	}

	removeServiceWorker().catch(e => console.error(e));
} catch (e) {
	console.error(e);
}

export {};
