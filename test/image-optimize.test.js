/* Copyright (c) 2026 dsy4567, view license at <https://github.com/dsy4567/dsy4567.github.io/blob/main/LICENSE.md> */
// @ts-check

/**
 * 博文图片优化的可复现测试：
 * - 使用 tools/reserved-article-ids.json 中的保留 id 在 blog/ 下生成测试文章与各种格式图片，并显式指定该文章 id 运行图片优化
 * - 断言 Markdown、HTML <img> 与封面改写、图片增删与保留、备份、渲染后的图片属性及幂等性
 * - 在临时目录验证默认扫描会跳过保留文章 id
 * - 测试开始与结束时都会删除测试文章及其备份（结束清理在 finally 中，无论成功失败都会执行）
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const sharp = require("sharp");
const { marked } = require("marked");
const { 优化博文图片 } = require("../tools/optimize-images.js");
const { processArticleImages } = require("../tools/build.js");
const { 读取保留文章ids } = require("../tools/reserved-articles.js");

const 项目根目录 = path.resolve(__dirname, "..");
const 博客目录 = path.join(项目根目录, "blog");
const 备份根目录 = path.join(项目根目录, "_build_backup");

/**
 * 递归读取目录内全部文件快照：相对路径 → 文件内容
 * @param {string} 目录 - 目标目录
 * @returns {Map<string, Buffer>}
 */
function 快照目录(目录) {
	/** @type {Map<string, Buffer>} */
	const 快照 = new Map();
	if (!fs.existsSync(目录)) return 快照;
	/** @param {string} 当前目录 */
	const 遍历 = 当前目录 => {
		for (const 条目 of fs.readdirSync(当前目录, { withFileTypes: true })) {
			const 完整路径 = path.join(当前目录, 条目.name);
			if (条目.isDirectory()) {
				遍历(完整路径);
				continue;
			}
			const 相对路径 = path.relative(目录, 完整路径).split(path.sep).join("/");
			快照.set(相对路径, fs.readFileSync(完整路径));
		}
	};
	遍历(目录);
	return 快照;
}

/**
 * 清理保留文章的测试产物：先删除备份目录中的备份（如有）避免残留，最后删除 blog 内测试文章。
 * 测试开始前与结束时都会调用，结束时无论测试通过与否都会执行
 * @param {string} 文章目录 - blog/<id> 文章目录绝对路径
 * @param {string} 备份文章目录 - _build_backup/blog/<id> 备份目录绝对路径
 * @returns {void}
 */
function 清理测试产物(文章目录, 备份文章目录) {
	fs.rmSync(备份文章目录, { recursive: true, force: true });
	for (const 目录 of [path.join(备份根目录, "blog"), 备份根目录])
		try {
			fs.rmdirSync(目录);
		} catch {
			// 目录非空或不存在时忽略，仅清理测试留下的空目录
		}
	fs.rmSync(文章目录, { recursive: true, force: true });
}

/**
 * 断言目录内容与快照一致
 * @param {string} 目录 - 待比较目录
 * @param {Map<string, Buffer>} 快照 - 预期快照
 * @param {string} 说明 - 断言说明
 * @returns {void}
 */
function 断言目录未变化(目录, 快照, 说明) {
	const 当前 = 快照目录(目录);
	assert.equal(当前.size, 快照.size, `${说明}：文件数量不一致`);
	for (const [相对路径, 数据] of 快照) {
		assert.ok(当前.has(相对路径), `${说明}：缺少文件 ${相对路径}`);
		assert.ok(数据.equals(/** @type {Buffer} */ (当前.get(相对路径))), `${说明}：文件内容变化 ${相对路径}`);
	}
}

/**
 * 生成测试文章 Markdown
 * @param {string} 文章id - 测试文章 id
 * @returns {string}
 */
