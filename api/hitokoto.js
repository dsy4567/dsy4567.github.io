/** 一言句子 */

/** 句子数据源根地址（jsDelivr 上的官方句子仓库，句子文件按 sentences/{分类代号}.json 组织） */
const 数据源 = "https://cdn.jsdelivr.net/gh/hitokoto-osc/sentences-bundle@latest/";

/** 参与抽取的分类代号（a 动画、b 漫画）：接口不再接受 ?c=，要换分类只能改这里 */
const 句子分类 = ["a", "b"];

/** 东八区相对 UTC 的偏移毫秒数，写死而非读运行环境时区（边缘节点一律跑在 UTC） */
const 东八区偏移 = 8 * 3600e3;

/**
 * 距下一个整点的秒数（1~3600）：东八区偏移是整小时，整点边界与 UTC 相同，故不必先平移。
 * 所有边缘节点在同一时刻失效，且该值只取决于当前时间、与谁先填充缓存无关
 */
const 距下一整点秒数 = () => 3600 - (Math.floor(Date.now() / 1000) % 3600);

/** 下一个整点的时间戳：写进响应头，对同一小时内的所有访客都是同一个值 */
const 取下一整点时间戳 = () => Math.floor(Date.now() / 3600e3) * 3600e3 + 3600e3;

/**
 * 把时间戳格式化为东八区的可读时间串（如 2026-12-01T12:00:00+08:00），写进自定义响应头供人直接看懂
 * @param {number} 时间戳
 */
const 转东八区时间串 = 时间戳 =>
	new Date(时间戳 + 东八区偏移).toISOString().replace(/\.\d{3}Z$/, "+08:00");

/**
 * 从数组中随机取一项
 * @template T
 * @param {T[]} 数组
 * @returns {T}
 */
function 随机取(数组) {
	return 数组[Math.floor(Math.random() * 数组.length)];
}

async function f(/** @type {Request} */ req) {
	// CDN 只缓存 GET 响应，POST 等其他方法每次都会回源打进函数、绕过缓存
	if (req.method !== "GET")
		return new Response(JSON.stringify({ message: "仅支持 GET 请求" }), {
			status: 405,
			headers: {
				"content-type": "application/json;charset=utf-8",
				"access-control-allow-origin": "*",
				allow: "GET",
				"cache-control": "no-store",
			},
		});

	const 网址 = new URL(req.url);
	// 分类与编码已写死，查询参数只会打散缓存键、逼出多余的函数调用：带任何查询一律临时跳回规范地址。
	// 跳转本身也允许缓存，旧链接重复访问在边缘节点就被拦下，不再进函数
	if (网址.search)
		return new Response(null, {
			status: 307,
			headers: {
				location: 网址.origin + 网址.pathname,
				"access-control-allow-origin": "*",
				"cache-control": "public, max-age=86400, s-maxage=86400",
			},
		});

	// 并行请求各分类的句子文件后合并，使各分类的句子都有机会被抽中
	try {
		const 句子列表 = (
			await Promise.all(
				句子分类.map(代号 =>
					fetch(数据源 + "sentences/" + 代号 + ".json").then(resp => resp.json())
				)
			)
		).flat();

		// 缓存头从 vercel.json 挪到这里，只作用于这条 200：s-maxage 是边缘节点回源频率，
		// 也就是函数调用量的主旋钮；浏览器侧给较短时长，让同一访客多页浏览时命中本地缓存、完全不发请求。
		// 两者都截到下一个整点为止，缓存实际寿命与 x-expires-at 声明的时刻一致
		const 剩余秒数 = 距下一整点秒数();
		return new Response(JSON.stringify(随机取(句子列表)), {
			headers: {
				"content-type": "application/json;charset=utf-8",
				"access-control-allow-origin": "*",
				"cache-control": `public, max-age=${Math.min(600, 剩余秒数)}, s-maxage=${剩余秒数}, stale-while-revalidate=600`,
				// 绝对过期时间（东八区）：主要给人看；取整点而非「填充时刻 + 1 小时」，
				// 避免把上一个访客的回源时间暴露给后续访客
				"x-expires-at": 转东八区时间串(取下一整点时间戳()),
			},
		});
	} catch {
		// 句子源不可用时同样要放开来源，否则跨域调用方只看到「网络异常」而非状态码；失败结果不缓存
		return new Response(JSON.stringify({ message: "获取句子失败" }), {
			status: 502,
			headers: {
				"content-type": "application/json;charset=utf-8",
				"access-control-allow-origin": "*",
				"cache-control": "no-store",
			},
		});
	}
}
f.fetch = f;
export const config = {
	runtime: "edge",
	regions: ["hkg1"],
};
export default f;
