import type { Logger } from "pino";
import { env } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { ApiError } from "../lib/apiError.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { belongsTo, mediaFormatOf, transcriptKey } from "../lib/audio.js";
import { notifyRecordingStatus } from "../realtime/notifications.js";
import { assertS3Storage, exists, s3Uri } from "./storage.service.js";
import { getJob, readResult, startJob } from "./transcribe.client.js";

// Los trabajos que lanza el API se llaman recall-<recordingId>-<timestamp>. Los transcribeJobId de otro formato
// (p. ej. los del seed) no existen en Transcribe y nunca se consultan
const JOB_PREFIX = "recall-";
const POLL_INTERVAL_MS = 15_000;
const MAX_POLLS = 4 * 60 * 4; // ~4 horas, el máximo de audio que acepta Transcribe

interface RecordingRef {
    id: string;
    userId: string;
    s3Key: string | null;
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
    assertS3Storage("Transcription with Amazon Transcribe");
    if (recording.status === "PROCESSING") throw new ApiError(409, "Recording is already being processed");
    if (hasTranscription) throw new ApiError(409, "Recording already has a transcription");
    if (!recording.s3Key) throw new ApiError(409, "Recording has no audio yet");
    if (!belongsTo(recording.s3Key, recording.userId)) {
        throw new ApiError(400, "The recording s3Key was not uploaded with /recordings/upload-url for its owner");
    }
    const mediaFormat = mediaFormatOf(recording.s3Key);
    if (!mediaFormat) throw new ApiError(400, "Unsupported audio format");
    if (!(await exists(recording.s3Key, log))) {
        throw new ApiError(409, "The audio file is not in S3 yet; upload it with the URL from /recordings/upload-url");
    }

    const jobName = jobNameFor(recording.id);
    await startJob(
        {
            jobName,
            mediaFormat,
            mediaUri: s3Uri(recording.s3Key),
            outputBucket: env.S3_BUCKET,
            outputKey: transcriptKey(recording.id, jobName),
        },
        log,
    );
    log.info({ recordingId: recording.id, jobName }, "Transcription job started");

    const updated = await prisma.recording.update({
        where: { id: recording.id },
        data: { status: "PROCESSING", transcribeJobId: jobName, errorMessage: null },
    });
    notifyRecordingStatus(updated);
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
        const job = await getJob(jobName, log);

        if (job.status === "FAILED") {
            const failed = await prisma.recording.update({
                where: { id: recording.id },
                data: { status: "FAILED", errorMessage: job.failureReason?.slice(0, 1000) ?? "Transcription failed" },
            });
            notifyRecordingStatus(failed);
            log.warn({ recordingId: recording.id, jobName, reason: job.failureReason }, "Transcription job failed");
            return true;
        }
        if (job.status !== "COMPLETED") return false;

        const { fullText, segments } = await readResult(transcriptKey(recording.id, jobName), log);
        const lastEndMs = segments.at(-1)?.endMs ?? 0;

        // upsert: si la transcripción ya existe (otra consulta ganó la carrera) no falla
        const [, done] = await prisma.$transaction([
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
        notifyRecordingStatus(done);
        log.info({ recordingId: recording.id, jobName, segments: segments.length }, "Transcription saved");
        return true;
    } catch (err) {
        if (!(err instanceof ApiError)) log.error({ err, recordingId: recording.id, jobName }, "Could not sync the transcription job");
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
        const done = await syncTranscription(recording, logger.child({ recordingId }));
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