function 生成测试Markdown(文章id) {
	const 基础路径 = `/blog/${文章id}/img`;
	return [
		"# 图片优化测试文章",
		"",
		"验证博文图片自动补 `s:宽x高`、jpg/png 转 webp、冲突改名、`n:` 跳过压缩、HTML `<img>` 改写与备份。",
		"",
		"<!-- more -->",
		"",
		"## 常规转换",
		"",
		`![红图](${基础路径}/红图.jpg)`,
		"",
		`![绿图](${基础路径}/绿图.png)`,
		"",
		`![JPEG 图](${基础路径}/图.jpeg)`,
		"",
		"![相对路径](img/相对.png)",
		"",
		`![域名绝对地址](https://dsy4567.icu/blog/${文章id}/img/%E4%B8%AD%E6%96%87%E5%90%8D%E7%A7%B0.png)`,
		"",
		"## 已有 webp",
		"",
		`![s:50x50 已有尺寸的旧图](${基础路径}/已有尺寸.webp)`,
		"",
		`![无尺寸的 webp](${基础路径}/无尺寸.webp)`,
		"",
		"## n: 跳过压缩",
		"",
		`![n: 跳过压缩的图](${基础路径}/跳过压缩.png)`,
		"",
		`![s:300x200 n: 跳过压缩且已有尺寸](${基础路径}/跳过已带尺寸.png)`,
		"",
		"## 不支持的格式",
		"",
		`![动图](${基础路径}/动图.gif)`,
		"",
		`![矢量图](${基础路径}/矢量.svg)`,
		"",
		`![AVIF 图](${基础路径}/avif图.avif)`,
		"",
		`![TIFF 图](${基础路径}/扫描.tiff)`,
		"",
		"## 同名冲突",
		"",
		`![冲突 jpg](${基础路径}/foo.jpg)`,
		"",
		`![冲突 png](${基础路径}/foo.png)`,
		"",
		`![冲突 webp](${基础路径}/foo.webp)`,
		"",
		"## 重复引用与二次引用",
		"",
		`![重复一](${基础路径}/重复引用.png)`,
		"",
		`![s:999x999 重复二](${基础路径}/重复引用.png)`,
		"",
		`[![带 title 的图片](${基础路径}/红图.jpg "标题")](https://example.com)`,
		"",
		"## HTML img",
		"",
		`<img alt="HTML 图" src="${基础路径}/HTML图.png" />`,
		"",
		`<img width="487" height="624" alt="HTML 带尺寸图" src="${基础路径}/HTML带尺寸.png">`,
		"",
		`<img alt="n: HTML 跳过压缩" src="${基础路径}/HTML跳过.png" />`,
		"",
		"```html",
		`<img alt="代码块里的 HTML 图" src="${基础路径}/HTML图.png" />`,
		"```",
		"",
		`<img alt="外链 HTML 图" src="https://example.com/b.jpg" />`,
		"",
		"## 不应被处理",
		"",
		"![外链](https://example.com/a.jpg)",
		"",
		"![公共资源](/img/avatar.webp)",
		"",
		`![不存在的图](${基础路径}/不存在.png)`,
		"",
		"```md",
		`![代码块里的图](${基础路径}/红图.jpg)`,
		"```",
		"",
		`行内 \`![行内](${基础路径}/红图.jpg)\` 保留`,
		"",
	].join("\n");
}

/**
 * 生成测试文章源文件与各种格式的测试图片
 * @param {string} 文章目录 - 文章目录绝对路径
 * @param {string} 原md - 原始 Markdown
 * @param {string} 原meta - 原始 article.json 文本
 * @returns {Promise<void>}
 */
