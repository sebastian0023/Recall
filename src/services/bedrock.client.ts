import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import { FORMAT_RULES, SYSTEM_PROMPTS } from "../lib/prompt.js";
import type { SummaryTemplate } from "../models/summary.model.js";
import { callExternal, invalidResponse } from "./external.js";

const client = new AnthropicBedrock({
    awsRegion: env.AWS_REGION,
    timeout: env.BEDROCK_TIMEOUT_MS,
    maxRetries: env.BEDROCK_MAX_RETRIES,
    ...(env.BEDROCK_BASE_URL && { baseURL: env.BEDROCK_BASE_URL }),
});

const MAX_OUTPUT_TOKENS = 4096;

export interface SummaryResult {
    text: string;
    stopReason: string | null;
    inputTokens: number;
    outputTokens: number;
}

export async function summarize(transcript: string, template: SummaryTemplate, log: Logger): Promise<SummaryResult> {
    const response = await callExternal("bedrock", "InvokeModel", log, () =>
        client.messages.create({
            model: env.BEDROCK_MODEL_ID,
            max_tokens: MAX_OUTPUT_TOKENS,
            system: `${SYSTEM_PROMPTS[template]}\n\n${FORMAT_RULES}`,
            messages: [
                {
                    role: "user",
                    content: `<transcripcion>\n${transcript}\n</transcripcion>\n\nResume la transcripción anterior.`,
                },
            ],
        }),
    );

    if (!Array.isArray(response?.content)) throw invalidResponse("bedrock", "InvokeModel", log, "response has no content");
    const text = response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n")
        .trim();

    return {
        text,
        stopReason: response.stop_reason ?? null,
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
    };
}
