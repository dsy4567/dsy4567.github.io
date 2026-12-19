/* Copyright (c) 2026 dsy4567, view license at <https://github.com/dsy4567/dsy4567.github.io/blob/main/LICENSE.md> */
// @ts-check

/**
 * 保留文章 id 配置读取：
 * tools/reserved-article-ids.json 中登记的 id 仅允许测试脚本使用，
 * 正式构建与图片优化会跳过这些目录，新建文章与 Issue 同步会拒绝这些 id。
 */

const fs = require("node:fs");
const path = require("node:path");

const 默认项目根目录 = path.resolve(__dirname, "../");
const 保留id配置路径 = "tools/reserved-article-ids.json";

/** 按项目根目录缓存解析结果，避免构建循环中反复读盘 @type {Map<string, Set<string>>} */
const 缓存 = new Map();

/**
 * 读取保留文章 id 集合
 * @param {string} [根目录] - 项目根目录
 * @returns {Set<string>}
 */
function 读取保留文章ids(根目录 = 默认项目根目录) {
	const 解析根 = path.resolve(根目录);
	const 已缓存 = 缓存.get(解析根);
	if (已缓存) return 已缓存;
	/** @type {string[]} */
	let 列表 = [];
	try {
		const 内容 = JSON.parse(fs.readFileSync(path.join(解析根, 保留id配置路径), "utf-8"));
		if (Array.isArray(内容))
			列表 = 内容.filter(
				/** @param {unknown} 项 */ 项 => typeof 项 === "string" && 项.trim()
			);
		else console.warn(`${保留id配置路径} 应为字符串数组，已忽略`);
	} catch (错误) {
		console.warn(
			`读取 ${保留id配置路径} 失败：${错误 instanceof Error ? 错误.message : String(错误)}`
		);
	}
	const 集合 = new Set(列表);
	缓存.set(解析根, 集合);
	return 集合;
}

/**
 * 判断文章 id 是否为保留 id
 * @param {string} 文章id - 文章目录名
 * @param {string} [根目录] - 项目根目录
 * @returns {boolean}
 */
function 是否保留文章(文章id, 根目录 = 默认项目根目录) {
	return 读取保留文章ids(根目录).has(文章id);
}

module.exports = { 读取保留文章ids, 是否保留文章 };
