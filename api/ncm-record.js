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
const 当天剩余秒数 = () =>
	86400 - (Math.floor((Date.now() + 东八区偏移) / 1000) % 86400);

async function f(/** @type {Request} */ req) {
	const 网址 = new URL(req.url);

	// 缓存键就是路径，带任何查询参数都会在 CDN 上多存一份副本：一律跳回无参地址
	if (网址.search)
		return new Response(null, {
			status: 307,
			headers: {
				location: 网址.origin + 网址.pathname,
				"cache-control": "public, max-age=86400",
			},
		});

	// randomCNIP 交由上游随机选取中国大陆 IP；noCookie 让上游不转发 Set-Cookie，
	// 否则 CDN 会拒绝缓存，而匿名排行也不需要保持登录态
	const 响应 = await fetch(
		`${上游}/user/record?uid=${uid}&type=${type}&randomCNIP=true&noCookie=true`
	);
	const 正文 = await 响应.text();

	return new Response(正文, {
		status: 响应.status,
		headers: {
			"content-type": "application/json;charset=utf-8",
			// 站点同时部署在 GitHub Pages，届时本接口是跨域请求，故放开来源
			"access-control-allow-origin": "*",
			// 失败响应不缓存，否则一天的错误提示都会被固化；正常结果缓存到当天结束。
			// stale-while-revalidate 给满一天：零点后首个访客也直接拿到旧缓存（不等回源），由后台刷新
			"cache-control": 响应.ok
				? `public, max-age=0, s-maxage=${当天剩余秒数()}, stale-while-revalidate=86400`
				: "no-store",
		},
	});
}

f.fetch = f;

export const config = {
	runtime: "edge",
};

export default f;
