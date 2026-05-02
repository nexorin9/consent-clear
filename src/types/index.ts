// ===== Enums =====

/** 风险类别 */
export enum RiskCategory {
  /** 手术风险 */
  SURGERY_RISK = "SURGERY_RISK",
  /** 麻醉风险 */
  ANESTHESIA = "ANESTHESIA",
  /** 并发症 */
  COMPLICATION = "COMPLICATION",
  /** 后遗症 */
  SEQUELAE = "SEQUELAE",
  /** 替代方案 */
  ALTERNATIVE = "ALTERNATIVE",
  /** 术中风险 */
  INTRAOPERATIVE = "INTRAOPERATIVE",
  /** 术后风险 */
  POSTOPERATIVE = "POSTOPERATIVE",
  /** 特殊风险（个体差异） */
  SPECIAL = "SPECIAL",
  /** 不可抗力 */
  FORCE_MAJEURE = "FORCE_MAJEURE",
  /** 其他/未分类 */
  OTHER = "OTHER",
}

/** 风险严重程度 */
export enum RiskSeverity {
  HIGH = "HIGH",
  MEDIUM = "MEDIUM",
  LOW = "LOW",
}

/** 解析器支持的文件类型 */
export enum FileType {
  PDF = "PDF",
  DOCX = "DOCX",
  TXT = "TXT",
}

/** LLM 模式 */
export enum LLMMode {
  /** 使用 LLM API */
  ENABLED = "ENABLED",
  /** 纯规则降级模式 */
  FALLBACK = "FALLBACK",
  /** 自动检测（有 key 则用 LLM，否则降级） */
  AUTO = "AUTO",
}

/** 日志级别 */
export enum LogLevel {
  DEBUG = "debug",
  INFO = "info",
  WARN = "warn",
  ERROR = "error",
}

// ===== Core Interfaces =====

/** 文档章节 */
export interface DocumentSection {
  /** 章节标题 */
  heading: string;
  /** 章节正文 */
  content: string;
  /** 子章节 */
  subsections?: DocumentSection[];
}

/** 知情同意结构化表单 */
export interface ConsentForm {
  /** 文档标题 */
  title: string;
  /** 原始全文 */
  content: string;
  /** 拆分后的章节 */
  sections: DocumentSection[];
  /** 文档元信息 */
  metadata?: DocumentMetadata;
}

/** 文档元信息 */
export interface DocumentMetadata {
  /** 医院名称 */
  hospital?: string;
  /** 科室 */
  department?: string;
  /** 患者姓名 */
  patientName?: string;
  /** 文档日期 */
  date?: string;
  /** 文件来源类型 */
  fileType?: FileType;
  /** 原始文件名 */
  originalFileName?: string;
  /** 总页数（仅 PDF） */
  pageCount?: number;
}

/** 风险条目 */
export interface RiskItem {
  /** 唯一标识 */
  id: string;
  /** 所属类别 */
  category: RiskCategory;
  /** 严重程度 */
  severity: RiskSeverity;
  /** 原文片段 */
  originalText: string;
  /** 通俗摘要（由 LLM 或规则生成） */
  summary: string;
  /** 患者确认勾选状态 */
  checked: boolean;
  /** 置信度（0–1） */
  confidence: number;
  /** 原文在文档中的位置 */
  position?: TextPosition;
  /** 类别是否经过人工修正 */
  categoryOverridden?: boolean;
}

/** 原文位置 */
export interface TextPosition {
  /** 章节索引 */
  sectionIndex: number;
  /** 在章节内的偏移字符数 */
  offset: number;
  /** 片段长度 */
  length: number;
}

/** 卡片渲染配置 */
export interface CardConfig {
  /** 是否显示原文对照 */
  showOriginal: boolean;
  /** 是否显示三句话摘要 */
  showSummary: boolean;
  /** 是否包含签名区 */
  includeSignature: boolean;
  /** 医院名称（显示在卡片头部） */
  hospitalName?: string;
  /** 颜色主题 */
  theme?: CardTheme;
  /** 风险条排序方式 */
  sortBy?: RiskSortBy;
}

/** 卡片主题 */
export interface CardTheme {
  /** 主色（十六进制） */
  primary: string;
  /** 高危色 */
  highRisk: string;
  /** 中危色 */
  mediumRisk: string;
  /** 低危色 */
  lowRisk: string;
  /** 背景色 */
  background: string;
}

/** 风险条排序方式 */
export enum RiskSortBy {
  /** 按严重程度（高危在前） */
  SEVERITY = "SEVERITY",
  /** 按类别分组 */
  CATEGORY = "CATEGORY",
  /** 按原文出现顺序 */
  ORIGINAL_ORDER = "ORIGINAL_ORDER",
}

// ===== Processing Interfaces =====

