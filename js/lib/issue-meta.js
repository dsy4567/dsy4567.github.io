/**
 * @fileoverview Issue 文章元数据块解析，供构建脚本（Node）与浏览器（classic script）共用
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check

(function (/** @type {any} */ root, factory) {
	if (typeof module === "object" && module.exports) module.exports = factory();
	else root.文章元数据 = factory();
})(typeof globalThis === "undefined" ? this : globalThis, function () {
	"use strict";

	/** 元数据块允许的字段集合 */
	const 允许字段 = new Set([
		"id",
		"tags",
		"cover",
		"comment_issue",
		"date",
		"hidden",
		"url",
		"scripts",
		"styles",
		"allowPublish",
	]);
	/** 元数据块匹配正则：必须位于正文开头 */
	const 元数据块正则 = /^\uFEFF?\s*<!--\s*article-meta\b([\s\S]*?)-->\s*/;
	/** 文章 id 正则，与 tools/new-blog.js 的目录名校验保持一致 */
	const 文章id正则 = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
	/** 带时区的 ISO 8601 日期时间 */
	const 日期正则 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

	/**
	 * @typedef {object} 解析后的元数据
	 * @property {string} id - 文章目录名（必填）
	 * @property {boolean} allowPublish - 是否允许发布，缺省为 false
	 * @property {string[]} [tags] - 标签数组；字段留空时不落值
	 * @property {string} [cover] - 封面图地址
	 * @property {number} [comment_issue] - 评论区 Issue 编号（站点公开仓库）
	 * @property {string} [date] - 发表时间（带时区的 ISO 8601）
	 * @property {boolean} [hidden] - 是否在列表中隐藏
	 * @property {string} [url] - 外链文章地址
	 * @property {string[]} [scripts] - 文章级交互脚本
	 * @property {string[]} [styles] - 文章级交互样式
	 */

	/**
	 * @typedef {object} 解析结果
	 * @property {解析后的元数据} 元数据 - 从元数据块解析出的字段
	 * @property {string} 正文 - 去掉元数据块后的 Markdown 正文
	 */

	/**
	 * 解析布尔字段，只接受 true / false
	 * @param {string} 值 - 原始字段值
	 * @param {string} 字段名 - 字段名，用于报错提示
	 * @returns {boolean}
	 */
	function 解析布尔(值, 字段名) {
		if (值 === "true") return true;
		if (值 === "false") return false;
		throw new Error(`${字段名} 只能是 true 或 false（当前：${值}）`);
	}

	/**
	 * 校验带时区的 ISO 8601 日期时间
	 * @param {string} 值 - 原始字段值
	 * @returns {string} 原样返回
	 */
	function 校验日期(值) {
		if (!日期正则.test(值) || Number.isNaN(new Date(值).getTime()))
			throw new Error(
				`date 必须是带时区的 ISO 8601 时间，如 2026-12-18T10:30:00+08:00（当前：${值}）`
			);
		return 值;
	}

	/**
	 * 拆分逗号 / 空白分隔的列表并去重
	 * @param {string} 值 - 原始字段值
	 * @returns {string[]} 去重后的列表
	 */
	function 拆分列表(值) {
		return [...new Set(值.split(/[\s,，]+/).filter(Boolean))];
	}

	/**
	 * 校验文章 id（目录名与 URL 标识）
	 * @param {string} id - 文章 id
	 * @returns {string} 原样返回
	 */
	function 校验文章id(id) {
		if (!id) throw new Error("缺少必填字段 id");
		if (!文章id正则.test(id))
			throw new Error("id 只能由字母、数字、-、_、. 组成，且必须以字母或数字开头");
		return id;
	}

	/**
	 * 校验封面地址：允许站内绝对路径或 http(s) URL
	 * @param {string} 值 - 封面地址
	 * @returns {string} 原样返回
	 */
	function 校验封面(值) {
		if (!/^(?:https?:\/\/|\/)\S+$/.test(值))
			throw new Error(`cover 必须是站内路径（/ 开头）或 http(s) URL（当前：${值}）`);
		return 值;
	}

	/**
	 * 校验外链地址：仅允许 http(s) URL
	 * @param {string} 值 - 外链地址
	 * @returns {string} 原样返回
	 */
	function 校验外链(值) {
		try {
			const 地址 = new URL(值);
			if (地址.protocol === "http:" || 地址.protocol === "https:") return 值;
		} catch (_错误) {}
		throw new Error(`url 必须是 http(s) URL（当前：${值}）`);
	}

	/**
	 * 解析 Issue 正文中的 article-meta 元数据块
	 * @param {string} 原始正文 - Issue 正文（Markdown）
	 * @returns {解析结果}
	 */
	function 解析文章元数据(原始正文) {
		if (typeof 原始正文 !== "string") throw new Error("Issue 正文不是字符串");
		const 正文 = 原始正文.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
		const 匹配 = 元数据块正则.exec(正文);
		if (!匹配) throw new Error("正文开头缺少 <!-- article-meta ... --> 元数据块");

		/** @type {Map<string, string>} */
		const 字段表 = new Map();
		for (const 原始行 of 匹配[1].split("\n")) {
			const 行 = 原始行.trim();
			if (!行) continue;
			const 字段匹配 = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(行);
			if (!字段匹配) throw new Error(`无法解析元数据行：${行}`);
			const 键 = 字段匹配[1],
				值 = 字段匹配[2].trim();
			if (!允许字段.has(键)) throw new Error(`未知元数据字段：${键}`);
			if (字段表.has(键)) throw new Error(`元数据字段重复：${键}`);
			字段表.set(键, 值);
		}

		/**
		 * 读取字段值，缺失或留空时返回空串
		 * @param {string} 键 - 字段名
		 * @returns {string}
		 */
		const 取 = 键 => 字段表.get(键) ?? "";

		/** @type {解析后的元数据} */
		const 元数据 = {
			id: 校验文章id(取("id")),
			allowPublish: 取("allowPublish") ? 解析布尔(取("allowPublish"), "allowPublish") : false,
		};

		if (取("tags")) 元数据.tags = 拆分列表(取("tags"));
		if (取("cover")) 元数据.cover = 校验封面(取("cover"));
		if (取("comment_issue")) {
			const 编号 = 取("comment_issue");
			if (!/^[1-9]\d*$/.test(编号))
				throw new Error(`comment_issue 必须是正整数（当前：${编号}）`);
			元数据.comment_issue = Number(编号);
		}
		if (取("date")) 元数据.date = 校验日期(取("date"));
		if (取("hidden")) 元数据.hidden = 解析布尔(取("hidden"), "hidden");
		if (取("url")) 元数据.url = 校验外链(取("url"));
		if (取("scripts")) 元数据.scripts = 拆分列表(取("scripts"));
		if (取("styles")) 元数据.styles = 拆分列表(取("styles"));

		const 正文内容 = 正文.slice(匹配[0].length).replace(/^\s+/, "");
		if (!/^#\s+\S/m.test(正文内容))
			throw new Error("正文缺少一级标题（# 标题），文章标题取自正文首个 h1");

		return { 元数据, 正文: 正文内容 };
	}

	return {
		解析文章元数据,
	};
});
