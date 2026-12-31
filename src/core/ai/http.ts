import type { HttpProviderId } from "./config";
import { parseBaseUrl } from "./endpoint";
import { DraftError, cut, redact, redactKey, type Reply } from "./errors";
import type { Prompt } from "./prompt";

/** `headers` never include Authorization. The sender adds it from the saved key. */
export interface HttpRequestSpec {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
}

const MAX_OUTPUT_TOKENS = 8000;

export function buildHttpRequest(
  id: HttpProviderId,
  baseUrl: string,
  model: string,
  prompt: Prompt,
): HttpRequestSpec {
  const ep = parseBaseUrl(baseUrl);
  if (!ep.ok) throw new DraftError(ep.reason);
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  if (id === "anthropic") {
    headers["anthropic-version"] = "2026-10-21";
    return {
      url: `${ep.url}/v1/messages`,
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: prompt.system,
        messages: [{ role: "user", content: prompt.user }],
      }),
    };
  }

  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
  };
  if (id === "openai") {
    body.max_completion_tokens = MAX_OUTPUT_TOKENS;
    if (ep.host === "api.openai.com") body.store = false;
  } else {
    body.max_tokens = MAX_OUTPUT_TOKENS;
  }
  return { url: `${ep.url}/chat/completions`, method: "POST", headers, body: JSON.stringify(body) };
}

const NO_TEXT = "The server sent a reply with no text.";
const DECLINED = "The model declined to answer.";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorMessage(status: number, text: string, key: string | null): string {
  const parsed = parseJson(text);
  let message = text;
  if (isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === "string") {
    message = parsed.error.message;
  }
  const shown = cut(redact(message, key).trim(), 300);
  return `The server answered ${status}: ${shown === "" ? "no details" : shown}`;
}

function readAnthropic(body: Record<string, unknown>): Reply {
  if (body.stop_reason === "refusal") throw new DraftError(DECLINED);
  const blocks = Array.isArray(body.content) ? (body.content as unknown[]) : [];
  const text = blocks
    .filter(
      (b): b is Record<string, unknown> =>
        isRecord(b) && b.type === "text" && typeof b.text === "string",
    )
    .map((b) => b.text as string)
    .join("");
  if (text.trim() === "") throw new DraftError(NO_TEXT);
  return { text, truncated: body.stop_reason === "max_tokens" };
}

function readChat(body: Record<string, unknown>): Reply {
  const choice: unknown = Array.isArray(body.choices) ? body.choices[0] : undefined;
  if (!isRecord(choice)) throw new DraftError(NO_TEXT);
  const message = isRecord(choice.message) ? choice.message : {};
  let text = "";
  if (typeof message.content === "string") text = message.content;
  else if (Array.isArray(message.content)) {
    text = (message.content as unknown[])
      .map((p) => (isRecord(p) && typeof p.text === "string" ? p.text : ""))
      .join("");
  }
  if (text.trim() === "") {
    if (
      (typeof message.refusal === "string" && message.refusal !== "") ||
      choice.finish_reason === "content_filter"
    ) {
      throw new DraftError(DECLINED);
    }
    throw new DraftError(NO_TEXT);
  }
  return { text, truncated: choice.finish_reason === "length" };
}

export function parseHttpReply(
  id: HttpProviderId,
  status: number,
  text: string,
  key: string | null,
): Reply {
  if (status >= 400) throw new DraftError(errorMessage(status, text, key));
  const body = parseJson(text);
  if (!isRecord(body)) throw new DraftError(NO_TEXT);
  const reply = id === "anthropic" ? readAnthropic(body) : readChat(body);
  return { ...reply, text: redactKey(reply.text, key) };
}
