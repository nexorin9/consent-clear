/**
 * 句级风险条目拆分引擎
 *
 * 将知情同意书文本按句子拆分为独立的风险条目片段（SentenceFragment[]）。
 * 支持中文医疗文本的句子边界检测、编号列表拆分、连续句合并。
 *
 * 拆分策略：
 *   1. 自然句边界（。！？）作为基本拆分点
 *   2. 编号列表项（一、二、三、／1.／(1)／① 等）作为强制拆分点
 *   3. 短承接句（以及、或、并、同时等开头）与前一句合并
 *   4. 同一风险描述的多句合并（无主语、过短等启发式规则）
 */

import type { SentenceFragment } from "../types/index.js";

// ===== 常量定义 =====

/** 中文句末标点 */
const SENTENCE_ENDINGS_RE = /[。！？]/;

/** 编号列表项开头模式（按优先级） */
const LIST_ITEM_PATTERNS = [
  // "一、", "二、", "三、"
  /^(?:[一二三四五六七八九十百千]+)[、]/u,
  // "（一）", "（二）"
  /^[（(][一二三四五六七八九十百千]+[）)]/u,
  // "1.", "1、"
  /^\d+[.、]/,
  // "(1)", "（1）"
  /^[（(]\d+[）)]/,
  // "①", "②" etc
  /^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/u,
  // 第一条、第一项
  /^第[一二三四五六七八九十百千]+[条款项]/u,
];

/** 承接连词（此类开头的短句应合并到前一句） */
const CONTINUATION_MARKERS = [
  "以及",
  "及",
  "或",
  "或者",
  "并",
  "并且",
  "且",
  "同时",
  "另外",
  "此外",
  "另",
  "兼",
  "伴",
  "伴有",
  "以及/或",
];

/** 作为独立风险条目开头的典型主语（不合并） */
const INDEPENDENT_SUBJECTS = [
  "患者",
  "医生",
  "术者",
  "麻醉",
  "手术",
  "术后",
  "术中",
  "严重",
  "如",
  "若",
  "如果",
  "一旦",
  "当",
  "需",
  "需要",
  "建议",
  "可",
  "可能",
  "偶有",
  "罕见",
  "极少",
  "个别",
];

/** 独立短句模式（自含完整语义，即使很短也不合并） */
const INDEPENDENT_SHORT_PATTERNS = [
  /^同意/u,
  /^确认/u,
  /^签字/u,
  /^已[读阅知]/u,
  /^拒绝/u,
  /^明白/u,
  /^理解/u,
  /^知晓/u,
  /^自愿/u,
  /^申请/u,
  /^要求/u,
  /^授权/u,
  /^委托/u,
  /^签字/u,
];

// ===== 接口定义 =====

export interface SplitOptions {
  /** 是否合并同一风险描述的连续句子 */
  mergeRelated: boolean;
  /** 单条最大字符数 */
  maxFragmentLength: number;
  /** 最短独立句长度（小于此长度且无主语的句子尝试合并） */
  minIndependentLength: number;
}

export const DEFAULT_SPLIT_OPTIONS: SplitOptions = {
  mergeRelated: true,
  maxFragmentLength: 500,
  minIndependentLength: 12,
};

// ===== 核心函数 =====

/**
 * 将知情同意书文本拆分为句级风险条目片段
 *
 * @param text         待拆分的文本（通常是一个章节的内容）
 * @param sectionIndex 所属章节索引
 * @param options      拆分选项
 * @returns            句子片段列表
 */
export function splitRiskSentences(
  text: string,
  sectionIndex: number = 0,
  options?: Partial<SplitOptions>,
): SentenceFragment[] {
  const opts = { ...DEFAULT_SPLIT_OPTIONS, ...options };
  const normalized = text.trim();
  if (!normalized) return [];

  // Step 1: 按句末标点和编号列表拆分为原始片段
  const rawFragments = splitRaw(normalized, sectionIndex);

  // Step 2: 合并承接句
  if (opts.mergeRelated) {
    return mergeContinuations(rawFragments, opts);
  }

  return rawFragments;
}

