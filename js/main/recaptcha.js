/**
 * @fileoverview 人机验证卡片模块：点击电子邮箱/TG 入口时按需加载，通过 reCAPTCHA 验证后展示接口返回的联系方式
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

// @ts-check
"use strict";

/**
 * 打开人机验证卡片并开始加载 reCAPTCHA；卡片已存在时不重复打开
 * @param {MouseEvent} 事件 - 触发打开的点击事件，用于定位卡片
 */
export function 打开验证卡片(事件) {
	if (gd("recaptcha")) return;
	const { 卡片: div, 关闭: 关闭卡片 } = 添加悬浮卡片(
		`
            <div id="g-recaptcha"></div>
            <button type="button" class="按钮" disabled id="recaptcha">提交</button>
            <button type="button" class="按钮" id="close_recaptcha">关闭</button>
            <a href="${人机验证接口地址}">在新标签页验证</a><br/>
            <p id="recaptcha_tips">要查看 ${github用户名} 的电子邮箱地址/TG 用户名，请通过 reCAPTCHA 人机验证。<br />
            继续查看电子邮箱地址即代表您同意不向 ${github用户名}<br />
            发送广告/要饭/雇童工/炒币等垃圾邮件。</p>
            <p class="悬浮卡片提示" id="recaptcha_status">正在加载人机验证…</p>
            <div id="recaptcha_result" tabindex="0"></div>
            <p class="悬浮卡片错误" id="recaptcha_error" hidden></p>`,
		0,
		事件.clientY,
		false
	);
	const 提交按钮 = /** @type {HTMLButtonElement} */ (qs("#recaptcha", false, div)),
		关闭按钮 = qs("#close_recaptcha", false, div),
		提示区 = qs("#recaptcha_tips", false, div),
		状态行 = qs("#recaptcha_status", false, div),
		结果区 = qs("#recaptcha_result", false, div),
		错误提示 = qs("#recaptcha_error", false, div),
		验证容器 = qs("#g-recaptcha", false, div);
	if (!提交按钮 || !关闭按钮 || !提示区 || !状态行 || !结果区 || !错误提示 || !验证容器)
		return;
	// 关闭按钮立即绑定，避免脚本加载期间卡片无法关闭
	关闭按钮.addEventListener("click", 关闭卡片);
	/** 在错误行展示失败原因 @param {string} 原因 */
	const 显示验证错误 = 原因 => {
		const 文字 = `recaptcha验证出现问题，原因：${原因}，请尝试关闭卡片并重试，或点击在新标签页验证`;
		错误提示.textContent = 文字;
		提示(文字, true);
		错误提示.hidden = false;
	};
	/** reCAPTCHA 挂件 ID，脚本加载完毕渲染后才有值 */
	let /** @type {number | null} */ 挂件id = null,
		/** 是否正在提交，避免验证回调与按钮点击重复触发并发请求 */
		提交中 = false;
	/** 把验证回复发给接口并展示结果 @param {string} 回复 */
	const 提交回复 = async 回复 => {
		if (提交中) return;
		提交中 = true;
		状态行.hidden = false;
		错误提示.hidden = true;
		提交按钮.disabled = true;

		状态行.textContent = "正在提交";
		提示(状态行.textContent, true);
		try {
			const 响应 = await fetch(`${人机验证接口地址}?g-recaptcha-response=${回复}`);
			if (!响应.ok) throw new Error(`接口返回 HTTP ${响应.status}`);
			结果区.innerHTML = `<hr>${await 响应.text()}`;
			提示区.style.display = "none";
			验证容器.style.display = "none";
			提交按钮.disabled = true;

			状态行.textContent = "提交成功";
			提示(状态行.textContent, true);
			结果区.focus();
		} catch (e) {
			console.error(e);
			提交按钮.disabled = false;
			显示验证错误(e instanceof Error ? e.message : String(e));
		} finally {
			提交中 = false;
		}
	};
	// reCAPTCHA 垫片：api.js 加载完成前先提供 grecaptcha.ready，
	// 回调会被排入 ___grecaptcha_cfg.fns，待脚本加载后由 reCAPTCHA 自动取出执行
	if (typeof grecaptcha === "undefined")
		/** @type {any} */ (window).grecaptcha = {
			ready: /** @param {() => void} 回调 */ 回调 => {
				const /** @type {any} */ 配置 = (window.___grecaptcha_cfg =
						window.___grecaptcha_cfg || {});
				(配置.fns = 配置.fns || []).push(回调);
			},
		};
	添加脚本("https://www.recaptcha.net/recaptcha/api.js?render=explicit", null).catch(e => {
		console.error("无法加载 reCAPTCHA", e);
		状态行.hidden = true;
		显示验证错误("无法加载 reCAPTCHA 脚本");
	});
	grecaptcha.ready(() => {
		// 人机验证通过时由 grecaptcha 调用并传入回复，收到回复即自动提交
		/** @param {string} 回复 */
		const 验证完成 = 回复 => 提交回复(回复);
		try {
			// reCAPTCHA 就绪后立即渲染验证组件；深浅色取自根元素类名（主题模块已在运行期维护）
			挂件id = grecaptcha.render(验证容器, {
				sitekey: 人机验证站点key,
				theme: document.documentElement.classList.contains("深色") ? "dark" : "light",
				callback: 验证完成,
				"expired-callback": () => 显示验证错误("人机验证已过期"),
				"error-callback": () => 显示验证错误("人机验证执行出错"),
			});
		} catch (e) {
			console.error(e);
			显示验证错误(e instanceof Error ? e.message : String(e));
			return;
		}
		提交按钮.addEventListener("click", () => {
			if (挂件id === null) return;
			const 回复 = grecaptcha.getResponse(挂件id);
			if (!回复) {
				状态行.textContent = "请先完成上方的人机验证";
				提示(状态行.textContent, true);
				return;
			}
			提交回复(回复);
		});
		状态行.textContent = "请勾选上方复选框完成人机验证";
		提示(状态行.textContent, true);
		提交按钮.disabled = false;
	});
}
