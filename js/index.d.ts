/**
 * @fileoverview 定义一些全局类型
 * @author dsy4567
 * @license
 * Copyright (c) 2022-2026 dsy4567
 * SPDX-License-Identifier: MIT
 */

type 延迟执行状态类型 = Record<
	"DOMContentLoaded" | "关键任务完成",
	{
		/** 事件未触发时按优先级暂存的回调队列 */
		回调: Map<number, (() => any)[]>;
		/** 事件是否已触发 */
		已触发: boolean;
		/** 事件已触发后，低优先级回调的等待池 */
		低优池: Map<number, (() => any)[]>;
		/** 低优池的检查定时器句柄 */
		池定时器: ReturnType<typeof setTimeout> | null;
		/** 低优池是否正在执行中 */
		池执行中: boolean;
		/** 上次高优任务（优先级 <= 1）注册的时间戳，安静窗口的计时起点 */
		上次高优时间: number;
	}
>;

type 音乐信息 = {
	/** 歌名 */ name: string;
	/** 歌手 */ ar: { name: string }[];
	/** 专辑 */ al: { name: string; picUrl: string };
	mv: number;
	id: number;
};
type 歌单 = {
	完整歌名: string;
	歌名: string;
	歌手: string;
	专辑: string;
	封面: string;
	id: number;
	mv: number;
};
type 最近在听项 = {
	/** 排行依据（非播放次数），越大越靠前 */
	score: number;
	song: {
		id: number;
		name: string;
		ar: { id: number; name: string }[];
		al: { name: string; picUrl: string };
		mv: number;
	};
};
type 最近在听响应 = {
	code?: number;
	weekData?: 最近在听项[];
	/** 第 1 名歌曲的原始歌词响应，已由 api/ncm-record.js 随排行一并返回 */
	歌词?: { lrc?: { lyric?: string } } | null;
};
type 副歌信息 = {
	id: number;
	/** 毫秒 */ startTime: number;
	/** 毫秒 */ endTime: number;
	ugcLocked: number;
};
type 精选歌词 = {
	行: string[];
	歌手: string;
	歌名: string;
};
type 文章信息 = {
	updated: string;
	date: string;
	issue?: number;
	tags?: string[];
	id: string;
	title: string;
	desc?: string;
	desc_text?: string;
	cover?: string;
	url?: string;
	hidden?: boolean;
	/** 文章级交互脚本的站点绝对路径（由构建脚本规范化，见 tools/build.js） */
	scripts?: string[];
	/** 文章级交互样式的站点绝对路径（由构建脚本规范化，见 tools/build.js） */
	styles?: string[];
};
type 渲染图标选项 = {
	要渲染图标的元素?: SVGSVGElement[] | HTMLCollectionOf<SVGSVGElement>;
};

type 一言句子 = {
	hitokoto: string;
	uuid: string;
	type: string;
	from: string;
	from_who: string | null;
};

declare class Hljs {
	highlightAll();
	highlightElement(元素: Element);
	getLanguage(语言: string);
}
declare class Recaptcha {
	/** 脚本加载完成时调用回调；脚本尚未加载时由垫片把回调排入队列等待执行 */
	ready(callback: () => void): void;
	render(
		id: string | HTMLElement,
		options: {
			sitekey: string;
			theme: "light" | "dark";
			/** 人机验证完成时由 reCAPTCHA 调用，参数为验证回复 */
			callback?: (回复: string) => void;
			/** 验证过期时调用 */
			"expired-callback"?: () => void;
			/** 验证出错时调用 */
			"error-callback"?: () => void;
		}
	): number;
	getResponse(widgetId?: number): string;
}

interface Window {
	/** reCAPTCHA 内部配置对象；脚本加载完成前，ready 回调会被排入 fns 等待执行 */
	___grecaptcha_cfg?: {
		/** 待 reCAPTCHA 加载完成后执行的回调队列 */
		fns?: (() => void)[];
	};
	/** Umami 统计脚本注入的全局对象；脚本未加载、被拦截或在非统计域名下不存在 */
	umami?: {
		track(): Promise<void>;
		track(事件名: string, 数据?: Record<string, string | number | boolean>): Promise<void>;
		track(载荷: object | ((属性: any) => any)): Promise<void>;
	};
}
var grecaptcha = new Recaptcha();
var hljs = new Hljs();
/** LRC 歌词解析器（js/lib/lrc-parser.js）：解析结果按开始时间升序且 start < end，
 * 总时长（秒）用于推算末行结束时间，缺省时解析器以哨兵时间兜底 */
var lrcParser: (
	歌词文本: string,
	总时长?: number
) => {
	scripts: {
		start: number;
		end: number;
		text: string;
	}[];
};
var marked = new Marked();

/** KaTeX 渲染器（js/lib/katex.min.js）：仅在需要客户端渲染公式时动态加载 */
var katex: {
	version?: string;
	renderToString(
		tex: string,
		options?: {
			displayMode?: boolean;
			throwOnError?: boolean;
			strict?: boolean | "ignore" | "warn" | "error";
			trust?: boolean;
			maxExpand?: number;
			output?: "html" | "mathml" | "htmlAndMathml";
			errorColor?: string;
		}
	): string;
};

/**
 * marked 的数学扩展（js/lib/marked-math.js），构建脚本与浏览器共用同一份公式语法。
 * 浏览器侧统一产出带 data-tex 的待渲染节点，由 blog.js 决定渲染成 KaTeX 还是占位文案
 */
var 数学扩展: {
	/** 公式节点的 class，目录、摘要、RSS 还原都靠它定位 */
	数学类名: string;
	注册数学扩展(
		marked实例: Marked,
		选项: { 渲染公式: (tex: string, 是否块级: boolean) => string }
	): void;
	创建待渲染公式(tex: string, 是否块级: boolean): string;
	创建占位公式(tex: string, 是否块级: boolean): string;
	/** 把容器内的待渲染公式换成占位文案（列表页等不加载 KaTeX 的场景） */
	填充占位公式(容器: Element): void;
	渲染KaTeX公式(
		katex实例: { renderToString: (tex: string, options: Record<string, unknown>) => string },
		tex: string,
		是否块级: boolean
	): string;
};

/** 某一深浅下计算好的主题颜色：meta 主题色与全部待写入行内样式的 CSS 变量 */
type 主题颜色结果 = {
	/** meta 主题色（移动端地址栏颜色） */
	主题色: string;
	/** 变量名 → 值 */
	变量: Record<string, string>;
};
/** 主题快照：由 js/main/theme.js 计算并写入 localStorage，js/doc-start.js 首屏直接读取应用 */
type 主题快照 = {
	/** 快照版本：与 doc-start.js 的 主题快照版本 不一致时整体忽略 */
	版本: number;
	设置: {
		背景模式: "自动" | "浅色" | "深色";
		强调色: string;
		设计: "新" | "旧";
	};
	浅: 主题颜色结果;
	深: 主题颜色结果;
};