// ===== 拆分逻辑 =====

/**
 * 第一轮拆分：按句末标点和编号列表边界拆分为基本片段
 *
 * 使用 startPos 跟踪当前片段在原始文本中的起始位置，
 * 避免 buffer 与位置不同步的问题。
 */
function splitRaw(
  text: string,
  sectionIndex: number,
): SentenceFragment[] {
  const fragments: SentenceFragment[] = [];
  let start = 0; // 当前片段在 text 中的起始位置
  let i = 0;

  function flush(end: number) {
    const fragmentText = text.slice(start, end).trim();
    if (fragmentText) {
      fragments.push({
        text: fragmentText,
        startOffset: start,
        length: end - start,
        sectionIndex,
      });
    }
    start = end;
  }

  while (i < text.length) {
    const ch = text[i];

    // 检测句末标点（。！？）
    if (SENTENCE_ENDINGS_RE.test(ch)) {
      const rest = text.slice(i + 1);

      // 句号后紧跟编号列表项 → 拆分
      const listAfterEnding = rest.match(
        /^\s*(?:\n\s*)?(?:[一二三四五六七八九十百千]+[、]|\d+[.、]|[（(]\d+[）)]|[①②③④⑤⑥⑦⑧⑨⑩]|第[一二三四五六七八九十百千]+[条款项])/u,
      );
      if (listAfterEnding && listAfterEnding.index === 0) {
        flush(i + 1); // 包含句末标点
        i++;
        continue;
      }

      // 句号后是段落结束或空白行 → 拆分
      const afterTrim = rest.trim();
      if (!afterTrim || afterTrim.startsWith("\n")) {
        flush(i + 1);
        i++;
        continue;
      }

      // 句号后紧跟文字 → 正常拆分为独立句子
      flush(i + 1);
      i++;
      continue;
    }

    // 检测换行后编号列表
    if (ch === "\n") {
      const afterNewline = text.slice(i + 1);
      if (isNumberedListItem(afterNewline)) {
        // 换行前的文本作为一个片段（不包含换行符本身）
        flush(i);
        start = i + 1; // 跳过换行符
        i++;
        continue;
      }
      // 空行（连续换行）→ 段落边界
      if (afterNewline.startsWith("\n")) {
        flush(i);
        start = i + 1;
        i++;
        continue;
      }
    }

    i++;
  }

  // 处理剩余文本
  if (start < text.length) {
    const remaining = text.slice(start).trim();
    if (remaining) {
      fragments.push({
        text: remaining,
        startOffset: start,
        length: text.length - start,
        sectionIndex,
      });
    }
  }

  return fragments;
}

/**
 * 检测文本是否以编号列表项开头
 */
function isNumberedListItem(text: string): boolean {
  const trimmed = text.trimStart();
  return LIST_ITEM_PATTERNS.some((pattern) => pattern.test(trimmed));
}

// ===== 合并逻辑 =====

/**
 * 第二轮处理：合并承接句和同一风险描述的多句
 *
 * 合并规则：
 *   1. 以承接连词开头的短句 → 合并到前一句
 *   2. 长度小于 minIndependentLength 且不以独立主语开头 → 合并
 *   3. 前一句以冒号结尾（列表引导句）→ 合并下一句
 *   4. 句首是"严重者""重者""如"等紧接补充 → 合并
 */
function mergeContinuations(
  fragments: SentenceFragment[],
  opts: SplitOptions,
): SentenceFragment[] {
  if (fragments.length <= 1) return fragments;

  const result: SentenceFragment[] = [];
  let current = { ...fragments[0] };

  for (let i = 1; i < fragments.length; i++) {
    const frag = fragments[i];
    const merged = tryMerge(current, frag, opts);

    if (merged) {
      current = merged;
    } else {
      result.push(current);
      current = { ...frag };
    }
  }
  result.push(current);

  return result;
}

