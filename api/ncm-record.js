/**
 * @fileoverview 听歌排行缓存层：反代网易云音乐接口并声明「当天有效」的 CDN 缓存头。
 * uid 与 type 写死在本文件、不接受任何 URL 参数，使缓存键恒为一个纯路径，全网只存一份副本。
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check

/** 上游网易云音乐接口主机 */
const 上游 = "https://ncm.vercel.dsy4567.icu";

/** 网易云音乐用户 id */
const uid = 8223493733;

/** 排行类型：1 最近一周，0 所有时间 */
const type = 1;

/** 东八区（北京时间）相对 UTC 的偏移毫秒数，写死而非读运行环境时区（边缘节点一律跑在 UTC） */
const 东八区偏移 = 8 * 3600e3;

/**
 * 距东八区次日零点的秒数：所有边缘节点的缓存同时在零点失效，正好是「当天有效」。
 * 先把时间戳平移到东八区再取当天已过的秒数，结果与运行环境时区无关
 */
const 当天剩余秒数 = () => 86400 - (Math.floor((Date.now() + 东八区偏移) / 1000) % 86400);

/** 东八区次日零点的时间戳：各节点算出的值一致，与「收到响应的时刻」无关 */
const 取次日零点时间戳 = () =>
	Math.floor((Date.now() + 东八区偏移) / 86400e3) * 86400e3 + 86400e3 - 东八区偏移;

/** 东八区次日零点的可读时间串（如 2026-12-01T00:00:00+08:00）：写进自定义响应头供人直接看懂 */
const 取次日零点表示 = () =>
	new Date(取次日零点时间戳() + 东八区偏移).toISOString().replace(".000Z", "+08:00");

/**
 * 取第 1 名歌曲的歌词：失败返回 null，缺歌词不该让整块内容失败
 * @param {number} id
 */
async function 取歌词(id) {
	try {
		const 响应 = await fetch(`${上游}/lyric?id=${id}&randomCNIP=true&noCookie=true`);
		return 响应.ok ? await 响应.json() : null;
	} catch {
		return null;
	}
}

async function f(/** @type {Request} */ req) {
	const 网址 = new URL(req.url);

	// 缓存键就是路径，带任何查询参数都会在 CDN 上多存一份副本：一律跳回无参地址
	if (网址.search)
		return new Response(null, {
			status: 307,
			headers: {
				location: 网址.origin + 网址.pathname,
				// 站点同时部署在 GitHub Pages，届时重定向本身也是跨域请求，未放开来源会被 CORS 拦下
				"access-control-allow-origin": "*",
				"cache-control": "public, max-age=86400",
			},
		});

	// randomCNIP 交由上游随机选取中国大陆 IP；noCookie 让上游不转发 Set-Cookie，
	// 否则 CDN 会拒绝缓存，而匿名排行也不需要保持登录态
	const 响应 = await fetch(
		`${上游}/user/record?uid=${uid}&type=${type}&randomCNIP=true&noCookie=true`
	);
	if (!响应.ok)
		return new Response(await 响应.text(), {
			status: 响应.status,
			headers: {
				"content-type": "application/json;charset=utf-8",
				// 失败响应不缓存，否则一天的错误提示都会被固化
				"cache-control": "no-store",
			},
		});

	const 排行 = await 响应.json();

	// 取「展示的第 1 名」：前端按 score 降序后取首个，此处必须用同一规则，否则歌词会配错歌
	const 第一名 = (排行?.weekData || [])
		.filter((/** @type {any} */ 项) => typeof 项?.score === "number" && 项?.song)
		.sort((/** @type {any} */ 甲, /** @type {any} */ 乙) => 乙.score - 甲.score)[0];

	// 此刻 Node 实例已被排行请求唤醒，这次是热请求：两次回源共付一次冷启动，且都落在 SWR 的后台刷新里
	const 歌词 = typeof 第一名?.song?.id === "number" ? await 取歌词(第一名.song.id) : null;

	return new Response(JSON.stringify({ ...排行, 歌词 }), {
		status: 200,
		headers: {
			"content-type": "application/json;charset=utf-8",
			// 站点同时部署在 GitHub Pages，届时本接口是跨域请求，故放开来源
			"access-control-allow-origin": "*",
			// 正常结果在 CDN 缓存到当天结束；stale-while-revalidate 给满一天：
			// 零点后首个访客也直接拿到旧缓存（不等回源），由后台刷新
			// 浏览器最多留 1 小时（且不超过当天结束）：排行不必秒级新鲜，但也不该整天不更新
			"cache-control": `public, max-age=${Math.min(3600, 当天剩余秒数())}, s-maxage=${当天剩余秒数()}, stale-while-revalidate=86400`,
			// 数据到当天结束就作废，用自定义头以北京时间直白标出，不占用标准的 Expires（缓存行为已由上面的 max-age 定好）
			"x-expires-at": 取次日零点表示(),
		},
	});
}

f.fetch = f;

export const config = {
	runtime: "edge",
};

export default f;
