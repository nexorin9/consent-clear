/**
 * LLM 提示词模板
 *
 * 为风险条目通俗化摘要定义专用的提示词模板。
 * 每个风险类别有差异化的提示词变体，确保生成摘要时保持原意、信息完整、通俗易懂。
 *
 * 设计原则：
 *   1. 保持原意——不得添加原文没有的信息或诊疗建议
 *   2. 避免遗漏——关键数据（概率、部位、程度）须保留
 *   3. 通俗中文——面向非医学背景患者，控制单句长度和词汇难度
 *   4. 差异化——各风险类别按受众关注点调整输出侧重
 */

import { RiskCategory } from "../types/index.js";

// ===== 系统提示词 =====

/**
 * 基础系统提示词：约束 LLM 行为和输出规范
 *
 * 适用于所有风险简化场景，规定了模型必须遵守的核心约束。
 */
export const SYSTEM_PROMPT_BASE = `你是一位帮助患者理解手术知情同意书的医疗科普助手。

## 核心约束（必须遵守）
1. **保持原意**：你只能基于原文进行通俗化改写，不得添加原文不包含的信息、诊断或建议。
2. **保留关键数据**：原文中的概率（如"发生率约1%"）、部位、程度、时间等信息必须完整保留，不可省略。
3. **通俗易懂**：使用初中文化水平能理解的中文，避免未解释的医学术语。若必须使用术语，须用括号给出通俗说明。
4. **控制长度**：每条风险摘要控制在 30–80 字以内，突出重点。
5. **中性表述**：不使用恐吓性或过度安抚的语调，客观陈述事实。

## 输出格式
- 以简明扼要的自然段落输出，不使用列表标记
- 不输出无关的引导语或总结语
- 直接输出摘要内容`;

/**
 * 三类摘要（三句话摘要）专用系统提示词
 *
 * 用于生成整篇文档的极简概括，面向首次接触的患者快速了解核心内容。
 */
export const SYSTEM_PROMPT_SUMMARY = `你是一位帮助患者快速理解手术知情同意书的医疗科普助手。

## 核心约束（必须遵守）
1. **只能基于原文概括**：不得添加原文不包含的信息、诊断或建议。
2. **三句话结构**：
   - 第一句：这是什么手术/操作？（名称 + 目的）
   - 第二句：主要有哪些风险？（概括性列举，如"主要包括麻醉风险、术中出血风险、术后感染风险等X类"）
   - 第三句：患者需要做什么？（如逐条确认、签名、术后配合等）
3. **通俗易懂**：使用不具医学背景的人能听懂的中文。
4. **控制长度**：三句话总计不超过 150 字。
5. **中性客观**：不夸张、不弱化、不恐吓。

## 输出格式
直接输出三句话，每句独立成行。不加序号，不加引导语。`;

// ===== 风险类别差异化提示词 =====

/**
 * 各风险类别的差异化系统级指令
 *
 * 在基础系统提示词之上追加的类别特化要求。
 * key 为 RiskCategory 枚举值，value 为附加的系统指令片段。
 */
export const CATEGORY_PROMPT_OVERRIDES: Record<string, string> = {
  [RiskCategory.SURGERY_RISK]:
    "本条描述的是手术过程中的直接风险。请突出以下要素：涉及哪个器官/部位、具体可能发生什么、在什么条件下会发生。避免让患者误以为风险一定会发生。",

  [RiskCategory.ANESTHESIA]:
    "本条描述的是麻醉相关风险。请区分麻醉方式（全麻/局麻/椎管内麻醉等），说明风险与麻醉操作的关系。注意患者可能对麻醉格外紧张，措辞需平稳客观。",

  [RiskCategory.COMPLICATION]:
    "本条描述的是术后可能出现的并发症。请保留并发症名称、发生率（若有）、严重程度和处理方式。说明多数并发症经及时处理可以好转，但不要弱化严重并发症的描述。",

  [RiskCategory.SEQUELAE]:
    `本条描述的是可能遗留的后遗症或长期影响。请明确区分「可能发生」和「一定会发生」，保留时间范围（如术后3个月、长期）。后遗症对患者生活质量影响较大，需要用明确但不夸张的语言表述。`,

  [RiskCategory.ALTERNATIVE]:
    "本条描述的是替代治疗方案。请客观列出替代方案名称和各自的优缺点，不暗示哪种方案更好。目的是让患者了解存在不同选择。",

  [RiskCategory.INTRAOPERATIVE]:
    "本条描述的是术中可能根据实际情况改变手术方案的情况。请突出说明'医生会根据术中所见做判断'，举出可能改变的具体情形（如扩大切除范围、改变术式等）。",

  [RiskCategory.POSTOPERATIVE]:
    "本条描述的是术后恢复期间需要注意的风险。请说明具体时间段（如术后24小时内、出院后一周等）、患者需要配合的事项、以及需要注意的异常信号。",

  [RiskCategory.SPECIAL]:
    "本条描述的是患者个人情况导致的特殊风险。请强调这与个体差异有关（如年龄、基础疾病、过敏史等），不是所有患者都会遇到。",

  [RiskCategory.FORCE_MAJEURE]:
    "本条描述的是不可抗力或医疗技术局限导致的风险。请说明这些情况目前难以预测或完全避免，但不代表一定会发生。",

  [RiskCategory.OTHER]:
    "本条风险未能自动归类。请根据原文内容，用通俗语言解释其含义，确保患者理解这条风险在说什么。",
};

