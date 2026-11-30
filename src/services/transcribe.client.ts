import { GetTranscriptionJobCommand, type LanguageCode, type MediaFormat, StartTranscriptionJobCommand, TranscribeClient } from "@aws-sdk/client-transcribe";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import { readObjectText } from "../lib/storage.js";
import type { TranscriptSegment } from "../models/transcription.model.js";
import { callExternal, invalidResponse } from "./external.js";

const client = new TranscribeClient({
    region: env.AWS_REGION,
    maxAttempts: env.AWS_MAX_ATTEMPTS,
    requestHandler: { requestTimeout: env.TRANSCRIBE_TIMEOUT_MS, connectionTimeout: env.TRANSCRIBE_TIMEOUT_MS },
});

export type TranscribeJobStatus = "QUEUED" | "IN_PROGRESS" | "COMPLETED" | "FAILED";

export interface StartJobInput {
    jobName: string;
    mediaFormat: MediaFormat;
    mediaUri: string;
    outputBucket: string;
    outputKey: string;
}

export async function startJob(input: StartJobInput, log: Logger): Promise<void> {
    await callExternal("transcribe", "StartTranscriptionJob", log, () =>
        client.send(
            new StartTranscriptionJobCommand({
                TranscriptionJobName: input.jobName,
                LanguageCode: env.TRANSCRIBE_LANGUAGE as LanguageCode,
                MediaFormat: input.mediaFormat,
                Media: { MediaFileUri: input.mediaUri },
                OutputBucketName: input.outputBucket,
                OutputKey: input.outputKey,
                Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: 10 },
            }),
        ),
    );
}

export async function getJob(jobName: string, log: Logger): Promise<{ status: TranscribeJobStatus; failureReason?: string }> {
    const { TranscriptionJob: job } = await callExternal("transcribe", "GetTranscriptionJob", log, () =>
        client.send(new GetTranscriptionJobCommand({ TranscriptionJobName: jobName })),
    );
    const status = job?.TranscriptionJobStatus;
    if (status !== "QUEUED" && status !== "IN_PROGRESS" && status !== "COMPLETED" && status !== "FAILED") {
        throw invalidResponse("transcribe", "GetTranscriptionJob", log, `unexpected job status: ${String(status)}`);
    }
    return { status, failureReason: job?.FailureReason };
}

interface TranscribeItem {
    type: "pronunciation" | "punctuation";
    start_time?: string;
    end_time?: string;
    speaker_label?: string;
    alternatives: { content: string }[];
}

interface TranscribeOutput {
    results: {
        transcripts: { transcript: string }[];
        items: TranscribeItem[];
    };
}

function isTranscribeOutput(value: unknown): value is TranscribeOutput {
    const results = (value as { results?: unknown } | null)?.results as { transcripts?: unknown; items?: unknown } | undefined;
    return Boolean(results && Array.isArray(results.transcripts) && Array.isArray(results.items));
}

export function parseTranscribeOutput(json: TranscribeOutput): { fullText: string; segments: TranscriptSegment[] } {
    const fullText = json.results.transcripts[0]?.transcript ?? "";
    const segments: TranscriptSegment[] = [];
    let current: TranscriptSegment | null = null;
    let lastSpeaker = "spk_0";

    for (const item of json.results.items) {
        const word = item.alternatives?.[0]?.content ?? "";

        if (item.type === "punctuation") {
            if (current) current.text += word;
            continue;
        }

        const speaker = item.speaker_label ?? lastSpeaker;
        const startMs = Math.round(Number(item.start_time) * 1000);
        const endMs = Math.round(Number(item.end_time) * 1000);

        if (!current || current.speaker !== speaker) {
            current = { speaker, startMs, endMs, text: word };
            segments.push(current);
        } else {
            current.text += ` ${word}`;
            current.endMs = endMs;
        }
        lastSpeaker = speaker;
    }

    return { fullText, segments };
}

export async function readResult(outputKey: string, log: Logger): Promise<{ fullText: string; segments: TranscriptSegment[] }> {
    const raw = await callExternal("s3", "GetTranscriptResult", log, () => readObjectText(outputKey));
    let json: unknown;
    try {
        json = JSON.parse(raw);
    } catch {
        throw invalidResponse("transcribe", "ReadResult", log, "result is not valid JSON");
    }
    if (!isTranscribeOutput(json)) throw invalidResponse("transcribe", "ReadResult", log, "result does not have results.transcripts and results.items");
    return parseTranscribeOutput(json);
}