async function 创建测试文章(文章目录, 原md, 原meta) {
	const 图片目录 = path.join(文章目录, "img");
	fs.mkdirSync(图片目录, { recursive: true });
	/**
	 * @param {string} 名 - 文件名
	 * @param {number} 宽
	 * @param {number} 高
	 * @param {[number, number, number]} 颜色 - RGB
	 * @param {"jpeg" | "png" | "webp" | "gif" | "avif" | "tiff"} 格式
	 */
	const 生成图片 = async (名, 宽, 高, [r, g, b], 格式) => {
		await sharp({ create: { width: 宽, height: 高, channels: 3, background: { r, g, b } } })
			.toFormat(格式)
			.toFile(path.join(图片目录, 名));
	};
	await 生成图片("红图.jpg", 240, 160, [200, 40, 40], "jpeg");
	await 生成图片("绿图.png", 180, 120, [40, 180, 60], "png");
	await 生成图片("图.jpeg", 320, 200, [40, 80, 200], "jpeg");
	await 生成图片("已有尺寸.webp", 220, 140, [120, 60, 180], "webp");
	await 生成图片("无尺寸.webp", 200, 100, [60, 160, 180], "webp");
	await 生成图片("跳过压缩.png", 260, 150, [180, 140, 60], "png");
	await 生成图片("跳过已带尺寸.png", 300, 200, [100, 100, 100], "png");
	await 生成图片("动图.gif", 100, 80, [230, 180, 30], "gif");
	await 生成图片("avif图.avif", 150, 90, [30, 200, 170], "avif");
	await 生成图片("foo.jpg", 100, 60, [255, 0, 0], "jpeg");
	await 生成图片("foo.png", 90, 50, [0, 255, 0], "png");
	await 生成图片("foo.webp", 80, 40, [0, 0, 255], "webp");
	await 生成图片("重复引用.png", 140, 70, [90, 30, 120], "png");
	await 生成图片("相对.png", 160, 100, [20, 140, 220], "png");
	await 生成图片("中文名称.png", 170, 110, [210, 100, 20], "png");
	await 生成图片("扫描.tiff", 130, 80, [70, 70, 70], "tiff");
	await 生成图片("HTML图.png", 180, 120, [40, 80, 200], "png");
	await 生成图片("HTML带尺寸.png", 974, 1248, [180, 60, 60], "png");
	await 生成图片("HTML跳过.png", 280, 160, [60, 120, 60], "png");
	fs.writeFileSync(
		path.join(图片目录, "矢量.svg"),
		'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="teal"/></svg>'
	);
	fs.writeFileSync(path.join(文章目录, "index.md"), 原md);
	fs.writeFileSync(path.join(文章目录, "article.json"), 原meta);
}

/**
 * 验证默认扫描会跳过保留文章 id
 * @returns {Promise<void>}
 */
async function 验证保留文章默认被跳过() {
	const 临时根 = fs.mkdtempSync(path.join(os.tmpdir(), "img-opt-reserved-"));
	try {
		const 临时id = "reserved-skip-test";
		fs.mkdirSync(path.join(临时根, "tools"), { recursive: true });
		fs.writeFileSync(
			path.join(临时根, "tools", "reserved-article-ids.json"),
			JSON.stringify([临时id])
		);
		const 图片目录 = path.join(临时根, "blog", 临时id, "img");
		fs.mkdirSync(图片目录, { recursive: true });
		await sharp({ create: { width: 20, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } })
			.png()
			.toFile(path.join(图片目录, "a.png"));
		const 原md = `![图](/blog/${临时id}/img/a.png)\n`;
		fs.writeFileSync(path.join(临时根, "blog", 临时id, "index.md"), 原md);

		await 优化博文图片({ 根目录: 临时根 });

		assert.equal(
			fs.readFileSync(path.join(临时根, "blog", 临时id, "index.md"), "utf-8"),
			原md,
			"保留 id 的文章不应被图片优化改写"
		);
		assert.ok(fs.existsSync(path.join(图片目录, "a.png")), "保留 id 的原图不应被删除");
		assert.ok(!fs.existsSync(path.join(临时根, "_build_backup")), "保留 id 不应产生备份");
	} finally {
		fs.rmSync(临时根, { recursive: true, force: true });
	}
}

/**
 * 测试主流程
 * @returns {Promise<void>}
 */