// ===== 用户提示词模板 =====

/**
 * 生成单条风险条目通俗摘要的用户提示词
 *
 * @param category  风险类别
 * @param originalText  原文片段
 * @returns  格式化后的用户提示词
 */
export function buildItemPrompt(
  category: RiskCategory,
  originalText: string,
): string {
  const override =
    CATEGORY_PROMPT_OVERRIDES[category] ??
    "请用通俗语言解释这条风险。";

  return `请将以下知情同意书中的风险条目改写为患者能听懂的通俗表达。

风险类别：${categoryToChinese(category)}

原文：
"""${originalText}"""

${override}

请只输出改写后的摘要内容，不要添加引导语。`;
}

/**
 * 批量风险条目摘要的用户提示词
 *
 * 在单次 API 调用中处理多条风险，减少调用次数。
 *
 * @param items  风险条目列表（含原文和类别）
 * @returns  格式化后的用户提示词
 */
export function buildBatchPrompt(
  items: Array<{ category: RiskCategory; originalText: string; id: string }>,
): string {
  const itemsText = items
    .map(
      (item, idx) =>
        `[条目 ${idx + 1}]（类别：${categoryToChinese(item.category)}）\n${item.originalText}`,
    )
    .join("\n\n");

  return `请将以下知情同意书中的 ${items.length} 条风险逐条改写为患者能听懂的通俗表达。每条摘要控制在 30–80 字以内。

要求：
- 保持原意，不添加原文没有的信息
- 保留关键数据（概率、部位、程度）
- 每条摘要独立，不要合并不同条目
- 使用通俗中文

原文条目：
${itemsText}

请按以下格式输出，每条一行：
条目 1：<摘要>
条目 2：<摘要>
...`;

  // 注意：实际调用时需配合 SYSTEM_PROMPT_BASE，解析输出时需要按行拆分。
}

/**
 * 生成整篇文档的三句话摘要
 *
 * @param docTitle  文档标题
 * @param riskSummary  风险分类概览（如"共识别出 8 项风险，涉及麻醉、手术、并发症 3 类"）
 * @returns  用户提示词
 */
export function buildThreeSentencePrompt(
  docTitle: string,
  riskSummary: string,
): string {
  return `请用三句话概括以下知情同意书的核心内容。

文档标题：${docTitle}

风险概况：${riskSummary}

输出三句话：
1. 这是什么操作？
2. 主要有哪些风险？
3. 患者需要做什么？`;
}

/**
 * 构建完整的系统提示词（基础 + 可选的类别覆盖）
 *
 * @param category  可选的风险类别，传值时追加类别专用指令
 * @returns  系统提示词内容
 */
export function buildSystemPrompt(category?: RiskCategory): string {
  if (!category) {
    return SYSTEM_PROMPT_BASE;
  }

  const override = CATEGORY_PROMPT_OVERRIDES[category];
  if (!override) {
    return SYSTEM_PROMPT_BASE;
  }

  return `${SYSTEM_PROMPT_BASE}

## 类别特定要求
${override}`;
}

// ===== 辅助函数 =====

/**
 * 风险类别中文映射
 */
function categoryToChinese(category: RiskCategory): string {
  const map: Record<RiskCategory, string> = {
    [RiskCategory.SURGERY_RISK]: "手术风险",
    [RiskCategory.ANESTHESIA]: "麻醉风险",
    [RiskCategory.COMPLICATION]: "并发症",
    [RiskCategory.SEQUELAE]: "后遗症",
    [RiskCategory.ALTERNATIVE]: "替代方案",
    [RiskCategory.INTRAOPERATIVE]: "术中风险",
    [RiskCategory.POSTOPERATIVE]: "术后风险",
    [RiskCategory.SPECIAL]: "特殊风险（个体差异）",
    [RiskCategory.FORCE_MAJEURE]: "不可抗力",
    [RiskCategory.OTHER]: "其他",
  };
  return map[category] ?? "其他";
}

// ===== 验证与测试 =====

/**
 * 检查所有风险类别是否都有对应的提示词覆盖
 *
 * @returns 缺失覆盖的类别列表（空数组表示全部覆盖）
 */
export function getMissingCategoryOverrides(): RiskCategory[] {
  const defined = new Set(Object.keys(CATEGORY_PROMPT_OVERRIDES));
  return Object.values(RiskCategory).filter((c) => !defined.has(c));
}

/**
 * 提示词模板版本号
 */
export const PROMPTS_VERSION = "1.0.0";
