/**
 * 解析器 Facade —— 统一入口，自动检测文件格式并路由到对应解析器
 *
 * 支持以下文件格式的自动检测：
 *   - PDF（魔数校验: %PDF-）
 *   - DOCX（ZIP 头校验: PK\x03\x04）
 *   - TXT（纯文本，自动编码检测 UTF-8/GBK）
 *
 * 文件格式优先级：显式指定 > 扩展名检测 > MIME 类型 > 魔数检测
 */
import type { ConsentForm, FileType } from "../types/index.js";
import { FileType as FT } from "../types/index.js";
import { parsePdfToConsentForm, PdfError, PdfErrorCode } from "./pdf-parser.js";
import {
  parseDocxToConsentForm,
  DocxError,
  DocxErrorCode,
} from "./docx-parser.js";
import {
  parseTextToConsentForm,
  TextError,
  TextErrorCode,
} from "./text-parser.js";

// ===== Public Types =====

/** 解析器统一错误码 */
export enum ParserErrorCode {
  UNSUPPORTED_FORMAT = "UNSUPPORTED_FORMAT",
  PARSE_FAILED = "PARSE_FAILED",
  EMPTY_FILE = "EMPTY_FILE",
  CORRUPTED_FILE = "CORRUPTED_FILE",
  ENCODING_ERROR = "ENCODING_ERROR",
}

/** 解析器统一异常 */
export class ParserError extends Error {
  constructor(
    public readonly code: ParserErrorCode,
    message: string,
    public readonly innerError?: Error,
  ) {
    super(message);
    this.name = "ParserError";
  }
}

/** 解析选项 */
export interface ParseOptions {
  /** 原始文件名（用于格式检测和标题提取） */
  fileName?: string;
  /** 显式指定文件类型（跳过自动检测） */
  fileType?: FileType;
  /** MIME 类型（来自 HTTP 上传） */
  mimeType?: string;
  /** 文本编码（仅 TXT 有效，默认自动检测） */
  encoding?: string;
}

/** 解析结果（统一格式） */
export interface ParseResult {
  /** 结构化知情同意书 */
  form: ConsentForm;
  /** 检测到的文件类型 */
  fileType: FileType;
  /** 解析耗时（毫秒） */
  parsingTimeMs: number;
}

// ===== Constants =====

/** 常见 MIME 类型到文件类型映射 */
const MIME_TYPE_MAP: Record<string, FT> = {
  "application/pdf": FT.PDF,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    FT.DOCX,
  "text/plain": FT.TXT,
  "text/plain; charset=utf-8": FT.TXT,
  "text/plain; charset=gbk": FT.TXT,
};

/** 扩展名到文件类型映射 */
const EXTENSION_MAP: Record<string, FT> = {
  ".pdf": FT.PDF,
  ".docx": FT.DOCX,
  ".doc": FT.DOCX,
  ".txt": FT.TXT,
  ".text": FT.TXT,
};

// ===== Detection =====

/**
 * 通过扩展名检测文件类型
 */
function detectByExtension(fileName: string): FT | undefined {
  const lower = fileName.toLowerCase();
  for (const [ext, type] of Object.entries(EXTENSION_MAP)) {
    if (lower.endsWith(ext)) return type;
  }
  return undefined;
}

/**
 * 通过 MIME 类型检测文件类型
 */
function detectByMimeType(mime: string): FT | undefined {
  const normalized = mime.toLowerCase().split(";")[0].trim();
  for (const [pattern, type] of Object.entries(MIME_TYPE_MAP)) {
    if (normalized === pattern) return type;
  }
  return undefined;
}

/**
 * 通过魔数（Magic Number）检测文件类型
 */
function detectByMagic(buffer: Buffer): FT | undefined {
  if (buffer.length < 5) return undefined;

  // PDF: %PDF-
  const header = buffer.slice(0, 5).toString("ascii");
  if (header === "%PDF-") return FT.PDF;

  // DOCX: ZIP 头 PK\x03\x04
  const hexHeader = buffer.slice(0, 4).toString("hex");
  if (
    hexHeader === "504b0304" ||
    hexHeader === "504b0506" ||
    hexHeader === "504b0708"
  )
    return FT.DOCX;

  // TXT: 检查是否为可打印文本（至少 80% 为可打印 ASCII 或常见中文字节）
  let printableCount = 0;
  const sampleSize = Math.min(buffer.length, 1024);
  for (let i = 0; i < sampleSize; i++) {
    const b = buffer[i];
    if (
      (b >= 0x20 && b <= 0x7e) || // 可打印 ASCII
      b === 0x09 || // Tab
      b === 0x0a || // LF
      b === 0x0d || // CR
      b >= 0x80 // 非 ASCII（中文字节）
    ) {
      printableCount++;
    }
  }
  if (printableCount / sampleSize > 0.8) return FT.TXT;

  return undefined;
}

/**
 * 检测文件类型
 *
 * 优先级：显式指定 > 扩展名 > MIME 类型 > 魔数
 */
