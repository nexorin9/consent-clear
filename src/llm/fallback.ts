/**
 * LLM 降级模式（纯规则运行）
 *
 * 当 LLM 不可用时，使用预定义的通俗化模板为每条风险条目生成摘要，
 * 确保在没有 AI 的情况下仍能输出完整的知情同意风险条对照卡。
 *
 * 设计原则：
 *   1. 模板中文通俗化——每个 RiskCategory 都有对应的模板化解释
 *   2. 关键数据保留——原文中的概率、部位、程度等通过占位传递到摘要
 *   3. 输出格式兼容——返回的 SummarizedResult 与 LLM 模式完全一致
 *   4. 可见标记——所有输出标记为 FALLBACK 模式，提示用户未使用 AI
 */

import { RiskCategory, RiskSeverity, LLMMode } from "../types/index.js";
import type { RiskItem, SummarizedResult } from "../types/index.js";

// ===== 版本号 =====

/** 降级模块版本 */
export const FALLBACK_VERSION = "1.0.0";

// ===== 风险类别模板化通俗解释 =====

/**
 * 每类风险的模板化通俗解释
 *
 * 这些模板面向非医学背景的患者，用日常语言解释该类别风险的含义。
 * 在无 LLM 时，模板 + 原文片段构成"通俗摘要"。
 */
const CATEGORY_EXPLANATIONS: Record<RiskCategory, string> = {
  [RiskCategory.SURGERY_RISK]:
    "手术风险：指在手术操作过程中可能发生的情况。医生会尽全力操作，但手术本身具有一定不确定性，可能涉及出血、损伤周围组织等。",

  [RiskCategory.ANESTHESIA]:
    "麻醉风险：指使用麻醉药物或麻醉操作期间可能出现的反应。不同麻醉方式（全麻、局麻、椎管内麻醉等）的风险有所不同，麻药对每个人的效果也存在个体差异。",

  [RiskCategory.COMPLICATION]:
    "并发症：指手术后可能出现的其他疾病或异常情况。多数并发症经及时处理可以好转，但部分严重并发症可能需要进一步治疗。",

  [RiskCategory.SEQUELAE]:
    "后遗症：指手术或疾病治愈后可能长期存在的身体影响。后遗症不一定发生，也不一定永久存在，具体需要根据康复情况观察。",

  [RiskCategory.ALTERNATIVE]:
    "替代方案：指除了当前计划的手术/治疗外，还有哪些其他治疗选择。不同的方案各有优缺点，患者可以根据自身情况与医生共同决定。",

  [RiskCategory.INTRAOPERATIVE]:
    "术中调整：指手术过程中医生可能根据实际发现（如病变范围、粘连程度等）临时调整手术方案。医生会在术前告知可能的变化，并在术中做出专业判断。",

  [RiskCategory.POSTOPERATIVE]:
    "术后恢复：指手术后恢复期间需要注意的事项和可能遇到的问题。包括伤口护理、引流管管理、康复锻炼等，需要患者配合完成。",

  [RiskCategory.SPECIAL]:
    "特殊风险：指与患者个人情况（年龄、基础疾病、过敏史、既往病史等）相关的个性化风险。不是所有患者都会遇到，与个体差异有关。",

  [RiskCategory.FORCE_MAJEURE]:
    "不可预见情况：指目前医疗技术难以预测或完全避免的情况，包括意外事件、个体特殊反应或医疗条件的客观局限。",

  [RiskCategory.OTHER]:
    "其他说明：本条内容涉及的风险或事项未能自动归类，请结合原文理解其具体含义。",
};

// ===== 单个条目摘要生成 =====

/**
 * 为单条风险条目生成规则版通俗摘要
 *
 * 策略：
 *   1. 选择类别对应的模板化解释首句
 *   2. 附加原文中的关键信息（概率、部位、程度等，通过引述原文保留）
 *   3. 控制长度在 30–80 字
 *
 * @param item  风险条目
 * @returns     通俗摘要文本
 */
