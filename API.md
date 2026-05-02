# ConsentClear API 文档

## 基础信息

- **Base URL**：`http://localhost:3000/api`
- **Content-Type**：`application/json`（除 `/api/parse` 为 `multipart/form-data` 外）
- **认证**：无需 API 令牌（LLM API key 通过服务端环境变量配置，不向客户端暴露）

## 完整调用流程

```
POST /api/parse       → 上传知情同意书文件，获取 sessionId + 结构化文本
      ↓
POST /api/analyze     → 风险拆分、分类、严重程度标记（支持 sessionId 或直接传入文本）
      ↓
POST /api/summarize   → (可选) LLM 辅助通俗摘要，或规则降级模式
      ↓
POST /api/render      → 生成 HTML 风险条对照卡
      ↓
GET  /api/export/:id/pdf  → (可选) 导出 PDF
```

---

## 全局约定

### 成功响应格式

```json
{
  "success": true,
  "data": { ... }
}
```

### 错误响应格式

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "请求参数校验失败",
    "details": [
      { "path": "items", "message": "风险条目列表不能为空", "code": "too_small" }
    ]
  }
}
```

### 通用错误码

| 状态码 | errorCode | 说明 |
|--------|-----------|------|
| 400 | VALIDATION_ERROR | 请求参数校验失败（Zod 校验，返回详细校验信息） |
| 400 | NO_FILE | 未上传文件 |
| 400 | EMPTY_FILE | 上传的文件内容为空 |
| 400 | INVALID_FILE_TYPE | 不支持的文件格式（仅接受 .pdf/.docx/.doc/.txt/.text） |
| 400 | UPLOAD_ERROR | 文件上传过程出错 |
| 400 | MISSING_INPUT | 缺少必要参数 |
| 404 | NOT_FOUND | 请求的资源不存在（未匹配路由） |
| 404 | SESSION_NOT_FOUND | 会话不存在或已过期（有效期 30 分钟） |
| 413 | FILE_TOO_LARGE | 文件大小超过限制 |
| 500 | INTERNAL_ERROR | 服务器内部错误（不向客户端暴露详细信息） |
| 503 | PDF_UNAVAILABLE | PDF 导出功能暂不可用（Puppeteer/Chrome 未就绪） |

---

## 端点详情

---

### GET /api/health

健康检查端点，返回服务状态和配置摘要。

#### 示例

```bash
curl http://localhost:3000/api/health
```

#### 响应 (200)

```json
{
  "status": "ok",
  "version": "1.0.0",
  "uptime": 123.45,
  "llmAvailable": false,
  "llmModel": "gpt-4o-mini",
  "maxFileSizeMB": 50
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| status | string | `ok` / `degraded` / `error` |
| version | string | 当前 API 版本 |
| uptime | number | 服务已运行秒数 |
| llmAvailable | boolean | LLM API 是否已配置（有 LLM_API_KEY 环境变量） |
| llmModel | string | 配置的 LLM 模型名称 |
| maxFileSizeMB | number | 上传文件大小上限（MB） |

---

### POST /api/parse

上传知情同意书文件并解析为结构化文本。解析结果通过 `sessionId` 暂存于服务端（30 分钟有效）。

#### 请求

`multipart/form-data`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| file | File | 是 | 知情同意书文件（支持 PDF/DOCX/TXT，最大 50MB） |

#### 示例

```bash
curl -X POST http://localhost:3000/api/parse \
  -F "file=@samples/sample01_thyroidectomy.txt"
```

#### 响应 (200)

```json
{
  "success": true,
  "data": {
    "form": {
      "title": "手术知情同意书",
      "content": "手术知情同意书\n\n患者姓名：张三\n性别：女\n年龄：52岁\n\n一、疾病诊断\n双侧甲状腺多发结节...",
      "sections": [
        {
          "heading": "一、疾病诊断",
          "content": "双侧甲状腺多发结节，部分伴有钙化，TI-RADS 4a 类，有手术指征。"
        },
        {
          "heading": "二、拟施手术名称",
          "content": "甲状腺次全切除术"
        }
      ],
      "metadata": {
        "fileName": "sample01_thyroidectomy.txt",
        "fileType": "TXT"
      }
    },
    "parsingTimeMs": 12,
    "fileType": "TXT",
    "sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
  }
}
```

#### 响应字段说明

| 字段 | 类型 | 说明 |
|------|------|------|
| form | ConsentForm | 结构化表单数据 |
| form.title | string | 文档标题 |
| form.content | string | 原始全文 |
| form.sections | DocumentSection[] | 拆分后的章节列表 |
| form.sections[].heading | string | 章节标题（如"一、疾病诊断"） |
| form.sections[].content | string | 章节正文 |
| form.sections[].subsections | DocumentSection[] | （可选）子章节 |
| form.metadata | DocumentMetadata | 文档元信息（文件名、格式等） |
| parsingTimeMs | number | 解析耗时（毫秒） |
| fileType | string | 文件类型：`PDF` / `DOCX` / `TXT` |
| sessionId | string | 会话 ID，用于后续 API 调用 |

#### 错误

| 状态码 | errorCode | 触发条件 |
|--------|-----------|----------|
| 400 | NO_FILE | 请求未包含 file 字段 |
| 400 | EMPTY_FILE | 文件内容为空（0 字节） |
| 400 | INVALID_FILE_TYPE | 文件扩展名不在白名单内 |
| 413 | FILE_TOO_LARGE | 文件超出 MAX_FILE_SIZE_MB |

---

### POST /api/analyze

对知情同意书文本进行风险拆分、分类和严重程度标记。

**输入方式**（二选一）：
- `sessionId`：引用 `/api/parse` 返回的会话 ID
- `text`：直接传入知情同意书全文

#### 请求

`application/json`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| text | string | 互斥 | 知情同意书全文（与 sessionId 二选一） |
| sessionId | string | 互斥 | /api/parse 返回的会话 ID（与 text 二选一） |

#### 示例（使用 sessionId）

```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"}'
```

#### 示例（直接传入文本）

```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"text": "手术知情同意书\n\n一、手术风险\n1. 术中可能发生大出血...\n2. 感染风险..."}'
```

#### 响应 (200)

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "risk_0_10",
        "category": "SURGERY_RISK",
        "severity": "HIGH",
        "originalText": "术中可能发生大出血，甲状腺血供丰富，出血量可达500-1000ml，需输血治疗。",
        "summary": "术中可能发生大出血，甲状腺血供丰富，出血量可达500-1000ml，需输血治疗。",
        "checked": false,
        "confidence": 0.95,
        "position": {
          "sectionIndex": 2,
          "offset": 30,
          "length": 42
        }
      },
      {
        "id": "risk_0_25",
        "category": "COMPLICATION",
        "severity": "MEDIUM",
        "originalText": "术后感染：切口感染率约1-3%，表现为红肿、渗液，需抗感染治疗和换药。",
        "summary": "术后感染：切口感染率约1-3%，表现为红肿、渗液，需抗感染治疗和换药。",
        "checked": false,
        "confidence": 0.85,
        "position": {
          "sectionIndex": 4,
          "offset": 15,
          "length": 38
        }
      }
    ],
    "statistics": {
      "total": 19,
      "bySeverity": { "HIGH": 6, "MEDIUM": 8, "LOW": 5 },
      "byCategory": {
        "SURGERY_RISK": 5,
        "ANESTHESIA": 4,
        "COMPLICATION": 4,
        "SEQUELAE": 4,
        "ALTERNATIVE": 2
      },
      "unclassified": 0
    },
    "processingTimeMs": 45
  }
}
```

#### 响应字段说明

| 字段 | 类型 | 说明 |
|------|------|------|
| items | RiskItem[] | 风险条目列表 |
| items[].id | string | 唯一标识（格式：`risk_{sectionIndex}_{offset}`） |
| items[].category | string | 风险类别枚举值（见下方） |
| items[].severity | string | 严重程度：`HIGH` / `MEDIUM` / `LOW` |
| items[].originalText | string | 原文片段 |
| items[].summary | string | 通俗摘要（初始为原文截取，调用 `/api/summarize` 后可更新） |
| items[].checked | boolean | 患者确认勾选状态（默认 false） |
| items[].confidence | number | 分类置信度（0–1） |
| items[].position | object | （可选）原文位置信息 |
| statistics | CategoryStatistics | 分类统计 |
| statistics.total | number | 总条目数 |
| statistics.bySeverity | object | 各严重程度计数，键为 `HIGH`/`MEDIUM`/`LOW` |
| statistics.byCategory | object | 各类别计数，键为风险类别枚举值 |
| statistics.unclassified | number | 未分类条目数 |
| processingTimeMs | number | 分析耗时（毫秒） |

#### 风险类别枚举

| 枚举值 | 中文名 | 说明 |
|--------|--------|------|
| SURGERY_RISK | 手术风险 | 手术操作本身的风险 |
| ANESTHESIA | 麻醉风险 | 麻醉药物和操作风险 |
| COMPLICATION | 并发症 | 术后可能出现并发症 |
| SEQUELAE | 后遗症 | 不可逆的后遗效应 |
| ALTERNATIVE | 替代方案 | 其他治疗方案及其风险 |
| INTRAOPERATIVE | 术中风险 | 手术过程中的风险 |
| POSTOPERATIVE | 术后风险 | 手术后恢复期风险 |
| SPECIAL | 特殊风险 | 基于患者个体差异的特殊风险 |
| FORCE_MAJEURE | 不可抗力 | 不可抗力/意外情况 |
| OTHER | 未分类 | 无法匹配到已知类别的条目 |

#### 错误

| 状态码 | errorCode | 触发条件 |
|--------|-----------|----------|
| 400 | VALIDATION_ERROR | 未提供 text 或 sessionId，或同时提供了两者 |
| 400 | MISSING_INPUT | 请求体缺少必要字段 |
| 404 | SESSION_NOT_FOUND | sessionId 无效或已过期（30 分钟有效期） |

---

### POST /api/summarize

为风险条目生成通俗易懂的摘要。支持两种模式：
- **LLM 模式**（`ENABLED`）：配置了 `LLM_API_KEY` 时，调用 LLM 生成高质量通俗摘要
- **降级模式**（`FALLBACK`）：未配置 LLM key 时，使用规则模板生成基础摘要

#### 请求

`application/json`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| items | RiskItem[] | 是 | 风险条目数组（至少 1 条） |
| docTitle | string | 否 | 文档标题，用于三句话摘要的上下文 |

#### 示例

```bash
curl -X POST http://localhost:3000/api/summarize \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "id": "risk_0_10",
        "category": "SURGERY_RISK",
        "severity": "HIGH",
        "originalText": "术中可能发生大出血，甲状腺血供丰富，出血量可达500-1000ml，需输血治疗。"
      },
      {
        "id": "risk_0_25",
        "category": "COMPLICATION",
        "severity": "MEDIUM",
        "originalText": "术后感染：切口感染率约1-3%，表现为红肿、渗液，需抗感染治疗和换药。"
      }
    ],
    "docTitle": "手术知情同意书"
  }'
