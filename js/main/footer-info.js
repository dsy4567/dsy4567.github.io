/**
 * @fileoverview 页脚信息模块：渲染一言与 GitHub 个人信息
 * 由 js/main.js 在「关键任务完成」之后动态加载，纯展示内容，拉取失败不影响页面
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

//#region 一言
(async () => {
	const 获取一言 = (/** @type {"text" | "json"} */ json类型) =>
		fetch(一言接口地址).then(
			res =>
				new Promise((resolve, reject) => {
					延迟执行(
						"关键任务完成",
						() => {
							resolve(/** @type {一言句子} */ res[json类型]());
						},
						2
					);
				})
		);

	try {
		let 一言元素 = gd("一言", true),
			语句 = ce("span"),
			作者 = ce("span"),
			// @ts-ignore
			/** @type {HTMLAnchorElement | null} */ 链接 = qs("#一言+a"),
			缓存一言 = await 读取缓存("缓存一言"),
			/** @type {一言句子} */ 一言json;
		if (!一言元素 || !链接) return;

		await schedulerYield();
		一言json = 缓存一言 || (await 获取一言("json"));
		await schedulerYield();
		语句.innerText = 一言json.hitokoto;
		语句.classList.add("语句");
		作者.innerText = `—— ${一言json.from_who || ""} 「${一言json.from || "未知"}」`;
		作者.classList.add("作者");
		作者.classList.add("淡化");
		一言元素.innerHTML = "";
		一言元素.append(语句, 作者);
		链接.href = "https://hitokoto.cn/?uuid=" + 一言json.uuid;

		setTimeout(async () => {
			try {
				await 写入缓存("缓存一言", await 获取一言("json"));
			} catch (e) {
				console.error(e);
			}
		}, 3000);
	} catch (e) {
		console.error(e);
	}
})();
//#endregion

//#region 关注被关注码龄
/** 将 GitHub 个人信息渲染到「关注被关注码龄」元素 @param {{ following: number, followers: number, created_at: string }} 个人信息 */
const 渲染个人信息 = 个人信息 => {
	const 关注被关注码龄 = gd("关注被关注码龄");
	if (
		!关注被关注码龄 ||
		typeof 个人信息.following !== "number" ||
		typeof 个人信息.followers !== "number" ||
		typeof 个人信息.created_at !== "string"
	)
		return;
	关注被关注码龄.innerText = ` 关注: ${个人信息.following} | 被关注: ${
		个人信息.followers
	} | 码龄: ${new Date().getFullYear() - new Date(个人信息.created_at).getFullYear()}年 `;
};

// 缓存键：GitHub 个人信息，命中时先立即渲染，再后台静默拉取最新数据覆盖
const 个人信息缓存键 = "缓存个人信息";
(async () => {
	const 缓存个人信息 = await 读取缓存(个人信息缓存键);
	if (缓存个人信息) 渲染个人信息(缓存个人信息);
})().catch(e => console.error(e)); // 缓存损坏（如手动改坏）时忽略，等待下面的拉取结果

fetch(`https://api.github.com/users/${github用户名}`)
	.then(
		res =>
			new Promise((resolve, reject) => {
				延迟执行(
					"关键任务完成",
					() => {
						resolve(res.json());
					},
					2
				);
			})
	)
	.then(个人信息 => {
		// 拉取成功即写入缓存并立即更新页面；拉取失败时保留缓存内容，继续展示旧数据
		写入缓存(个人信息缓存键, 个人信息);
		渲染个人信息(个人信息);
	})
	.catch(e => console.error(e));
//#endregion

export {};