export function buildItemFallbackSummary(item: RiskItem): string {
  const categoryExp = CATEGORY_EXPLANATIONS[item.category] ?? CATEGORY_EXPLANATIONS[RiskCategory.OTHER];
  const categoryShort = categoryExp.split("：")[0] ?? "风险";

  // 提取原文的前 30 个字符作为关键信息概要
  const originalSnippet = item.originalText.slice(0, 30).replace(/\s+/g, "").trim();
  const hasDetail = originalSnippet.length > 6;

  if (hasDetail) {
    return `${categoryShort}：${originalSnippet}${item.originalText.length > 30 ? "…" : ""}。请与医生确认详情。`;
  }

  // 原文太短或无实质内容，使用完整模板
  return categoryExp;
}

/**
 * 批量生成规则版摘要
 *
 * @param items  风险条目列表
 * @returns      摘要文本数组（与 items 一一对应）
 */
export function buildBatchFallbackSummaries(items: RiskItem[]): string[] {
  return items.map((item) => buildItemFallbackSummary(item));
}

// ===== 三句话摘要（规则版） =====

/**
 * 生成规则版的"三句话摘要"
 *
 * 第一句：这是什么操作？
 * 第二句：主要有哪些风险？
 * 第三句：患者需要做什么？
 *
 * @param docTitle        文档标题
 * @param items           风险条目列表
 * @param hospitalName    可选医院名称
 * @returns               三句话摘要文本（每句一行）
 */
export function buildThreeSentenceFallback(
  docTitle: string,
  items: RiskItem[],
  hospitalName?: string,
): string {
  // 第一句：操作名称
  const title = docTitle.trim() || "知情同意书";
  const hospitalPrefix = hospitalName ? `（${hospitalName}）` : "";
  const sentence1 = `您需要了解的医疗操作是：${title}${hospitalPrefix}。`;

  // 统计各类别数量
  const categoryCount = new Map<RiskCategory, number>();
  const severityCount = { high: 0, medium: 0, low: 0 };

  for (const item of items) {
    categoryCount.set(item.category, (categoryCount.get(item.category) ?? 0) + 1);
    if (item.severity === RiskSeverity.HIGH) severityCount.high++;
    else if (item.severity === RiskSeverity.MEDIUM) severityCount.medium++;
    else if (item.severity === RiskSeverity.LOW) severityCount.low++;
  }

  // 第二句：风险概括
  const total = items.length;
  const categoryList = [...categoryCount.entries()]
    .filter(([cat]) => cat !== RiskCategory.OTHER)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([cat, count]) => `${categoryToShortName(cat)}${count > 1 ? `（${count}项）` : ""}`)
    .join("、");

  let sentence2: string;
  if (total === 0) {
    sentence2 = "该文档中未识别出明确的风险条目，建议与医生当面沟通确认。";
  } else {
    const severityParts: string[] = [];
    if (severityCount.high > 0) severityParts.push(`其中需要重点关注的高危风险 ${severityCount.high} 项`);
    if (severityCount.medium > 0) severityParts.push(`中危风险 ${severityCount.medium} 项`);
    if (severityCount.low > 0) severityParts.push(`低危风险 ${severityCount.low} 项`);

    const categoryPart = categoryList ? `，涉及${categoryList}等方面` : "";
    sentence2 = `本次共识别出 ${total} 项风险条目${categoryPart}。${severityParts.join("，")}。`;
  }

  // 第三句：患者行动
  let sentence3: string;
  if (total === 0) {
    sentence3 = "请仔细阅读文档内容，如有疑问及时询问医护人员。";
  } else {
    sentence3 = "请您逐条阅读并确认已理解每项风险，确认后在对应条目上勾选并签名。如有不清楚的地方，随时请医生或护士进一步解释。";
  }

  return [sentence1, sentence2, sentence3].join("\n");
}

