/**
 * @fileoverview marked 的 LaTeX 数学扩展，供构建脚本（Node）与浏览器（classic script）共用
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check

(function (/** @type {any} */ root, factory) {
	if (typeof module === "object" && module.exports) module.exports = factory();
	else root.数学扩展 = factory();
})(typeof globalThis === "undefined" ? this : globalThis, function () {
	"use strict";

	/** 公式节点的 class，构建期的摘要/RSS 与浏览器的目录/列表都靠它定位公式 */
	const 数学类名 = "数学";

	/**
	 * 转义 HTML 属性与文本里的特殊字符
	 * @param {string} 文本
	 * @returns {string}
	 */
	function 转义HTML(文本) {
		return String(文本)
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;")
			.replaceAll('"', "&quot;");
	}

	/**
	 * 行内公式 $...$：遵循 Pandoc 边界规则，避免把「$100 和 $200」误判成公式
	 * - 开符号后不能是空白或 $，闭符号前不能是空白，闭符号后不能是数字
	 * - 内容不允许跨行，允许 \$ 等转义序列
	 */
	const 行内公式正则 = /^\$(?![\s$])((?:\\.|[^\\$\n])*?[^\s\\])\$(?!\d)/;
	/** 行内公式 \(...\)：没有 $ 的边界歧义，适合大量出现货币符号的文章 */
	const 行内公式圆括号正则 = /^\\\(([\s\S]+?)\\\)/;
	/** 块级公式 $$...$$：要求 $$ 独占行，内容可跨行 */
	const 块级公式正则 = /^\$\$[ \t]*\n?([\s\S]*?)\n?\$\$[ \t]*(?:\n+|$)/;
	/** 块级公式 \[...\] */
	const 块级公式方括号正则 = /^\\\[([\s\S]*?)\\\][ \t]*(?:\n+|$)/;

	/**
	 * 生成一个等待 KaTeX 渲染的公式节点：公式源码放进 data-tex，
	 * 客户端渲染、摘要、目录、RSS 还原都从这里取原文
	 * @param {string} tex - TeX 源码
	 * @param {boolean} 是否块级 - true 为块级（显示）公式
	 * @returns {string} 公式节点的 HTML
	 */
	function 创建待渲染公式(tex, 是否块级) {
		const 标签 = 是否块级 ? "div" : "span",
			类名 = 是否块级 ? `${数学类名} 块级` : `${数学类名} 行内`,
			源码 = 转义HTML(tex);
		return `<${标签} class="${类名}" data-tex="${源码}">${源码}</${标签}>${是否块级 ? "\n" : ""}`;
	}

	/**
	 * 生成的占位节点文案：行内短文案，块级长文案，避免一句话里重复出现长句
	 * @param {boolean} 是否块级
	 * @returns {string}
	 */
	function 获取占位文案(是否块级) {
		return 是否块级 ? "【点击阅读全文以查看公式】" : "【公式】";
	}

	/**
	 * 生成不加载 KaTeX 的占位公式节点（列表页等场景）
	 * @param {string} tex - TeX 源码，占位节点不保留
	 * @param {boolean} 是否块级
	 * @returns {string} 占位节点的 HTML
	 */
	function 创建占位公式(tex, 是否块级) {
		const 标签 = 是否块级 ? "div" : "span",
			类名 = 是否块级 ? `${数学类名} 块级 淡化` : `${数学类名} 行内 淡化`;
		return `<${标签} class="${类名}">${获取占位文案(是否块级)}</${标签}>${是否块级 ? "\n" : ""}`;
	}

	/**
	 * 把容器内尚未渲染的公式节点替换为占位文案，供列表页等不加载 KaTeX 的场景使用
	 * @param {Element} 容器
	 * @returns {void}
	 */
	function 填充占位公式(容器) {
		for (const 元素 of 容器.querySelectorAll(`.${数学类名}[data-tex]`)) {
			const 是否块级 = 元素.classList.contains("块级");
			元素.textContent = 获取占位文案(是否块级);
			元素.classList.add("淡化");
			元素.removeAttribute("data-tex");
		}
	}

	/**
	 * 用 KaTeX 把公式渲染成静态 HTML（构建期使用），渲染失败的公式保留 TeX 原文并由 CSS 标红
	 * @param {{ renderToString: (tex: string, options: Record<string, unknown>) => string }} katex实例
	 * @param {string} tex - TeX 源码
	 * @param {boolean} 是否块级
	 * @returns {string} 公式节点的 HTML
	 */
	function 渲染KaTeX公式(katex实例, tex, 是否块级) {
		let html;
		try {
			html = katex实例.renderToString(tex, {
				displayMode: 是否块级,
				throwOnError: false,
				strict: false,
				trust: false,
				maxExpand: 1000,
				output: "htmlAndMathml",
			});
		} catch (_e) {
			html = 转义HTML(tex);
		}
		const 标签 = 是否块级 ? "div" : "span",
			类名 = 是否块级 ? `${数学类名} 块级` : `${数学类名} 行内`;
		return `<${标签} class="${类名}" data-tex="${转义HTML(
			tex
		)}" data-已渲染>${html}</${标签}>${是否块级 ? "\n" : ""}`;
	}

	/**
	 * 给 marked 注册数学语法。构建脚本传入基于 KaTeX 的渲染器，浏览器传入待渲染/占位渲染器。
	 * 扩展按注册时的渲染器闭包生成，同一进程内多次注册互不影响
	 * @param {{ use: (options: object) => unknown }} marked实例
	 * @param {{ 渲染公式: (tex: string, 是否块级: boolean) => string }} 选项
	 * @returns {void}
	 */
	function 注册数学扩展(marked实例, 选项) {
		const 渲染公式 = 选项.渲染公式;

		/** 块级公式扩展：$$...$$ 与 \[...\] */
		const 块级扩展 = {
			name: "数学块",
			level: "block",
			/**
			 * @param {string} src
			 * @returns {boolean | object}
			 */
			tokenizer(src) {
				let 匹配 = 块级公式正则.exec(src);
				if (匹配) return { type: "数学块", raw: 匹配[0], text: 匹配[1] };
				匹配 = 块级公式方括号正则.exec(src);
				if (匹配) return { type: "数学块", raw: 匹配[0], text: 匹配[1] };
				return false;
			},
			/**
			 * @param {{ text: string }} token
			 * @returns {string}
			 */
			renderer(token) {
				return 渲染公式(token.text, true);
			},
		};

		/** 行内公式扩展：$...$ 与 \(...\) */
		const 行内扩展 = {
			name: "数学行内",
			level: "inline",
			/**
			 * marked 的默认 text 规则不认识 $，会把公式连同前面的文字一起吞掉。
			 * 这里告诉 marked 下一个可能的起点，text 才会在公式前截断（入参已截去首字符）
			 * @param {string} src
			 * @returns {number | undefined}
			 */
			start(src) {
				const 候选 = [src.indexOf("$"), src.indexOf("\\(")].filter(索引 => 索引 >= 0);
				return 候选.length ? Math.min(...候选) : undefined;
			},
			/**
			 * @param {string} src
			 * @returns {boolean | object}
			 */
			tokenizer(src) {
				// $$ 只作为块级公式：块级位置已被块级扩展消费，走到这里说明在段中，
				// 按字面量输出，避免被行内规则拆成两个 $ 或吞掉半个符号
				if (src.startsWith("$$")) return { type: "text", raw: "$$", text: "$$" };
				let 匹配 = 行内公式正则.exec(src);
				if (匹配) return { type: "数学行内", raw: 匹配[0], text: 匹配[1] };
				匹配 = 行内公式圆括号正则.exec(src);
				if (匹配) return { type: "数学行内", raw: 匹配[0], text: 匹配[1] };
				return false;
			},
			/**
			 * @param {{ text: string }} token
			 * @returns {string}
			 */
			renderer(token) {
				return 渲染公式(token.text, false);
			},
		};

		marked实例.use({ extensions: [块级扩展, 行内扩展] });
	}

	return {
		数学类名,
		注册数学扩展,
		创建待渲染公式,
		创建占位公式,
		填充占位公式,
		渲染KaTeX公式,
	};
});