/** 引擎处理结果 */
export interface ProcessResult {
  /** 全部风险条目 */
  items: RiskItem[];
  /** 分类统计 */
  statistics: CategoryStatistics;
  /** 原始文本引用 */
  originalText: string;
  /** 处理耗时（ms） */
  processingTimeMs: number;
  /** 引擎版本 */
  engineVersion: string;
}

/** 分类统计 */
export interface CategoryStatistics {
  /** 总条目数 */
  total: number;
  /** 各严重程度计数 */
  bySeverity: Record<RiskSeverity, number>;
  /** 各类别计数 */
  byCategory: Record<RiskCategory, number>;
  /** 未分类条目数 */
  unclassified: number;
}

/** LLM 摘要结果 */
export interface SummarizedResult {
  /** 每条风险项的通俗摘要（与输入 RiskItem[] 一一对应） */
  itemSummaries: string[];
  /** 整篇文档的三句话极简摘要 */
  threeSentenceSummary: string;
  /** LLM 模式 */
  mode: LLMMode;
  /** Token 用量统计 */
  tokenUsage?: TokenUsage;
}

/** Token 用量 */
export interface TokenUsage {
  /** 输入 tokens */
  prompt: number;
  /** 输出 tokens */
  completion: number;
  /** 合计 */
  total: number;
  /** 估算成本（USD） */
  estimatedCostUSD?: number;
}

/** 渲染结果 */
export interface RenderResult {
  /** HTML 内容 */
  html: string;
  /** PDF 二进制 Buffer（若已生成） */
  pdfBuffer?: Buffer;
  /** 卡片标题 */
  title: string;
}

/** 解析结果 */
export interface ParseResult {
  /** 结构化表单 */
  form: ConsentForm;
  /** 解析耗时（ms） */
  parsingTimeMs: number;
  /** 源文件类型 */
  fileType: FileType;
}

// ===== API Types =====

/** API 标准响应包装 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: ApiError;
  requestId?: string;
}

/** API 错误信息 */
export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

/** POST /api/parse 请求体（文件通过 multer 中间件解析） */
export interface ParseApiRequest {
  // 文件通过 multer 中间件注入到 req.file，类型定义在运行时由 multer 保证
}

/** POST /api/parse 响应体 */
export interface ParseApiResponse {
  form: ConsentForm;
  parsingTimeMs: number;
  fileType: FileType;
  sessionId?: string;
}

/** POST /api/analyze 请求体 */
export interface AnalyzeApiRequest {
  /** 文本内容（直接传入） */
  text?: string;
  /** 或上一环节的 session ID */
  sessionId?: string;
}

/** POST /api/analyze 响应体 */
export interface AnalyzeApiResponse {
  items: RiskItem[];
  statistics: CategoryStatistics;
  processingTimeMs: number;
}

/** POST /api/summarize 请求体 */
export interface SummarizeApiRequest {
  items: RiskItem[];
  /** 会话标识 */
  sessionId?: string;
}

/** POST /api/summarize 响应体 */
export interface SummarizeApiResponse {
  itemSummaries: string[];
  threeSentenceSummary: string;
  mode: LLMMode;
  tokenUsage?: TokenUsage;
}

/** POST /api/render 请求体 */
export interface RenderApiRequest {
  items: RiskItem[];
  summary?: SummarizedResult;
  config?: Partial<CardConfig>;
}

/** POST /api/render 响应体 */
export interface RenderApiResponse {
  html: string;
  title: string;
}

/** 健康检查响应 */
export interface HealthCheckResponse {
  status: "ok" | "degraded" | "error";
  version: string;
  uptime: number;
  llmAvailable: boolean;
}

// ===== Engine Internal Types =====

/** 规则定义 */
export interface RuleDefinition {
  /** 规则名称 */
  name: string;
  /** 匹配类别 */
  category: RiskCategory;
  /** 关键词列表（任一命中即触发） */
  keywords: string[];
  /** 正则模式（可选，优先级高于关键词） */
  pattern?: RegExp;
  /** 优先级（数字越小优先级越高） */
  priority: number;
  /** 置信度贡献值（0–1） */
  confidenceScore: number;
  /** 规则说明 */
  description: string;
}

/** 句子片段（引擎内部使用） */
export interface SentenceFragment {
  /** 原始文本 */
  text: string;
  /** 在文档中的起始位置 */
  startOffset: number;
  /** 长度 */
  length: number;
  /** 所属章节索引 */
  sectionIndex: number;
}

/** 配置文件类型 */
export interface AppConfig {
  /** 服务端口 */
  port: number;
  /** LLM 配置 */
  llm: {
    mode: LLMMode;
    apiKey?: string;
    baseUrl: string;
    model: string;
    maxTokens: number;
    temperature: number;
    timeoutMs: number;
    retryCount: number;
  };
  /** 卡片默认配置 */
  card: CardConfig;
  /** 日志级别 */
  logLevel: LogLevel;
  /** 上传限制 */
  upload: {
    maxFileSizeMB: number;
    allowedExtensions: string[];
  };
}