```

#### 响应 (200) — 降级模式示例

```json
{
  "success": true,
  "data": {
    "itemSummaries": [
      "手术中可能出血较多，最多可达1000ml，必要时需要输血。",
      "手术后伤口有感染可能（发生率约1-3%），表现为红肿、渗液，需要用药和换药处理。"
    ],
    "threeSentenceSummary": "[未使用AI摘要，以下为规则模板生成]\n本同意书涉及的手术为：手术知情同意书。\n共识别 2 项风险，其中高危 1 项，中危 1 项，低危 0 项。\n请在签署前逐条确认理解，如有疑问请向医生咨询。",
    "mode": "FALLBACK",
    "tokenUsage": {
      "prompt": 580,
      "completion": 120,
      "total": 700
    },
    "qualityCheck": {
      "totalItems": 2,
      "summarizedCount": 2,
      "emptySummaries": 0,
      "veryShortSummaries": 0,
      "mode": "FALLBACK",
      "allSummarized": true
    }
  }
}
```

#### 响应字段说明

| 字段 | 类型 | 说明 |
|------|------|------|
| itemSummaries | string[] | 通俗摘要数组，与输入 items 顺序一一对应 |
| threeSentenceSummary | string | 整篇文档的三句话极简摘要 |
| mode | string | 当前模式：`ENABLED`（LLM）或 `FALLBACK`（规则降级） |
| tokenUsage | object | （仅 ENABLED 模式返回）Token 用量统计 |
| tokenUsage.prompt | number | 输入 tokens |
| tokenUsage.completion | number | 输出 tokens |
| tokenUsage.total | number | 合计 tokens |
| tokenUsage.estimatedCostUSD | number | （可选）估算成本（USD） |
| qualityCheck | object | 摘要质量自检结果 |
| qualityCheck.totalItems | number | 输入条目总数 |
| qualityCheck.summarizedCount | number | 成功生成摘要的条目数 |
| qualityCheck.emptySummaries | number | 空摘要数 |
| qualityCheck.veryShortSummaries | number | 过短摘要数（<10 字符） |
| qualityCheck.allSummarized | boolean | 是否全部条目都已生成摘要 |

#### 关于 LLM 配置与降级行为

LLM 模式的启用由服务端环境变量 `LLM_API_KEY` 控制：

- **配置 LLM_API_KEY**：自动使用 LLM 模式（`ENABLED`），生成更自然、更个性化的通俗摘要
- **未配置 LLM_API_KEY**：自动使用规则降级模式（`FALLBACK`），基于风险类别模板生成标准化摘要
- 两种模式下输出的数据结构完全一致，区别仅在于 `mode` 字段值和摘要质量

也可通过 `LLM_MODE` 环境变量强制指定模式：`ENABLED` / `FALLBACK` / `AUTO`（默认）。

#### 错误

| 状态码 | errorCode | 触发条件 |
|--------|-----------|----------|
| 400 | VALIDATION_ERROR | items 数组为空或条目缺少必填字段（id、originalText） |

---

### POST /api/render

将风险条目和摘要渲染为完整的 HTML 风险条对照卡。可选择同时生成 PDF。

#### 请求

`application/json`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| items | RiskItem[] | 是 | 风险条目数组（至少 1 条） |
| summary | SummarizedResult | 否 | 摘要结果（来自 /api/summarize），未提供时自动使用原文截取 |
| config | CardConfig (partial) | 否 | 卡片渲染配置 |
| config.showOriginal | boolean | 否 | 显示原文对照（默认 true） |
| config.showSummary | boolean | 否 | 显示三句话摘要（默认 true） |
| config.includeSignature | boolean | 否 | 包含签名区（默认 true） |
| config.sortBy | string | 否 | 排序方式：`SEVERITY` / `CATEGORY` / `ORIGINAL_ORDER`（默认 SEVERITY） |
| config.hospitalName | string | 否 | 医院名称（显示在卡片头部） |
| generatePdf | boolean | 否 | 是否同时生成 PDF（默认 false，需 Puppeteer 可用） |
| patientName | string | 否 | 患者姓名 |
| department | string | 否 | 科室名称 |
| date | string | 否 | 日期 |
| title | string | 否 | 卡片标题（默认取第一条风险原文前 30 字） |

#### 示例

```bash
curl -X POST http://localhost:3000/api/render \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "id": "risk_0",
        "category": "SURGERY_RISK",
        "severity": "HIGH",
        "originalText": "术中可能发生大出血，出血量可达500-1000ml。"
      }
    ],
    "summary": {
      "itemSummaries": ["手术中可能出血较多，必要时需要输血。"],
      "threeSentenceSummary": "这是一项甲状腺手术，主要风险为术中出血和术后感染，请逐条确认。",
      "mode": "FALLBACK"
    },
    "config": {
      "showOriginal": true,
      "showSummary": true,
      "includeSignature": true,
      "hospitalName": "XX市人民医院"
    },
    "patientName": "李四",
    "department": "普外科",
    "generatePdf": false
  }'
