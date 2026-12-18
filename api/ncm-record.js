/**
 * @fileoverview 听歌排行缓存层：直连网易云音乐官方 weapi 接口并声明「当天有效」的 CDN 缓存头。
 * uid 与 type 写死在本文件、不接受任何 URL 参数，使缓存键恒为一个纯路径，全网只存一份副本。
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check

/** 官方接口主机 */
const 官方主机 = "https://music.163.com";

/** 原自建代理主机：官方接口直连失败时回退到它 */
const 代理主机 = "https://ncm.vercel.dsy4567.icu";

/** 网易云音乐用户 id */
const uid = 8223493733;

/** 排行类型：1 最近一周，0 所有时间 */
const type = 1;

/** weapi 预设 AES 密钥与固定 IV（取自官方网页端加密流程） */
const 预设密钥 = "0CoJUm6Qyw8W8jud";
const 固定IV = "0102030405060708";

/** 随机密钥的字符集（与官方网页端一致） */
const 密钥字符集 = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** weapi RSA 公钥模数与指数（1024 位公钥，指数固定为 65537） */
const RSA模数 = BigInt(
	"0xe0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7"
);
const RSA指数 = 65537n;

/** 请求官方接口所用的 PC 浏览器 UA（官方接口据此放行） */
const 用户代理 =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0";

/** 模拟中国大陆出口 IP：替代原自建代理的 randomCNIP=true，避免境外边缘节点被官方限制 */
const 中国IP = "116.25.10.20";

/** 复用同一编码器，避免每次加密重复创建 */
const 文本编码器 = new TextEncoder();

/**
 * AES-CBC + PKCS7 加密并输出 base64（Web Crypto 自动处理 PKCS7 填充）
 * @param {string} 明文
 * @param {string} 密钥
 */
async function AES加密(明文, 密钥) {
	const key = await crypto.subtle.importKey(
		"raw",
		文本编码器.encode(密钥),
		"AES-CBC",
		false,
		["encrypt"]
	);
	const 密文 = await crypto.subtle.encrypt(
		{ name: "AES-CBC", iv: 文本编码器.encode(固定IV) },
		key,
		文本编码器.encode(明文)
	);
	let 二进制 = "";
	for (const 字节 of new Uint8Array(密文)) 二进制 += String.fromCharCode(字节);
	return btoa(二进制);
}

/**
 * 模幂：计算 底数^指数 mod 模数。
 * 边缘运行时的 crypto.subtle 不支持无填充 RSA，故用 BigInt 直接做公钥运算
 * @param {bigint} 底数
 * @param {bigint} 指数
 * @param {bigint} 模数
 */
function 模幂(底数, 指数, 模数) {
	let 结果 = 1n;
	底数 %= 模数;
	while (指数 > 0n) {
		if (指数 & 1n) 结果 = (结果 * 底数) % 模数;
		底数 = (底数 * 底数) % 模数;
		指数 >>= 1n;
	}
	return 结果;
}

/**
 * 无填充 RSA 公钥加密：明文按字节转大数后做模幂，输出定长 256 位十六进制字符串
 * @param {string} 文本
 */
function RSA加密(文本) {
	let 十六进制 = "";
	for (const 字节 of 文本编码器.encode(文本))
		十六进制 += 字节.toString(16).padStart(2, "0");
	return 模幂(BigInt("0x" + 十六进制), RSA指数, RSA模数)
		.toString(16)
		.padStart(256, "0");
}

/**
 * 按官方网页端规则加密请求参数：两次 AES-CBC 加密参数本体，RSA 加密反转后的随机密钥
 * @param {Record<string, unknown>} 参数
 */
async function weapi加密(参数) {
	let 随机密钥 = "";
	for (const 字节 of crypto.getRandomValues(new Uint8Array(16)))
		随机密钥 += 密钥字符集[字节 % 密钥字符集.length];
	return {
		params: await AES加密(await AES加密(JSON.stringify(参数), 预设密钥), 随机密钥),
		encSecKey: RSA加密(随机密钥.split("").reverse().join("")),
	};
}

/**
 * 以 weapi 方式 POST 官方接口
 * @param {string} 路径
 * @param {Record<string, unknown>} 参数
 */
