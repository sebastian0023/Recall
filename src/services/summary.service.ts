import Anthropic from "@anthropic-ai/sdk";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { bedrock } from "../lib/aws.js";
import { SYSTEM_PROMPTS } from "../lib/prompt.js";
import type { SummaryTemplate } from "../models/summary.model.js";
import type { TranscriptSegment } from "../models/transcription.model.js";

// Claude Haiku 4.5 tiene 200K tokens de contexto; este tope de caracteres deja margen para el prompt y la respuesta
const MAX_TRANSCRIPT_CHARS = 500_000;
const MAX_OUTPUT_TOKENS = 4096;

const FORMAT_RULES =
    "Usa solo información que aparezca en la transcripción; no inventes nombres, fechas ni cifras. " +
    "Si una sección no aplica, escribe «No se mencionó». " +
    "Formato: cada sección con un título «## Nombre» y viñetas «- ». Sin introducción ni despedida.";

function clock(ms: number): string {
    const total = Math.floor(ms / 1000);
    const minutes = Math.floor(total / 60);
    const seconds = String(total % 60).padStart(2, "0");
    return `${minutes}:${seconds}`;
}

// Con segmentos se manda quién habla y cuándo; si no hay, el texto completo
function transcriptText(fullText: string, segments: TranscriptSegment[] | null): string {
    if (!segments?.length) return fullText;
    return segments.map((s) => `[${clock(s.startMs)}] ${s.speaker}: ${s.text}`).join("\n");
}

export async function generateSummary(
    transcription: { fullText: string; segments: unknown },
    template: SummaryTemplate,
    log: Logger,
): Promise<string> {
    const transcript = transcriptText(transcription.fullText, transcription.segments as TranscriptSegment[] | null);
    if (transcript.length > MAX_TRANSCRIPT_CHARS) {
        throw new ApiError(422, "Transcription is too long to summarize");
    }

    let response: Anthropic.Message;
    try {
        response = await bedrock.messages.create({
            model: env.BEDROCK_MODEL_ID,
            max_tokens: MAX_OUTPUT_TOKENS,
            system: `${SYSTEM_PROMPTS[template]}\n\n${FORMAT_RULES}`,
            messages: [
                {
                    role: "user",
                    content: `<transcripcion>\n${transcript}\n</transcripcion>\n\nResume la transcripción anterior.`,
                },
            ],
        });
    } catch (err) {
        log.error({ err, model: env.BEDROCK_MODEL_ID }, "Bedrock request failed");
        if (err instanceof Anthropic.RateLimitError) throw new ApiError(503, "AI service is busy, try again in a moment");
        throw new ApiError(502, "AI service is unavailable");
    }

    log.info(
        {
            model: env.BEDROCK_MODEL_ID,
            template,
            stopReason: response.stop_reason,
            inputTokens: response.usage.input_tokens,
            outputTokens: response.usage.output_tokens,
        },
        "Summary generated",
    );
    if (response.stop_reason === "refusal") throw new ApiError(422, "The AI model declined to summarize this transcription");
    if (response.stop_reason === "max_tokens") log.warn({ template }, "Summary was cut at the token limit");

    const text = response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n")
        .trim();
    if (!text) throw new ApiError(502, "The AI model returned an empty summary");
    return text;
}