```

#### 响应 (200)

```json
{
  "success": true,
  "data": {
    "html": "<!DOCTYPE html><html lang=\"zh-CN\">...完整HTML卡片...",
    "title": "术中可能发生大出血，出血量可达500",
    "sessionId": "render_a1b2c3d4-e5f6-7890",
    "renderingTimeMs": 23,
    "pdfAvailable": false,
    "pdfBase64": null
  }
}
```

#### 响应字段说明

| 字段 | 类型 | 说明 |
|------|------|------|
| html | string | 自包含的完整 HTML 卡片（内联 CSS，可直接在浏览器打开） |
| title | string | 卡片标题 |
| sessionId | string | 渲染会话 ID，用于后续 PDF 导出 |
| renderingTimeMs | number | 渲染耗时（毫秒） |
| pdfAvailable | boolean | 是否同时生成了 PDF |
| pdfBase64 | string | （当 generatePdf=true 时）PDF 文件的 Base64 编码 |

#### 卡片模板结构

生成的 HTML 卡片包含以下区域：

```
┌──────────────────────────────────────┐
│  🏥 医院名称                          │
│  知情同意风险条对照卡                  │
├──────────────────────────────────────┤
│  📝 三句话摘要（蓝色高亮区）            │
│  「这是…… → 主要…… → 需要……」        │
├──────────────────────────────────────┤
│  ✅ 风险条列表                         │
│  ☐ [高危·红色] 术中出血…  [查看原文]   │
│  ☑ [中危·黄色] 术后感染…  [查看原文]   │
│  ☐ [低危·绿色] 轻微疼痛…  [查看原文]   │
├──────────────────────────────────────┤
│  📋 签名区                            │
│  医生：____ 患者：____ 日期：____      │
└──────────────────────────────────────┘
```

---

### GET /api/export/:id/pdf

导出已渲染的 HTML 卡片为 A4 PDF 文件。

#### 路径参数

| 参数 | 类型 | 说明 |
|------|------|------|
| id | string | `/api/render` 返回的 sessionId |

#### 示例

```bash
# 步骤 1：渲染卡片，获取 sessionId
SESSION_ID=$(curl -s -X POST http://localhost:3000/api/render \
  -H "Content-Type: application/json" \
  -d '{"items": [{"id":"r1","category":"SURGERY_RISK","severity":"HIGH","originalText":"示例风险"}]}' \
  | jq -r '.data.sessionId')