/**
 * 尝试将下一句合并到当前句
 *
 * @returns 合并后的片段，或 null（不应合并）
 */
function tryMerge(
  current: SentenceFragment,
  next: SentenceFragment,
  opts: SplitOptions,
): SentenceFragment | null {
  const nextText = next.text.trim();
  const currentText = current.text;

  // 超过最大长度则不合并
  if ((currentText + nextText).length > opts.maxFragmentLength) {
    return null;
  }

  // 规则 0：后句是编号列表项 → 绝不合并（列表项始终独立）
  if (isNumberedListItem(nextText)) {
    return null;
  }

  // 规则 1：承接连词开头 → 合并
  if (startsWithAny(nextText, CONTINUATION_MARKERS)) {
    return mergeFragments(current, next);
  }

  // 规则 2：极短句（≤minIndependentLength）且不以独立主语开头 → 合并
  // 但如果匹配独立短句模式（同意/确认/拒绝等），则不合并
  if (
    nextText.length <= opts.minIndependentLength &&
    !startsAsIndependent(nextText) &&
    !isIndependentShortPhrase(nextText)
  ) {
    return mergeFragments(current, next);
  }

  // 规则 3：前句以冒号或破折号结尾（引导句）→ 合并
  if (/[:：——]\s*$/.test(currentText)) {
    return mergeFragments(current, next);
  }

  // 规则 4：句首是"严重者""重者"等补充描述 → 合并
  if (
    /^(?:严重者|重者|情况严重|症状重|病情重|此时|此际|届时)/.test(nextText)
  ) {
    return mergeFragments(current, next);
  }

  return null;
}

/**
 * 检查文本是否以某列表中的字符串开头
 */
function startsWithAny(text: string, markers: string[]): boolean {
  return markers.some((m) => text.startsWith(m));
}

/**
 * 检查文本是否以独立主语开头（不应合并）
 */
function startsAsIndependent(text: string): boolean {
  return INDEPENDENT_SUBJECTS.some((s) => text.startsWith(s));
}

/**
 * 检查是否匹配独立短句模式（自含完整语义，不合并）
 */
function isIndependentShortPhrase(text: string): boolean {
  return INDEPENDENT_SHORT_PATTERNS.some((p) => p.test(text));
}

/**
 * 合并两个相邻片段
 */
function mergeFragments(
  a: SentenceFragment,
  b: SentenceFragment,
): SentenceFragment {
  return {
    text: a.text + b.text,
    startOffset: a.startOffset,
    length: a.length + b.length,
    sectionIndex: a.sectionIndex,
  };
}

// ===== 辅助函数 =====

/**
 * 将多章节文本拆分为句级风险条目
 *
 * 对 ConsentForm.sections 中的每个章节分别调用 splitRiskSentences，
 * 然后合并结果。
 *
 * @param sections  章节列表（DocumentSection[]）
 * @param options   拆分选项
 * @returns         全局有序的句子片段列表
 */
export function splitDocumentSections(
  sections: Array<{ heading: string; content: string }>,
  options?: Partial<SplitOptions>,
): SentenceFragment[] {
  const allFragments: SentenceFragment[] = [];

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    // 章节标题本身也可能包含风险信息，但内容为空时跳过
    if (!section.content.trim()) continue;

    const fragments = splitRiskSentences(
      section.content,
      i,
      options,
    );
    allFragments.push(...fragments);
  }

  return allFragments;
}

/**
 * 将扁平文本（含章节标记）拆分为句级风险条目
 *
 * 若文本尚未结构化，可先用此函数处理。
 * 内部调用 extractSections 进行章节拆分。
 */
export function splitFlatText(
  text: string,
  options?: Partial<SplitOptions>,
): SentenceFragment[] {
  const { extractSections } = require("../parser/utils.js");
  const sections = extractSections(text);
  return splitDocumentSections(sections, options);
}
