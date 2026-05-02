/**
 * 纯文本（TXT）解析器 —— 从知情同意书文本文件中提取内容
 *
 * 支持 UTF-8 和 GBK 编码的纯文本文件，按中文标题模式拆分为章节。
 */
import { type DocumentSection } from "../types/index.js";
import { extractSections, extractTitleFromText } from "./utils.js";

// ===== Public Types =====

/** TXT 解析异常类型 */
export enum TextErrorCode {
  EMPTY_FILE = "EMPTY_FILE",
  ENCODING_ERROR = "ENCODING_ERROR",
  PARSE_ERROR = "PARSE_ERROR",
}

/** TXT 解析异常 */
export class TextError extends Error {
  constructor(
    public readonly code: TextErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "TextError";
  }
}

// ===== Constants =====

// ===== Implementation =====

/**
 * 检测文本编码（UTF-8 vs GBK）
 *
 * 简单启发式：如果字节流中含 0x80–0x9F 范围的非连续字节（GBK 扩展区特征），
 * 则判定为 GBK；否则默认 UTF-8。
 *
 * @param buffer  原始字节
 * @returns       编码名称 "utf-8" 或 "gbk"
 */
function detectEncoding(buffer: Buffer): "utf-8" | "gbk" {
  // 尝试 UTF-8 BOM 检测
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) {
    return "utf-8";
  }

  // GBK 特征检测：半角片假名区（0x80–0x9F）在 GBK 中为双字节首字节
  // 此区域在 UTF-8 中不出现连续单字节
  let gbkScore = 0;
  let utf8Score = 0;
  let i = 0;

  while (i < buffer.length - 1) {
    const b = buffer[i];

    if (b >= 0x81 && b <= 0x9f) {
      // GBK 首字节常见区段
      gbkScore++;
      i += 2; // 跳过可能的第二字节
    } else if (b >= 0xe0 && b <= 0xef) {
      // UTF-8 三字节序列
      utf8Score++;
      i += 3;
    } else if (b >= 0xc0 && b <= 0xdf) {
      // UTF-8 两字节序列
      utf8Score++;
      i += 2;
    } else {
      i++;
    }
  }

  return gbkScore > utf8Score ? "gbk" : "utf-8";
}

/**
 * 从 Buffer 解码文本内容
 *
 * 先尝试 UTF-8，若出现非法字节序列则回退 GBK；
 * 也接受显式编码参数。
 *
 * @param buffer    原始字节
 * @param encoding  显式指定编码（可选）
 * @returns         解码后的字符串
 * @throws TextError 解码失败
 */
function decodeText(buffer: Buffer, encoding?: string): string {
  if (encoding) {
    try {
      return new TextDecoder(encoding).decode(buffer);
    } catch {
      throw new TextError(
        TextErrorCode.ENCODING_ERROR,
        `不支持的编码: ${encoding}`,
      );
    }
  }

  // 自动检测
  const detected = detectEncoding(buffer);

  const decoder = new TextDecoder(detected, { fatal: false });
  let text = decoder.decode(buffer);

  // 如果检测为 UTF-8 但有替换字符，尝试 GBK
  if (detected === "utf-8" && text.includes("�")) {
    try {
      const gbkText = new TextDecoder("gbk", { fatal: false }).decode(buffer);
      // 如果 GBK 解码后替换字符更少，采用 GBK
      if (!gbkText.includes("�") || gbkText.length > text.length * 0.9) {
        text = gbkText;
      }
    } catch {
      // 保留 UTF-8 结果
    }
  }

  return text;
}

/**
 * 从纯文本 Buffer 中解析知情同意内容
 *
 * @param buffer            文件二进制数据
 * @param originalFileName  原始文件名（可选）
 * @param encoding          显式指定编码（可选，自动检测）
 * @returns                 结构化内容、章节列表、文档元信息
 * @throws TextError 文件为空或解码失败
 */
export async function parseTextToConsentForm(
  buffer: Buffer,
  originalFileName?: string,
  encoding?: string,
): Promise<{
  content: string;
  sections: DocumentSection[];
  metadata: {
    title: string;
    originalFileName?: string;
    fileType: string;
  };
}> {
  // 1. 前置校验
  if (!buffer || buffer.length === 0) {
    throw new TextError(TextErrorCode.EMPTY_FILE, "文本文件内容为空");
  }

  // 2. 解码
  const text = decodeText(buffer, encoding);

  if (!text.trim()) {
    throw new TextError(
      TextErrorCode.PARSE_ERROR,
      "文本文件解码后内容为空",
    );
  }

  // 3. 提取标题
  const title =
    originalFileName?.replace(/\.txt$/i, "") || "知情同意书";
  const detected = extractTitleFromText(text);
  const effectiveTitle = detected || title;

  // 4. 拆分章节
  const sections = extractSections(text);

  return {
    content: text,
    sections,
    metadata: {
      title: effectiveTitle,
      originalFileName,
      fileType: "TXT",
    },
  };
}