# 步骤 2：导出 PDF
curl -o card.pdf "http://localhost:3000/api/export/$SESSION_ID/pdf"
```

#### 响应

- **Content-Type**: `application/pdf`
- **Content-Disposition**: `attachment; filename*=UTF-8''{标题}_{日期}.pdf`
- **Cache-Control**: `private, max-age=3600`

直接返回 PDF 文件二进制流，非 JSON 格式。

#### PDF 规格

- 纸张：A4（纵向）
- 边距：上下 15mm，左右 10mm
- 中文支持：内嵌字体渲染
- 多页：自动分页
- 文件名格式：`{卡片标题}_{YYYYMMDD_HHmmss}.pdf`

#### 错误

| 状态码 | errorCode | 触发条件 |
|--------|-----------|----------|
| 404 | SESSION_NOT_FOUND | sessionId 无效或已过期（30 分钟有效期） |
| 503 | PDF_UNAVAILABLE | Puppeteer 未就绪（Chrome 未安装或首次运行时仍在下载） |

---

## 完整端到端流程示例

以下使用 `curl` 展示从文件上传到 PDF 导出的完整流程：

```bash
# 1️⃣ 环境变量
BASE="http://localhost:3000/api"

# 2️⃣ 上传并解析知情同意书
echo "=== Step 1: 解析文件 ==="
PARSE_RESP=$(curl -s -X POST "$BASE/parse" -F "file=@samples/sample01_thyroidectomy.txt")
SESSION_ID=$(echo "$PARSE_RESP" | jq -r '.data.sessionId')
echo "Session ID: $SESSION_ID"

