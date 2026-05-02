/**
 * 解析器共享工具函数
 *
 * 包含中文标题检测、章节拆分等在所有解析器中通用的逻辑。
 */
import type { DocumentSection } from "../types/index.js";

// ===== Chinese Heading Detection =====

/** 中文标题匹配正则列表（按优先级排序） */
export const HEADING_PATTERNS = [
  // "一、", "二、"
  /^[一二三四五六七八九十百千]+[、．、]\s*/u,
  // "（一）", "（二）"
  /^[（\(][一二三四五六七八九十百千]+[）\)]\s*/u,
  // "1.", "1、"
  /^\d+[\.、、]\s*/,
  // "（1）", "(1)"
  /^[（\(]\d+[）\)]\s*/,
  // "第X章", "第X节", "第X部分"
  /^第[一二三四五六七八九十百千]+[章节部分条]\s*/u,
  // "一、关于" 等混合
  /^[一二三四五六七八九十]+[、]\S+/u,
];

/**
 * 检查一行文本是否为章节标题
 */
export function isHeadingLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  // 长度上限：标题通常不超过 40 字
  if (trimmed.length > 40) return false;
  return HEADING_PATTERNS.some((p) => p.test(trimmed));
}

/**
 * 将提取的文本拆分为章节结构
 *
 * @param text  扁平文本内容
 * @returns     章节列表
 */
export function extractSections(text: string): DocumentSection[] {
  const lines = text.split("\n");
  const sections: DocumentSection[] = [];
  let currentHeading = "";
  let currentContent: string[] = [];

  function flushSection() {
    if (currentHeading || currentContent.length > 0) {
      const content = currentContent.join("\n").trim();
      // 只有标题没有内容时，跳过空章节
      if (!currentHeading && !content) return;
      sections.push({
        heading: currentHeading || "前言",
        content,
      });
      currentContent = [];
    }
  }

  for (const line of lines) {
    // 跳过纯页码标记行
    if (
      /^—{3,}\s*第\s*\d+\s*页/.test(line.trim()) ||
      /^---\s*第/.test(line.trim())
    ) {
      continue;
    }
    if (isHeadingLine(line)) {
      flushSection();
      currentHeading = line.trim();
    } else {
      currentContent.push(line);
    }
  }
  flushSection();

  // 如果没有任何章节（纯文本无标题），整篇作为一个章节
  if (sections.length === 0 && text.trim()) {
    sections.push({
      heading: "全文",
      content: text.trim(),
    });
  }

  return sections;
}

/**
 * 从文本开头提取文档标题（第一行非空白、非页码的内容）
 */
export function extractTitleFromText(text: string): string | undefined {
  const firstLine = text
    .split("\n")
    .map((l) => l.trim())
    .find(
      (l) =>
        l.length > 2 &&
        l.length < 60 &&
        !/^—{3,}/.test(l) &&
        !/^---/.test(l),
    );
  return firstLine;
}