async function main() {
	const 保留ids = [...读取保留文章ids(项目根目录)];
	assert.ok(保留ids.length > 0, "tools/reserved-article-ids.json 中至少需要一个保留文章 id");
	const 文章id = 保留ids[0];
	const 文章目录 = path.join(博客目录, 文章id);
	const 图片目录 = path.join(文章目录, "img");
	const 备份文章目录 = path.join(备份根目录, "blog", 文章id);

	// 清理可能残留的测试产物，确保每次从干净状态开始
	清理测试产物(文章目录, 备份文章目录);

	const 原md = 生成测试Markdown(文章id);
	const 原meta = `{\n\t"$schema": "../../schema/article.schema.json",\n\t"date": "2026-12-19T01:25:00.000Z",\n\t"tags": ["测试"],\n\t"hidden": true,\n\t"cover": "/blog/${文章id}/img/绿图.png"\n}\n`;

	try {
		await 创建测试文章(文章目录, 原md, 原meta);
		const 原图片快照 = 快照目录(图片目录);

		// 显式指定文章 id：测试脚本需要处理保留 id 的测试文章
		await 优化博文图片({ 根目录: 项目根目录, 文章id列表: [文章id] });

		const 新md = fs.readFileSync(path.join(文章目录, "index.md"), "utf-8");
		const 新meta = fs.readFileSync(path.join(文章目录, "article.json"), "utf-8");

		// 1. Markdown 改写断言
		const 预期片段 = [
			`![s:240x160 红图](/blog/${文章id}/img/红图.webp)`,
			`![s:180x120 绿图](/blog/${文章id}/img/绿图.webp)`,
			`![s:320x200 JPEG 图](/blog/${文章id}/img/图.webp)`,
			"![s:160x100 相对路径](img/相对.webp)",
			`![s:170x110 域名绝对地址](https://dsy4567.icu/blog/${文章id}/img/%E4%B8%AD%E6%96%87%E5%90%8D%E7%A7%B0.webp)`,
			`![s:50x50 已有尺寸的旧图](/blog/${文章id}/img/已有尺寸.webp)`,
			`![s:200x100 无尺寸的 webp](/blog/${文章id}/img/无尺寸.webp)`,
			`![s:260x150 n: 跳过压缩的图](/blog/${文章id}/img/跳过压缩.png)`,
			`![s:300x200 n: 跳过压缩且已有尺寸](/blog/${文章id}/img/跳过已带尺寸.png)`,
			`![动图](/blog/${文章id}/img/动图.gif)`,
			`![矢量图](/blog/${文章id}/img/矢量.svg)`,
			`![AVIF 图](/blog/${文章id}/img/avif图.avif)`,
			`![TIFF 图](/blog/${文章id}/img/扫描.tiff)`,
			`![s:80x40 冲突 webp](/blog/${文章id}/img/foo.webp)`,
			`![s:140x70 重复一](/blog/${文章id}/img/重复引用.webp)`,
			`![s:999x999 重复二](/blog/${文章id}/img/重复引用.webp)`,
			`[![s:240x160 带 title 的图片](/blog/${文章id}/img/红图.webp "标题")](https://example.com)`,
			`<img alt="s:180x120 HTML 图" src="/blog/${文章id}/img/HTML图.webp" />`,
			`<img width="487" height="624" alt="HTML 带尺寸图" src="/blog/${文章id}/img/HTML带尺寸.webp">`,
			`<img alt="s:280x160 n: HTML 跳过压缩" src="/blog/${文章id}/img/HTML跳过.png" />`,
			"```html",
			`<img alt="代码块里的 HTML 图" src="/blog/${文章id}/img/HTML图.png" />`,
			"```",
			`<img alt="外链 HTML 图" src="https://example.com/b.jpg" />`,
			"![外链](https://example.com/a.jpg)",
			"![公共资源](/img/avatar.webp)",
			`![不存在的图](/blog/${文章id}/img/不存在.png)`,
			"```md",
			`![代码块里的图](/blog/${文章id}/img/红图.jpg)`,
			"```",
			`行内 \`![行内](/blog/${文章id}/img/红图.jpg)\` 保留`,
		];
		for (const 片段 of 预期片段)
			assert.ok(新md.includes(片段), `Markdown 缺少预期内容：${片段}`);

		const fooJpg = 新md.match(
			new RegExp(`!\\[s:100x60 冲突 jpg\\]\\(/blog/${文章id}/img/(foo-[0-9a-f]{8}\\.webp)\\)`)
		);
		const fooPng = 新md.match(
			new RegExp(`!\\[s:90x50 冲突 png\\]\\(/blog/${文章id}/img/(foo-[0-9a-f]{8}\\.webp)\\)`)
		);
		assert.ok(fooJpg, "冲突 jpg 应生成带内容哈希后缀的 webp 引用");
		assert.ok(fooPng, "冲突 png 应生成带内容哈希后缀的 webp 引用");
		assert.notEqual(fooJpg[1], fooPng[1], "两个冲突源应得到不同的目标文件名");

		// 2. 封面改写断言
		assert.ok(
			新meta.includes(`"cover": "/blog/${文章id}/img/绿图.webp"`),
			"article.json 的 cover 应同步改为 webp"
		);

		// 3. 文件增删断言
		for (const 新文件 of [
			"红图.webp",
			"绿图.webp",
			"图.webp",
			"相对.webp",
			"中文名称.webp",
			"重复引用.webp",
			/** @type {string} */ (fooJpg[1]),
			/** @type {string} */ (fooPng[1]),
			"HTML图.webp",
			"HTML带尺寸.webp",
		])
			assert.ok(fs.existsSync(path.join(图片目录, 新文件)), `应生成 ${新文件}`);
		for (const 已删除 of [
			"红图.jpg",
			"绿图.png",
			"图.jpeg",
			"相对.png",
			"中文名称.png",
			"重复引用.png",
			"foo.jpg",
			"foo.png",
			"HTML图.png",
			"HTML带尺寸.png",
		])
			assert.ok(!fs.existsSync(path.join(图片目录, 已删除)), `转换后应删除原图 ${已删除}`);
		for (const 保留文件 of [
			"已有尺寸.webp",
			"无尺寸.webp",
			"跳过压缩.png",
			"跳过已带尺寸.png",
			"动图.gif",
			"矢量.svg",
			"avif图.avif",
			"扫描.tiff",
			"foo.webp",
			"HTML跳过.png",
		])
			assert.ok(fs.existsSync(path.join(图片目录, 保留文件)), `应保留 ${保留文件}`);
		assert.ok(
			/** @type {Buffer} */ (原图片快照.get("foo.webp")).equals(
				fs.readFileSync(path.join(图片目录, "foo.webp"))
			),
			"已有 foo.webp 不应被覆盖"
		);

		// 4. 备份断言：被修改/删除的文件按原路径备份，未改动的图片不备份
		assert.equal(
			fs.readFileSync(path.join(备份文章目录, "index.md"), "utf-8"),
			原md,
			"应备份改动前的 index.md"
		);
		assert.equal(
			fs.readFileSync(path.join(备份文章目录, "article.json"), "utf-8"),
			原meta,
			"应备份改动前的 article.json"
		);
		const 应备份图片 = new Set([
			"红图.jpg",
			"绿图.png",
			"图.jpeg",
			"相对.png",
			"中文名称.png",
			"重复引用.png",
			"foo.jpg",
			"foo.png",
			"HTML图.png",
			"HTML带尺寸.png",
		]);
		for (const [图片名, 原始数据] of 原图片快照) {
			const 备份路径 = path.join(备份文章目录, "img", 图片名);
			if (应备份图片.has(图片名))
				assert.ok(
					原始数据.equals(fs.readFileSync(备份路径)),
					`应备份原始图片 ${图片名}`
				);
			else assert.ok(!fs.existsSync(备份路径), `不应备份未改动图片 ${图片名}`);
		}

		// 5. 渲染断言：alt 中的 s: 与 n: 均被剔除，width/height 即使带 n: 也会写入
		const html = processArticleImages(marked(新md));
		for (const 标签 of html.match(/<img\b[^>]*>/g) || []) {
			const alt匹配 = /\balt="([^"]*)"/.exec(标签);
			if (!alt匹配) continue;
			assert.ok(!/^s:/.test(alt匹配[1]), `渲染后的 alt 不应残留 s: 前缀：${标签}`);
			assert.ok(!/^n:/.test(alt匹配[1]), `渲染后的 alt 不应残留 n: 前缀：${标签}`);
		}
		assert.ok(
			html.includes('alt="跳过压缩的图" width="260" height="150" loading="lazy"'),
			"n: 图片应保留尺寸属性并清理 alt"
		);
		assert.ok(
			html.includes('alt="跳过压缩且已有尺寸" width="300" height="200" loading="lazy"'),
			"n: 且已有尺寸的图片也应清理 alt"
		);
		assert.ok(html.includes('alt="红图" width="240" height="160" loading="lazy"'), "普通图片应写入宽高");
		assert.ok(html.includes('alt="重复二" width="999" height="999" loading="lazy"'), "已有尺寸应保留");
		assert.ok(
			html.includes(`![代码块里的图](/blog/${文章id}/img/红图.jpg)`),
			"代码块中的图片语法应保持原样"
		);

		// 5b. HTML <img> 渲染断言：转换、补宽高、保留作者写死的宽高、n: 清理
		const HTML图标签 = (html.match(/<img\b[^>]*alt="HTML 图"[^>]*>/) || [])[0];
		assert.ok(HTML图标签, "HTML 图应被渲染");
		assert.ok(
			HTML图标签.includes(
				`src="/blog/${文章id}/img/HTML图.webp" width="180" height="120" loading="lazy"`
			),
			`HTML 图应转换为 webp 并写入宽高：${HTML图标签}`
		);
		const HTML带尺寸标签 = (html.match(/<img\b[^>]*alt="HTML 带尺寸图"[^>]*>/) || [])[0];
		assert.ok(HTML带尺寸标签, "HTML 带尺寸图应被渲染");
		assert.ok(
			HTML带尺寸标签.includes('width="487" height="624"'),
			`HTML 带尺寸图应保留作者写死的宽高：${HTML带尺寸标签}`
		);
		assert.ok(
			HTML带尺寸标签.includes(`src="/blog/${文章id}/img/HTML带尺寸.webp"`),
			`HTML 带尺寸图应转换为 webp：${HTML带尺寸标签}`
		);
		const HTML跳过标签 = (html.match(/<img\b[^>]*alt="HTML 跳过压缩"[^>]*>/) || [])[0];
		assert.ok(HTML跳过标签, "n: 的 HTML 图应被渲染并清理 alt");
		assert.ok(
			HTML跳过标签.includes('width="280" height="160"'),
			`n: 的 HTML 图仍应写入宽高：${HTML跳过标签}`
		);

		// 6. 幂等断言：再次运行为空操作，不重写文件也不覆盖备份
		const 目录快照 = 快照目录(文章目录);
		const 备份快照 = 快照目录(备份文章目录);
		await 优化博文图片({ 根目录: 项目根目录, 文章id列表: [文章id] });
		断言目录未变化(文章目录, 目录快照, "重复运行后文章目录");
		断言目录未变化(备份文章目录, 备份快照, "重复运行后备份目录");

		// 7. 保留 id 默认跳过断言
		await 验证保留文章默认被跳过();

		console.log("图片优化测试全部通过");
	} finally {
		// 无论测试是否通过，都先删备份、最后删 blog 内测试文章
		清理测试产物(文章目录, 备份文章目录);
	}
}

main().catch(错误 => {
	console.error("图片优化测试失败：", 错误);
	process.exitCode = 1;
});