# 3️⃣ 风险分析
echo "=== Step 2: 风险分析 ==="
ANALYZE_RESP=$(curl -s -X POST "$BASE/analyze" \
  -H "Content-Type: application/json" \
  -d "{\"sessionId\": \"$SESSION_ID\"}")
ITEMS=$(echo "$ANALYZE_RESP" | jq '.data.items')
echo "发现 $(echo "$ITEMS" | jq length) 条风险"

# 4️⃣ (可选) LLM 摘要
echo "=== Step 3: 摘要生成 ==="
SUMMARY_RESP=$(curl -s -X POST "$BASE/summarize" \
  -H "Content-Type: application/json" \
  -d "{\"items\": $ITEMS, \"docTitle\": \"手术知情同意书\"}")
SUMMARY=$(echo "$SUMMARY_RESP" | jq '.data')
echo "摘要模式: $(echo "$SUMMARY" | jq -r '.mode')"

# 5️⃣ 渲染卡片
echo "=== Step 4: 渲染卡片 ==="
RENDER_RESP=$(curl -s -X POST "$BASE/render" \
  -H "Content-Type: application/json" \
  -d "{\"items\": $ITEMS, \"summary\": $SUMMARY, \"patientName\": \"张三\", \"department\": \"普外科\"}")
RENDER_ID=$(echo "$RENDER_RESP" | jq -r '.data.sessionId')