// ===== 主入口 =====

/**
 * 生成完整的降级模式摘要结果
 *
 * 纯规则运行，不调用任何外部 API。
 *
 * @param items       风险条目列表（来自规则引擎）
 * @param options     可选参数
 * @returns           与 LLM 模式完全一致的 SummarizedResult
 */
export function generateFallbackSummary(
  items: RiskItem[],
  options?: {
    /** 文档标题（用于三句话摘要） */
    docTitle?: string;
    /** 医院名称（用于三句话摘要） */
    hospitalName?: string;
    /** 是否包含降级标记文本（默认 true） */
    includeFallbackNote?: boolean;
  },
): SummarizedResult {
  const opts = {
    docTitle: "",
    hospitalName: undefined as string | undefined,
    includeFallbackNote: true,
    ...options,
  };

  // 生成每条摘要
  const itemSummaries = buildBatchFallbackSummaries(items);

  // 生成三句话摘要
  const baseThreeSentence = buildThreeSentenceFallback(
    opts.docTitle,
    items,
    opts.hospitalName,
  );

  const threeSentenceSummary = opts.includeFallbackNote
    ? `[未使用 AI 摘要，以下为规则模板生成]\n${baseThreeSentence}`
    : baseThreeSentence;

  return {
    itemSummaries,
    threeSentenceSummary,
    mode: LLMMode.FALLBACK,
  };
}

// ===== 辅助函数 =====

/**
 * 风险类别 → 中文短名称（用于三句话摘要的列举）
 */
function categoryToShortName(category: RiskCategory): string {
  const map: Record<RiskCategory, string> = {
    [RiskCategory.SURGERY_RISK]: "手术风险",
    [RiskCategory.ANESTHESIA]: "麻醉风险",
    [RiskCategory.COMPLICATION]: "并发症",
    [RiskCategory.SEQUELAE]: "后遗症",
    [RiskCategory.ALTERNATIVE]: "替代方案",
    [RiskCategory.INTRAOPERATIVE]: "术中调整",
    [RiskCategory.POSTOPERATIVE]: "术后恢复",
    [RiskCategory.SPECIAL]: "个体差异",
    [RiskCategory.FORCE_MAJEURE]: "不可预见",
    [RiskCategory.OTHER]: "其他",
  };
  return map[category] ?? "其他";
}

/**
 * 获取指定类别的模板化通俗解释
 *
 * @param category  风险类别
 * @returns         通俗解释文本
 */
export function getCategoryExplanation(category: RiskCategory): string {
  return CATEGORY_EXPLANATIONS[category] ?? CATEGORY_EXPLANATIONS[RiskCategory.OTHER];
}

/**
 * 获取所有类别的模板化通俗解释
 *
 * @returns  类别 → 解释 映射
 */
export function getAllCategoryExplanations(): Record<RiskCategory, string> {
  return { ...CATEGORY_EXPLANATIONS };
}

/**
 * 降级模式检测：判断一组摘要是否来自降级模式
 *
 * 如果所有摘要都与模板中的首句模式匹配，则可以认为来自降级模式。
 *
 * @param itemSummaries  摘要文本数组
 * @returns              是否判定为降级模式
 */
export function isFallbackSummary(itemSummaries: string[]): boolean {
  if (itemSummaries.length === 0) return false;

  // 检查是否大部分摘要以类别短名开头
  const categoryShortNames = new Set(
    Object.values(RiskCategory).map((cat) => {
      const exp = CATEGORY_EXPLANATIONS[cat] ?? "";
      return exp.split("：")[0] ?? "";
    }),
  );

  let matchCount = 0;
  for (const summary of itemSummaries) {
    for (const name of categoryShortNames) {
      if (name && summary.startsWith(name)) {
        matchCount++;
        break;
      }
    }
  }

  // 超过半数的摘要匹配模板格式，判定为降级模式
  return matchCount > itemSummaries.length / 2;
}
