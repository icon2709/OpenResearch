// What a member's Messages request may contain. The hold placed before a
// request is only a true upper bound for what has been checked against
// Anthropic's pricing: one model, text, standard speed and region, and Claude
// Code's own (custom) tools. Everything else is refused before it is sent.
// To allow more, check its pricing first and extend this file and its tests.

/** The only model members may use. PreLab pins Claude Code to it (src/local/member.rs). */
export const ALLOWED_MODEL = "claude-opus-5-5";

// Top-level fields seen in Claude Code's requests, plus plain sampling and
// stop settings. None of them changes the price per token.
const ALLOWED_FIELDS = new Set([
  "model",
  "messages",
  "system",
  "tools",
  "tool_choice",
  "metadata",
  "max_tokens",
  "thinking",
  "context_management",
  "output_config",
  "stream",
  "stop_sequences",
  "temperature",
  "top_p",
  "top_k",
]);

// Fields known to raise the price or bill work the hold does not cover.
const PRICED_FIELDS = {
  speed: "빠른 모드",
  inference_geo: "미국 전용 처리",
  fallbacks: "다른 모델로 넘기기",
  mcp_servers: "MCP 서버 연결",
  container: "코드 실행 컨테이너",
  service_tier: "서비스 등급 지정",
};

const CONTENT_BLOCKS = new Set(["text", "thinking", "redacted_thinking", "tool_use", "tool_result"]);
const OUTPUT_CONFIG = new Set(["effort", "format"]);
// Betas Claude Code was seen sending (2.1.333), none of which changes the
// price. Any other beta is taken off the request before it is sent: removing a
// feature can only lower the cost, and a request that needed it fails as a
// free 400 instead of costing more than its hold.
const ALLOWED_BETAS = new Set([
  "claude-code-20250219",
  "interleaved-thinking-2025-05-14",
  "context-management-2025-06-27",
  "per-turn-control-2026-07-01",
  "mid-conversation-tool-changes-2026-07-01",
  "thinking-token-count-2026-05-13",
  "advanced-tool-use-2025-11-20",
  "effort-2025-11-24",
]);

/** The anthropic-beta header split into the betas that may be sent and those taken off. */
export function checkedBetas(header = "") {
  const betas = String(header).split(",").map((item) => item.trim()).filter(Boolean);
  return { kept: betas.filter((beta) => ALLOWED_BETAS.has(beta)), dropped: betas.filter((beta) => !ALLOWED_BETAS.has(beta)) };
}

const refuse = (what) => `PreLab 회원 계정에서는 아직 쓸 수 없는 요청입니다: ${what}. 운영자에게 문의해 주세요.`;

function textOnly(blocks) {
  return Array.isArray(blocks) && blocks.every((block) => block?.type === "text");
}

function contentProblem(content) {
  if (typeof content === "string") return undefined;
  if (!Array.isArray(content)) return "읽을 수 없는 메시지";
  for (const block of content) {
    const type = String(block?.type ?? "");
    if (!CONTENT_BLOCKS.has(type)) return `그림·문서 같은 글 아닌 내용(${type || "?"})`;
    if (type === "tool_result" && block.content !== undefined && typeof block.content !== "string" && !textOnly(block.content)) {
      return "도구 결과 속 그림·문서";
    }
  }
  return undefined;
}

/** Why a Messages request may not be sent for a member, in plain Korean, or undefined if it may. */
export function refusalFor(asked) {
  if (!asked || typeof asked !== "object" || Array.isArray(asked)) return refuse("읽을 수 없는 요청");
  if (asked.model !== ALLOWED_MODEL) return refuse(`Claude Opus 5.5 말고 다른 모델(${String(asked.model ?? "없음")})`);
  for (const field of Object.keys(asked)) {
    if (field in PRICED_FIELDS) return refuse(PRICED_FIELDS[field]);
    if (!ALLOWED_FIELDS.has(field)) return refuse(`확인하지 않은 옵션(${field})`);
  }
  if (asked.system !== undefined && typeof asked.system !== "string" && !textOnly(asked.system)) return refuse("글 아닌 시스템 지시");
  for (const tool of asked.tools ?? []) {
    if (tool?.type !== undefined && tool.type !== "custom") return refuse(`Claude Code 밖의 도구(${tool.type})`);
  }
  for (const message of asked.messages ?? []) {
    const problem = contentProblem(message?.content);
    if (problem) return refuse(problem);
  }
  for (const edit of asked.context_management?.edits ?? []) {
    if (!String(edit?.type ?? "").startsWith("clear_")) return refuse(`서버 쪽 대화 정리(${edit?.type ?? "?"})`);
  }
  for (const field of Object.keys(asked.output_config ?? {})) {
    if (!OUTPUT_CONFIG.has(field)) return refuse(`확인하지 않은 출력 설정(${field})`);
  }
  return undefined;
}

/** Whether a reply's usage is a single attempt by the allowed model, so its cost is known. */
export function knownReply(model, usage) {
  const attempts = usage?.iterations;
  return model === ALLOWED_MODEL
    && Number.isFinite(usage?.input_tokens)
    && Number.isFinite(usage?.output_tokens)
    && (!Array.isArray(attempts) || attempts.length <= 1);
}