# 6️⃣ (可选) 导出 PDF
echo "=== Step 5: 导出 PDF ==="
curl -s -o card.pdf "$BASE/export/$RENDER_ID/pdf"
echo "PDF 已保存: card.pdf"
```

---

## 数据模型

### RiskSeverity 严重程度

```typescript
enum RiskSeverity {
  HIGH   = "HIGH",    // 高危 — 死亡、致残、严重、永久损伤
  MEDIUM = "MEDIUM",  // 中危 — 需要干预的并发症
  LOW    = "LOW",     // 低危 — 轻微、短暂、少见不良反应
}
```

### RiskCategory 风险类别

```typescript
enum RiskCategory {
  SURGERY_RISK   = "SURGERY_RISK",    // 手术风险
  ANESTHESIA     = "ANESTHESIA",      // 麻醉风险
  COMPLICATION   = "COMPLICATION",    // 并发症
  SEQUELAE       = "SEQUELAE",        // 后遗症
  ALTERNATIVE    = "ALTERNATIVE",     // 替代方案
  INTRAOPERATIVE = "INTRAOPERATIVE",  // 术中风险
  POSTOPERATIVE  = "POSTOPERATIVE",   // 术后风险
  SPECIAL        = "SPECIAL",         // 特殊风险
  FORCE_MAJEURE  = "FORCE_MAJEURE",   // 不可抗力
  OTHER          = "OTHER",           // 未分类
}
```

### LLMMode

```typescript
enum LLMMode {
  ENABLED  = "ENABLED",   // 使用 LLM API 生成摘要
  FALLBACK = "FALLBACK",  // 纯规则降级模式
  AUTO     = "AUTO",      // 自动检测（有 key 用 LLM，否则降级）
}
```

---

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `3000` | 服务端口 |
| `LLM_API_KEY` | — | LLM API 密钥（留空自动降级为规则模式） |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | API 地址（兼容 OpenAI 格式的任意服务） |
| `LLM_MODEL` | `gpt-4o` | 模型名称 |
| `LLM_MAX_TOKENS` | `2048` | 最大输出 Token 数 |
| `LLM_TEMPERATURE` | `0.3` | 生成温度（0–2） |
| `LLM_TIMEOUT_MS` | `30000` | 请求超时（毫秒） |
| `LLM_RETRY_COUNT` | `2` | 失败重试次数（0–10） |
| `LLM_MODE` | `AUTO` | LLM 模式：`ENABLED` / `FALLBACK` / `AUTO` |
| `CARD_SHOW_ORIGINAL` | `true` | 卡片是否默认显示原文对照 |
| `CARD_SHOW_SUMMARY` | `true` | 卡片是否显示三句话摘要区域 |
| `CARD_INCLUDE_SIGNATURE` | `true` | 卡片是否包含签名区 |
| `CARD_SORT_BY` | `SEVERITY` | 风险条排序：`SEVERITY` / `CATEGORY` / `ORIGINAL_ORDER` |
| `CARD_HOSPITAL_NAME` | — | 医院名称（显示在卡片头部） |
| `LOG_LEVEL` | `info` | 日志级别：`debug` / `info` / `warn` / `error` |
| `LOG_DIR` | `logs` | 日志文件目录 |
| `LOG_FILE` | `false` | 是否同时输出日志到文件 |
| `MAX_FILE_SIZE_MB` | `50` | 上传文件大小上限（1–500 MB） |
| `ALLOWED_EXTENSIONS` | `.pdf,.docx,.doc,.txt,.text` | 允许上传的文件扩展名列表（逗号分隔） |

### LLM 配置最佳实践

```bash
# .env 示例
PORT=3000

# LLM 配置（使用 OpenAI 兼容 API）
LLM_API_KEY=sk-your-key-here
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
LLM_TEMPERATURE=0.3
LLM_MAX_TOKENS=2048

# 或使用兼容 OpenAI 格式的国内服务（如 DeepSeek、Qwen 等）
# LLM_BASE_URL=https://api.deepseek.com
# LLM_MODEL=deepseek-chat

# 未配置 LLM_API_KEY 时，系统自动使用规则降级模式
```

---

## 常见问题

### Q: LLM 摘要效果不理想怎么办？

尝试调整：
1. 更换更强的模型（如 `gpt-4o` → `gpt-4o`）
2. 降低 `LLM_TEMPERATURE`（如 0.1–0.2）使输出更稳定
3. 增大 `LLM_MAX_TOKENS` 使摘要更详细

### Q: PDF 导出失败？

1. 确认 Puppeteer 已安装：`npx puppeteer browsers install chrome`
2. 检查网络（首次运行需下载 Chromium）
3. 可先使用 `POST /api/render` 获取 HTML，再通过浏览器打印为 PDF

### Q: 如何本地测试？

```bash
# 安装依赖
npm install

# 构建
npm run build

# 启动服务
npm start

# 测试端点
curl http://localhost:3000/api/health
```
