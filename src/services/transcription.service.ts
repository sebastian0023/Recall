import { GetTranscriptionJobCommand, type LanguageCode, StartTranscriptionJobCommand } from "@aws-sdk/client-transcribe";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { ApiError } from "../lib/apiError.js";
import { transcribe } from "../lib/aws.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { belongsTo, mediaFormatOf, objectExists, readObjectText, s3Uri, transcriptKey } from "../lib/storage.js";
import { parseTranscribeOutput, type TranscribeOutput } from "../lib/transcribe.js";

// Los trabajos que lanza el API se llaman recall-<recordingId>-<timestamp>. Los transcribeJobId de otro formato
// (p. ej. los del seed) no existen en Transcribe y nunca se consultan
const JOB_PREFIX = "recall-";
const POLL_INTERVAL_MS = 15_000;
const MAX_POLLS = 4 * 60 * 4; // ~4 horas, el máximo de audio que acepta Transcribe

interface RecordingRef {
    id: string;
    userId: string;
    s3Key: string;
    status: string;
    transcribeJobId: string | null;
    durationSec: number | null;
}

function jobNameFor(recordingId: string): string {
    return `${JOB_PREFIX}${recordingId}-${Date.now()}`;
}

export function isOurJob(jobId: string | null): jobId is string {
    return Boolean(jobId?.startsWith(JOB_PREFIX));
}

// Lanza el trabajo de Amazon Transcribe y deja la grabación en PROCESSING. El resultado se guarda
// cuando el trabajo termina (watchTranscription en segundo plano, o syncTranscription al consultar la grabación)
export async function startTranscription(recording: RecordingRef, hasTranscription: boolean, log: Logger) {
    if (recording.status === "PROCESSING") throw new ApiError(409, "Recording is already being processed");
    if (hasTranscription) throw new ApiError(409, "Recording already has a transcription");
    if (!belongsTo(recording.s3Key, recording.userId)) {
        throw new ApiError(400, "The recording s3Key was not uploaded with /recordings/upload-url for its owner");
    }
    const mediaFormat = mediaFormatOf(recording.s3Key);
    if (!mediaFormat) throw new ApiError(400, "Unsupported audio format");
    if (!(await objectExists(recording.s3Key))) {
        throw new ApiError(409, "The audio file is not in S3 yet; upload it with the URL from /recordings/upload-url");
    }

    const jobName = jobNameFor(recording.id);
    await transcribe.send(
        new StartTranscriptionJobCommand({
            TranscriptionJobName: jobName,
            LanguageCode: env.TRANSCRIBE_LANGUAGE as LanguageCode,
            MediaFormat: mediaFormat,
            Media: { MediaFileUri: s3Uri(recording.s3Key) },
            OutputBucketName: env.S3_BUCKET,
            OutputKey: transcriptKey(recording.id, jobName),
            // Identifica hasta 10 hablantes para separar la transcripción por quién habla
            Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: 10 },
        }),
    );
    log.info({ recordingId: recording.id, jobName }, "Transcription job started");

    const updated = await prisma.recording.update({
        where: { id: recording.id },
        data: { status: "PROCESSING", transcribeJobId: jobName, errorMessage: null },
    });
    watchTranscription(recording.id);
    return updated;
}

// Evita que dos consultas guarden la misma transcripción a la vez
const syncing = new Set<string>();

// Consulta el trabajo en Transcribe y, si terminó, guarda el resultado. Nunca lanza: un fallo de AWS
// solo se registra y la grabación sigue en PROCESSING para el siguiente intento.
// Regresa true si el trabajo ya terminó (bien o mal)
export async function syncTranscription(recording: RecordingRef, log: Logger = logger): Promise<boolean> {
    if (recording.status !== "PROCESSING" || !isOurJob(recording.transcribeJobId)) return true;
    if (syncing.has(recording.id)) return false;
    syncing.add(recording.id);

    const jobName = recording.transcribeJobId;
    try {
        const { TranscriptionJob: job } = await transcribe.send(
            new GetTranscriptionJobCommand({ TranscriptionJobName: jobName }),
        );
        const status = job?.TranscriptionJobStatus;

        if (status === "FAILED") {
            await prisma.recording.update({
                where: { id: recording.id },
                data: { status: "FAILED", errorMessage: job?.FailureReason?.slice(0, 1000) ?? "Transcription failed" },
            });
            log.warn({ recordingId: recording.id, jobName, reason: job?.FailureReason }, "Transcription job failed");
            return true;
        }
        if (status !== "COMPLETED") return false;

        const output = JSON.parse(await readObjectText(transcriptKey(recording.id, jobName))) as TranscribeOutput;
        const { fullText, segments } = parseTranscribeOutput(output);
        const lastEndMs = segments.at(-1)?.endMs ?? 0;

        // upsert: si la transcripción ya existe (otra consulta ganó la carrera) no falla
        await prisma.$transaction([
            prisma.transcription.upsert({
                where: { recordingId: recording.id },
                create: {
                    recordingId: recording.id,
                    language: env.TRANSCRIBE_LANGUAGE,
                    fullText: fullText || "(sin voz detectada)",
                    segments: segments as unknown as Prisma.InputJsonValue,
                },
                update: {},
            }),
            prisma.recording.update({
                where: { id: recording.id },
                data: {
                    status: "DONE",
                    errorMessage: null,
                    durationSec: recording.durationSec ?? Math.round(lastEndMs / 1000),
                },
            }),
        ]);
        log.info({ recordingId: recording.id, jobName, segments: segments.length }, "Transcription saved");
        return true;
    } catch (err) {
        log.error({ err, recordingId: recording.id, jobName }, "Could not sync the transcription job");
        return false;
    } finally {
        syncing.delete(recording.id);
    }
}

// Sondea el trabajo en segundo plano hasta que termine. Si el servidor se reinicia, resumePendingTranscriptions lo retoma
export function watchTranscription(recordingId: string) {
    let polls = 0;
    const tick = async () => {
        polls += 1;
        const recording = await prisma.recording.findUnique({ where: { id: recordingId } }).catch(() => null);
        if (!recording) return;
        const done = await syncTranscription(recording);
        if (!done && polls < MAX_POLLS) setTimeout(tick, POLL_INTERVAL_MS).unref();
    };
    setTimeout(tick, POLL_INTERVAL_MS).unref();
}

export async function resumePendingTranscriptions() {
    const pending = await prisma.recording.findMany({
        where: { status: "PROCESSING", transcribeJobId: { startsWith: JOB_PREFIX } },
        select: { id: true },
    });
    for (const { id } of pending) watchTranscription(id);
    if (pending.length > 0) logger.info({ count: pending.length }, "Resumed pending transcription jobs");
}