async function 请求官方(路径, 参数) {
	const 加密参数 = await weapi加密({ ...参数, csrf_token: "" });
	return fetch(官方主机 + 路径, {
		method: "POST",
		headers: {
			"content-type": "application/x-www-form-urlencoded",
			referer: 官方主机,
			"user-agent": 用户代理,
			"x-real-ip": 中国IP,
			"x-forwarded-for": 中国IP,
		},
		body: new URLSearchParams(加密参数).toString(),
	});
}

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
 * 取听歌排行：优先直连官方接口，网络异常、非 2xx 或业务 code 非 200 时回退原自建代理。
 * 成功返回 { 排行, 来源 }，两个数据源都失败时返回 { 失败响应 }
 * @returns {Promise<{ 排行: any, 来源: "official" | "proxy" } | { 失败响应: Response }>}
 */
async function 取排行() {
	try {
		const 响应 = await 请求官方("/weapi/v1/play/record", { uid, type });
		if (响应.ok) {
			const 排行 = await 响应.json();
			if (排行?.code === 200) return { 排行, 来源: "official" };
		}
	} catch {
		// 直连失败，继续回退
	}

	const 响应 = await fetch(
		`${代理主机}/user/record?uid=${uid}&type=${type}&randomCNIP=true&noCookie=true`
	);
	if (!响应.ok)
		return {
			失败响应: new Response(await 响应.text(), {
				status: 响应.status,
				headers: {
					"content-type": "application/json;charset=utf-8",
					// 失败响应不缓存，否则一天的错误提示都会被固化
					"cache-control": "no-store",
				},
			}),
		};
	const 排行 = await 响应.json();
	// 代理返回 HTTP 200 但业务 code 非 200 时同样视为失败，避免错误结果被缓存一整天
	if (排行?.code !== 200)
		return {
			失败响应: new Response(JSON.stringify(排行), {
				status: 502,
				headers: {
					"content-type": "application/json;charset=utf-8",
					"cache-control": "no-store",
				},
			}),
		};
	return { 排行, 来源: "proxy" };
}

/**
 * 取第 1 名歌曲的歌词：失败返回 null，缺歌词不该让整块内容失败。
 * 官方歌词接口失败时回退原自建代理；优先代理为 true（排行数据已来自代理）时直接请求代理
 * @param {number} id
 * @param {boolean} 优先代理
 */
async function 取歌词(id, 优先代理) {
	if (!优先代理)
		try {
			const 响应 = await 请求官方("/weapi/song/lyric", {
				id,
				tv: -1,
				lv: -1,
				rv: -1,
				kv: -1,
				_nmclfl: 1,
			});
			if (响应.ok) {
				const 结果 = await 响应.json();
				if (结果?.code === 200) return 结果;
			}
		} catch {
			// 直连失败，继续回退
		}
	try {
		const 响应 = await fetch(`${代理主机}/lyric?id=${id}&randomCNIP=true&noCookie=true`);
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

	const 结果 = await 取排行();
	if ("失败响应" in 结果) return 结果.失败响应;
	const { 排行, 来源 } = 结果;

	// 取「展示的第 1 名」：前端按 score 降序后取首个，此处必须用同一规则，否则歌词会配错歌
	const 第一名 = (排行?.weekData || [])
		.filter((/** @type {any} */ 项) => typeof 项?.score === "number" && 项?.song)
		.sort((/** @type {any} */ 甲, /** @type {any} */ 乙) => 乙.score - 甲.score)[0];

	// 排行数据来自代理时歌词直接走代理，避免再等一次必然失败的官方请求；
	// 排行来自官方时官方歌词失败也会回退代理。两次请求都在同一次边缘函数执行内完成（命中 CDN 时不会回源）
	const 歌词 =
		typeof 第一名?.song?.id === "number"
			? await 取歌词(第一名.song.id, 来源 === "proxy")
			: null;

	return new Response(JSON.stringify({ ...排行, 歌词 }), {
		status: 200,
		headers: {
			"content-type": "application/json;charset=utf-8",
			// 站点同时部署在 GitHub Pages，届时本接口是跨域请求，故放开来源
			"access-control-allow-origin": "*",
			// 放开自定义响应头，跨域部署时前端也能读到数据来源
			"access-control-expose-headers": "x-source",
			// 数据来源：official = 直连官方接口，proxy = 回退原自建代理
			"x-source": 来源,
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
	regions: ["hkg1"],
};

export default f;
