import type { Logger } from "pino";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { prisma } from "../lib/prisma.js";
import { notifySummaryCreated } from "../realtime/notifications.js";
import type { SummaryTemplate } from "../models/summary.model.js";
import type { TranscriptSegment } from "../models/transcription.model.js";
import { summarize } from "./bedrock.client.js";
import { invalidResponse } from "./external.js";

// Claude Haiku 4.5 tiene 200K tokens de contexto; este tope de caracteres deja margen para el prompt y la respuesta
const MAX_TRANSCRIPT_CHARS = 500_000;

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

export async function saveSummary(recording: { id: string; userId: string }, template: SummaryTemplate, content: string) {
    const summary = await prisma.summary.create({ data: { recordingId: recording.id, template, content } });
    notifySummaryCreated(summary, recording);
    return summary;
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

    const result = await summarize(transcript, template, log);

    log.info(
        {
            model: env.BEDROCK_MODEL_ID,
            template,
            stopReason: result.stopReason,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
        },
        "Summary generated",
    );
    if (result.stopReason === "refusal") throw new ApiError(422, "The AI model declined to summarize this transcription");
    if (result.stopReason === "max_tokens") log.warn({ template }, "Summary was cut at the token limit");

    if (!result.text) throw invalidResponse("bedrock", "InvokeModel", log, "empty summary");
    return result.text;
}
