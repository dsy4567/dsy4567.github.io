const 默认标题 = "dsy4567 的小站",
	域名 = "dsy4567.icu",
	默认博客描述 = "dsy4567 的博客 - 记录 dsy4567 的折腾经验、技术分享、编程笔记",
	默认博客封面 = `https://${域名}/img/bg.webp`;

function html2Escape(/** @type {string} */ sHtml) {
	return sHtml.replace(/[<>&"]/g, function (c) {
		return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c];
	});
}
async function f(/** @type {Request} */ req) {
	const /** @type {文章信息[]} */ 所有文章信息 = await (
			await fetch(`https://${域名}/json/blog.json`)
		).json();
	let /** @type {文章信息} */ 当前文章信息;
	for (const 文章信息 of 所有文章信息)
		if (文章信息.id === new URL(req.url).searchParams.get("id")) {
			当前文章信息 = 文章信息;
			break;
		}
	if (!当前文章信息) return new Response("", { status: 404 });
	return new Response(
		`<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta property="og:url" content="https://${域名}/blog/${当前文章信息.id}/" />
<meta property="og:type" content="article" />
<meta property="og:title" content="${html2Escape(
			当前文章信息.title || "无标题"
		)} | 博客 | ${默认标题}" />
<meta property="og:description" content="${html2Escape(当前文章信息.desc_text || 默认博客描述)}" />
<meta property="og:image" content="${当前文章信息.cover || 默认博客封面}" />
<script>location.href = "/blog/${当前文章信息.id}/"</script>
</head>
</html>`,
		{
			// 该接口经 /b/:m* 重写访问，路径级配置匹配不到原路径，故在函数内声明 CDN 与浏览器缓存
			headers: {
				"content-type": "text/html;charset=utf-8",
				"cache-control": "public, max-age=21600, s-maxage=21600",
			},
		}
	);
}
export const config = {
	runtime: "edge",
	regions: ["hkg1"],
};
export default f;
