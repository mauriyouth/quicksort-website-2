import { createOpenAI } from "@ai-sdk/openai";

/** Moonshot (Kimi) speaks the OpenAI Chat Completions protocol at this base URL. */
export const MOONSHOT_BASE_URL = "https://api.moonshot.ai/v1";

/**
 * Kimi models think by default; the assistant does not need it (slower, and
 * multi-turn tool calls would then have to echo reasoning back). Same setting
 * as the bank classifier (server/bank/classifier.ts). The AI SDK has no option
 * for this vendor field, so it is added to the JSON body here.
 */
export const withThinkingDisabled = (base: typeof fetch = fetch): typeof fetch => (input, init) => {
  if (typeof init?.body !== "string") return base(input, init);
  try {
    const body = JSON.parse(init.body);
    return base(input, { ...init, body: JSON.stringify({ ...body, thinking: { type: "disabled" } }) });
  } catch {
    return base(input, init);
  }
};

/** The assistant's chat model: the Kimi key and model saved in Administration → Kimi (Moonshot). */
export function kimiChatModel(settings: { apiKey: string; model: string }, base?: typeof fetch) {
  return createOpenAI({ name: "moonshot", apiKey: settings.apiKey, baseURL: MOONSHOT_BASE_URL, fetch: withThinkingDisabled(base) }).chat(settings.model);
}
