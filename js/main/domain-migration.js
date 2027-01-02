/**
 * @fileoverview 域名迁移模块：非 .icu 域名自动跳转到新域名，并在新旧域名间提供「回原域名」横幅
 * 由 js/main.js 在「关键任务完成」之后动态加载
 * NOTE: 本模块仅适用于本仓库主域名，二次开发者请删除该文件及其在 js/main.js 中的加载
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

// 域名迁移：非 .icu 域名自动跳转到新域名 dsy4567.icu
// 流程：
//   1. 爬虫 / 本地环境 / 已在新域名（且非刚从旧域名跳来）→ 不做任何处理
//   2. 刚从旧域名跳来（URL 带 from-non-icu-tld）→ 在新域名上弹「回原域名」横幅
//   3. 用户选择过「不跳转」（URL 参数或 localStorage 的 no-redirect）→ 仅弹横幅提示新域名
//   4. 其余情况 → 自动跳转并在 URL 携带来源参数，供新域名页面弹「回原域名」横幅
try {
	// 所有改写先在 URL 副本上进行，最后统一生效
	let U = new URL(location.href);
	// 删除迁移流程专用的 URL 参数：
	// from-hostname（来源域名）、from-non-icu-tld（来自非 .icu 域名）、no-redirect（用户选择不跳转）
	const 删除url参数 = () => {
		U.searchParams.delete("from-hostname");
		U.searchParams.delete("from-non-icu-tld");
		U.searchParams.delete("no-redirect");
	};
	const 是否为纯ip = /** @param {string} hostname */ hostname => {
		return hostname.split(".").every(p => {
			const n = Number(p);
			return Number.isInteger(n) && n >= 0 && n <= 255 && String(n) === p;
		});
	};

	// 是否刚从旧域名跳来（URL 带 from-non-icu-tld 标记）
	const 来自旧域名 = JSON.parse(U.searchParams.get("from-non-icu-tld") || "false");

	// 已在 dsy4567.icu（含子域名）或黑名单域名上则无需处理；
	// 例外：刚从旧域名跳来的请求需放行，否则下方情况 C 永远不会执行
	if (
		!(
			(location.hostname.endsWith(站点域名) && !来自旧域名) ||
			location.hostname.endsWith(".ts.net") || // Tailscale
			本地开发域名.includes(location.hostname) ||
			是否为纯ip(location.hostname)
		)
	) {
		// 情况 A：用户已选择「不跳转」→ 仅弹横幅提示，不强制跳转
		// 来自旧域名时不适用：此时已在新域名上，弹「迁移至新域名」横幅没有意义
		if (
			!来自旧域名 &&
			网页访问者不为爬虫 &&
			(JSON.parse(U.searchParams.get("no-redirect") || "false") ||
				JSON.parse(localStorage.getItem("no-redirect") || "false"))
		) {
			// 持久化选择，之后即使 URL 不带 no-redirect 也不再自动跳转
			localStorage.setItem("no-redirect", "true");
			// 弹横幅，并把横幅内链接指向新域名的同路径页面
			let 横幅 = 添加横幅(
					`本站已迁移至新域名 ${站点域名}，您可以<a href="#">访问新域名</a>`
				),
				a = 横幅.querySelector("a");
			删除url参数();
			if (a?.href && a?.hostname) {
				a.href = U.href;
				a.hostname = 站点域名;
			}
		} else if (!来自旧域名) {
			// 情况 B：默认自动跳转到新域名
			if (网页访问者不为爬虫) {
				// 在 URL 上记录来源信息，供新域名页面弹「回原域名」横幅使用
				U.searchParams.set("from-non-icu-tld", "true");
				U.searchParams.set("from-hostname", location.hostname);
			} else 删除url参数();

			U.hostname = 站点域名;
			location.href = U.href;
		}

		// 情况 C：刚从旧域名跳来（URL 带 from-non-icu-tld、from-hostname）→ 在新域名上弹「回原域名」横幅
		let 原域名 = U.searchParams.get("from-hostname");
		if (网页访问者不为爬虫 && 来自旧域名) {
			let 横幅 = 添加横幅(`本站已迁移至新域名，您也可以<a href="#">访问原域名</a>`),
				a = 横幅.querySelector("a");
			删除url参数();
			// 给回跳链接带上 no-redirect=true，用户点回原域名后不会再被自动跳回，避免两个域名互相重定向
			U.searchParams.set("no-redirect", "true");
			if (原域名 && a?.href && a?.hostname) {
				a.href = U.href;
				a.hostname = 原域名;
			}
		}
		// 清理辅助参数并同步到地址栏（replaceState 不会新增历史记录）
		删除url参数();
		history.replaceState(history.state, "", U.href);
	}
} catch (e) {
	console.error(e);
}

export {};