export function detectFileType(
  buffer: Buffer,
  options?: ParseOptions,
): FT {
  // 1. 显式指定
  if (options?.fileType) return options.fileType;

  // 2. 扩展名检测
  if (options?.fileName) {
    const byExt = detectByExtension(options.fileName);
    if (byExt !== undefined) return byExt;
  }

  // 3. MIME 类型
  if (options?.mimeType) {
    const byMime = detectByMimeType(options.mimeType);
    if (byMime !== undefined) return byMime;
  }

  // 4. 魔数检测
  const byMagic = detectByMagic(buffer);
  if (byMagic !== undefined) return byMagic;

  throw new ParserError(
    ParserErrorCode.UNSUPPORTED_FORMAT,
    "无法自动检测文件类型，请指定文件扩展名或文件类型",
  );
}

// ===== Facade =====

/**
 * 统一解析入口：自动检测文件格式并路由到对应解析器
 *
 * @param buffer   文件二进制数据
 * @param options  解析选项（文件名、MIME 类型、显式指定文件类型等）
 * @returns        统一解析结果
 * @throws ParserError 当格式不支持或解析失败时
 */
export async function parseDocument(
  buffer: Buffer,
  options?: ParseOptions,
): Promise<ParseResult> {
  const startTime = Date.now();

  // 1. 前置校验
  if (!buffer || buffer.length === 0) {
    throw new ParserError(
      ParserErrorCode.EMPTY_FILE,
      "文件内容为空",
    );
  }

  // 2. 检测文件类型
  const fileType = detectFileType(buffer, options);

  try {
    switch (fileType) {
      case FT.PDF: {
        const result = await parsePdfToConsentForm(
          buffer,
          options?.fileName,
        );
        return {
          form: {
            title: result.metadata.title,
            content: result.content,
            sections: result.sections,
            metadata: {
              fileType: FT.PDF,
              originalFileName: result.metadata.originalFileName,
              pageCount: result.metadata.pageCount,
            },
          },
          fileType: FT.PDF,
          parsingTimeMs: Date.now() - startTime,
        };
      }

      case FT.DOCX: {
        const result = await parseDocxToConsentForm(
          buffer,
          options?.fileName,
        );
        return {
          form: {
            title: result.metadata.title,
            content: result.content,
            sections: result.sections,
            metadata: {
              fileType: FT.DOCX,
              originalFileName: result.metadata.originalFileName,
            },
          },
          fileType: FT.DOCX,
          parsingTimeMs: Date.now() - startTime,
        };
      }

      case FT.TXT: {
        const result = await parseTextToConsentForm(
          buffer,
          options?.fileName,
          options?.encoding,
        );
        return {
          form: {
            title: result.metadata.title,
            content: result.content,
            sections: result.sections,
            metadata: {
              fileType: FT.TXT,
              originalFileName: result.metadata.originalFileName,
            },
          },
          fileType: FT.TXT,
          parsingTimeMs: Date.now() - startTime,
        };
      }

      default:
        throw new ParserError(
          ParserErrorCode.UNSUPPORTED_FORMAT,
          `不支持的文件类型: ${fileType}`,
        );
    }
  } catch (err) {
    // 统一错误包装
    if (err instanceof ParserError) throw err;

    if (err instanceof PdfError) {
      throw new ParserError(
        mapPdfErrorCode(err.code),
        err.message,
        err,
      );
    }
    if (err instanceof DocxError) {
      throw new ParserError(
        mapDocxErrorCode(err.code),
        err.message,
        err,
      );
    }
    if (err instanceof TextError) {
      throw new ParserError(
        mapTextErrorCode(err.code),
        err.message,
        err,
      );
    }

    throw new ParserError(
      ParserErrorCode.PARSE_FAILED,
      err instanceof Error ? err.message : String(err),
      err instanceof Error ? err : undefined,
    );
  }
}

// ===== Error Mapping =====

function mapPdfErrorCode(code: PdfErrorCode): ParserErrorCode {
  switch (code) {
    case PdfErrorCode.EMPTY_FILE:
      return ParserErrorCode.EMPTY_FILE;
    case PdfErrorCode.CORRUPTED_FILE:
    case PdfErrorCode.PASSWORD_PROTECTED:
      return ParserErrorCode.CORRUPTED_FILE;
    case PdfErrorCode.PARSE_ERROR:
      return ParserErrorCode.PARSE_FAILED;
  }
}

function mapDocxErrorCode(code: DocxErrorCode): ParserErrorCode {
  switch (code) {
    case DocxErrorCode.EMPTY_FILE:
      return ParserErrorCode.EMPTY_FILE;
    case DocxErrorCode.CORRUPTED_FILE:
      return ParserErrorCode.CORRUPTED_FILE;
    case DocxErrorCode.PARSE_ERROR:
      return ParserErrorCode.PARSE_FAILED;
  }
}

function mapTextErrorCode(code: TextErrorCode): ParserErrorCode {
  switch (code) {
    case TextErrorCode.EMPTY_FILE:
      return ParserErrorCode.EMPTY_FILE;
    case TextErrorCode.ENCODING_ERROR:
      return ParserErrorCode.ENCODING_ERROR;
    case TextErrorCode.PARSE_ERROR:
      return ParserErrorCode.PARSE_FAILED;
  }
}
