/** 一言句子 */

/** 句子数据源根地址（jsDelivr 上的官方句子仓库，句子文件按 sentences/{分类代号}.json 组织） */
const 数据源 = "https://cdn.jsdelivr.net/gh/hitokoto-osc/sentences-bundle@latest/";

/** 参与抽取的分类代号（a 动画、b 漫画）：接口不再接受 ?c=，要换分类只能改这里 */
const 句子分类 = ["a", "b"];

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
	const 句子列表 = (
		await Promise.all(
			句子分类.map(代号 =>
				fetch(数据源 + "sentences/" + 代号 + ".json").then(resp => resp.json())
			)
		)
	).flat();

	// 缓存头从 vercel.json 挪到这里，只作用于这条 200：s-maxage 是边缘节点回源频率，
	// 也就是函数调用量的主旋钮；浏览器侧给较短时长，让同一访客多页浏览时命中本地缓存、完全不发请求
	return new Response(JSON.stringify(随机取(句子列表)), {
		headers: {
			"content-type": "application/json;charset=utf-8",
			"access-control-allow-origin": "*",
			"cache-control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=600",
		},
	});
}
f.fetch = f;
export const config = {
	runtime: "edge",
};
export default f;
