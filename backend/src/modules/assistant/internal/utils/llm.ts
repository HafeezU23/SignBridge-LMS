/**
 * Multi-round tool-calling LLM runner for EduPercept's assistant (Gemini primary/fallback -> Groq).
 */
import { config, logger } from "../../../../shared/index.js";
import type { AssistantReply } from "../constants/assistant.js";

const MAX_ROUNDS = 5;
const CALL_TIMEOUT_MS = 12_000;
const MAX_TOOL_JSON = 24_000;

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
}

export type ToolOutcome = { data: unknown } | { final: AssistantReply };

export interface ChatTurn {
  from: "you" | "assistant";
  text: string;
}

export interface AgentInput {
  system: string;
  history: ChatTurn[];
  text: string;
  tools: ToolDeclaration[];
  execute(name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
}

export interface AgentResult {
  reply: AssistantReply;
  provider: string;
  tools: string[];
}

export type AgentRunnerFn = (input: AgentInput) => Promise<AgentResult | null>;

type Provider = { name: string; run(input: AgentInput, used: string[]): Promise<AssistantReply | null> };

export function plainText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[*-]\s+/gm, "• ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 1500);
}

const toolJson = (value: unknown) => {
  const json = JSON.stringify(value ?? null);
  return json.length > MAX_TOOL_JSON ? JSON.stringify({ text: json.slice(0, MAX_TOOL_JSON), note: "cut short" }) : json;
};

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response.json();
}

type GeminiPart = { text?: string; thought?: boolean; functionCall?: { name: string; args?: Record<string, unknown>; id?: string } };
type GeminiContent = { role: "user" | "model"; parts: (GeminiPart | Record<string, unknown>)[] };

function gemini(model: string, key: string): Provider {
  return {
    name: model,
    async run(input, used) {
      const contents: GeminiContent[] = [
        ...input.history.map((t): GeminiContent => ({ role: t.from === "you" ? "user" : "model", parts: [{ text: t.text }] })),
        { role: "user", parts: [{ text: input.text }] },
      ];
      for (let round = 0; round <= MAX_ROUNDS; round++) {
        const json = (await postJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          { "x-goog-api-key": key },
          {
            systemInstruction: { parts: [{ text: input.system }] },
            contents,
            tools: [{ functionDeclarations: input.tools }],
            toolConfig: { functionCallingConfig: { mode: round === MAX_ROUNDS ? "NONE" : "AUTO" } },
            generationConfig: { temperature: 0.3, maxOutputTokens: 4096 },
          }
        )) as { candidates?: { content?: GeminiContent }[] };
        const content = json.candidates?.[0]?.content;
        const parts = (content?.parts ?? []) as GeminiPart[];
        const calls = parts.filter((p) => p.functionCall);
        if (!calls.length) {
          const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("");
          return text.trim() ? { say: plainText(text), via: "ai" } : null;
        }
        contents.push(content!);
        const answers: Record<string, unknown>[] = [];
        for (const { functionCall } of calls) {
          used.push(functionCall!.name);
          const outcome = await input.execute(functionCall!.name, functionCall!.args ?? {});
          if ("final" in outcome) return outcome.final;
          answers.push({
            functionResponse: {
              name: functionCall!.name,
              ...(functionCall!.id ? { id: functionCall!.id } : {}),
              response: { result: JSON.parse(toolJson(outcome.data)) },
            },
          });
        }
        contents.push({ role: "user", parts: answers });
      }
      return null;
    },
  };
}

type GroqMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};

function groq(model: string, key: string): Provider {
  return {
    name: model,
    async run(input, used) {
      const messages: GroqMessage[] = [
        { role: "system", content: input.system },
        ...input.history.map((t): GroqMessage => ({ role: t.from === "you" ? "user" : "assistant", content: t.text })),
        { role: "user", content: input.text },
      ];
      for (let round = 0; round <= MAX_ROUNDS; round++) {
        const json = (await postJson(
          "https://api.groq.com/openai/v1/chat/completions",
          { Authorization: `Bearer ${key}` },
          {
            model,
            temperature: 0.3,
            max_tokens: 1500,
            messages,
            tools: input.tools.map((t) => ({ type: "function", function: t })),
            tool_choice: round === MAX_ROUNDS ? "none" : "auto",
          }
        )) as { choices?: { message?: GroqMessage }[] };
        const message = json.choices?.[0]?.message;
        if (!message) return null;
        if (!message.tool_calls?.length) return message.content?.trim() ? { say: plainText(message.content), via: "ai" } : null;
        messages.push({ role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls });
        for (const call of message.tool_calls) {
          used.push(call.function.name);
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
          } catch {
            // bad JSON from model: pass empty args
          }
          const outcome = await input.execute(call.function.name, args);
          if ("final" in outcome) return outcome.final;
          messages.push({ role: "tool", tool_call_id: call.id, content: toolJson(outcome.data) });
        }
      }
      return null;
    },
  };
}

let testRunner: AgentRunnerFn | null = null;
export const setAgentRunnerForTests = (fn: AgentRunnerFn | null): void => {
  testRunner = fn;
};

export function llmProviders(): Provider[] {
  const list: Provider[] = [];
  if (config.ai.geminiApiKey) {
    list.push(gemini(config.ai.geminiModel, config.ai.geminiApiKey));
    if (config.ai.geminiFallbackModel && config.ai.geminiFallbackModel !== config.ai.geminiModel) {
      list.push(gemini(config.ai.geminiFallbackModel, config.ai.geminiApiKey));
    }
  }
  if (config.ai.groqApiKey) list.push(groq(config.ai.groqChatModel, config.ai.groqApiKey));
  return list;
}

export const isLlmConfigured = () => Boolean(testRunner) || llmProviders().length > 0;

export async function runAgent(input: AgentInput): Promise<AgentResult | null> {
  if (testRunner) return testRunner(input);
  for (const provider of llmProviders()) {
    const used: string[] = [];
    try {
      const reply = await provider.run(input, used);
      if (reply) return { reply, provider: provider.name, tools: used };
      logger.info({ provider: provider.name }, "assistant model gave no answer");
    } catch (error) {
      logger.warn({ provider: provider.name, err: error instanceof Error ? error.message : String(error) }, "assistant model failed, trying next");
    }
  }
  return null;
}
