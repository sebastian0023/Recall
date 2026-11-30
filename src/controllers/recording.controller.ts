import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { assertAwsEnabled } from "../lib/aws.js";
import { assertCanAccess, currentUser, isAdmin } from "../lib/permissions.js";
import { prisma } from "../lib/prisma.js";
import { belongsTo, newAudioKey, transcriptPrefix } from "../lib/audio.js";
import { toPublicFile } from "../models/file.model.js";
import {
    attachRecordingAudio,
    audioUrl,
    deleteRecordingAudio,
    recordingAudioOf,
    removeStoredFiles,
    signedFileUrl,
    storageConfigured,
    withPublicAudio,
} from "../services/file.service.js";
import { createUploadUrl as signUploadUrl, list } from "../services/storage.service.js";
import type { CreateRecordInput, RecordingStatus, UpdateRecordInput } from "../models/recording.model.js";
import type { SummaryTemplate } from "../models/summary.model.js";
import { toPublicUser } from "../models/user.model.js";
import { notifySummaryReady } from "./summary.controller.js";
import { generateSummary } from "../services/summary.service.js";
import { startTranscription, syncTranscription } from "../services/transcription.service.js";

const RECORDING_DETAIL = {
    user: true,
    audioFile: true,
    transcription: true,
    summaries: { orderBy: { createdAt: "asc" } },
} as const;

async function findRecordingOr404(id: string, req: Request) {
    const recording = await prisma.recording.findUnique({ where: { id }, include: RECORDING_DETAIL });
    if (!recording) throw new ApiError(404, "Recording not found");
    assertCanAccess(currentUser(req), recording.userId);
    return recording;
}

export async function requireRecordingAccess(req: Request, _res: Response, next: NextFunction) {
    const recording = await prisma.recording.findUnique({ where: { id: req.params.id as string }, select: { userId: true } });
    if (!recording) throw new ApiError(404, "Recording not found");
    assertCanAccess(currentUser(req), recording.userId);
    next();
}

export async function uploadRecordingAudio(req: Request, res: Response) {
    const recording = await prisma.recording.findUnique({ where: { id: req.params.id as string } });
    if (!recording) throw new ApiError(404, "Recording not found");
    const { file, replaced } = await attachRecordingAudio(recording, req.upload!, req.log);

    res.status(201).json({
        data: toPublicFile(file, audioUrl(recording.id)),
        message: replaced ? "Recording audio replaced" : "Recording audio uploaded",
    });
}

export async function getRecordingAudio(req: Request, res: Response) {
    const recording = await findRecordingOr404(req.params.id as string, req);
    const audio = recordingAudioOf(recording);
    if (!audio) throw new ApiError(404, "Recording has no audio");

    const download = (res.locals.query as { download?: boolean } | undefined)?.download ?? false;
    const url = await signedFileUrl(audio, { download }, req.log);
    res.setHeader("Cache-Control", "private, no-store");
    res.redirect(302, url);
}

export async function deleteRecordingAudioHandler(req: Request, res: Response) {
    const recording = await findRecordingOr404(req.params.id as string, req);
    await deleteRecordingAudio(recording, req.log);
    res.status(204).send();
}

// Si la grabación sigue en PROCESSING, consulta a Transcribe antes de responder para devolver el estado al día
async function findFreshRecordingOr404(id: string, req: Request) {
    const recording = await findRecordingOr404(id, req);
    if (recording.status !== "PROCESSING" || !env.AWS_ENABLED) return recording;
    const finished = await syncTranscription(recording, req.log);
    return finished ? findRecordingOr404(id, req) : recording;
}

// toPublicUser quita passwordHash del usuario relacionado (segunda capa; Prisma ya lo omite)
function toPublicRecording<T extends { id: string; user?: Parameters<typeof toPublicUser>[0]; audioFile?: Parameters<typeof withPublicAudio>[0]["audioFile"] }>(
    recording: T,
) {
    const withAudio = withPublicAudio(recording);
    return recording.user ? { ...withAudio, user: toPublicUser(recording.user) } : withAudio;
}

export async function getRecordings(req: Request, res: Response) {
    // Filtros opcionales ya validados por el middleware (?status=&userId=)
    const { status, userId } = res.locals.query as { status?: RecordingStatus; userId?: string };
    const user = currentUser(req);
    if (userId) assertCanAccess(user, userId);

    const recordings = await prisma.recording.findMany({
        where: { status, userId: isAdmin(user) ? userId : user.id },
        orderBy: { createdAt: "desc" },
        include: {
            user: true,
            audioFile: true,
            _count: { select: { summaries: true } },
        },
    });

    res.status(200).json({
        data: recordings.map(toPublicRecording),
        message: "Recordings list",
    });
}

export async function getRecordingById(req: Request, res: Response) {
    const recording = await findFreshRecordingOr404(req.params.id as string, req);

    res.status(200).json({
        data: toPublicRecording(recording),
        message: "Recording found",
    });
}

// Rutas anidadas: GET /recordings/:id/summaries y GET /recordings/:id/transcription
export async function getRecordingSummaries(req: Request, res: Response) {
    const recording = await findRecordingOr404(req.params.id as string, req);

    res.status(200).json({
        data: recording.summaries,
        message: "Recording summaries",
    });
}

export async function getRecordingTranscription(req: Request, res: Response) {
    const recording = await findFreshRecordingOr404(req.params.id as string, req);
    if (!recording.transcription) throw new ApiError(404, "Transcription not found");

    res.status(200).json({
        data: recording.transcription,
        message: "Recording transcription",
    });
}

export async function createRecording(req: Request, res: Response) {
    const { userId, title, s3Key, durationSec } = req.body as CreateRecordInput;
    const user = currentUser(req);
    const ownerId = userId ?? user.id;
    assertCanAccess(user, ownerId);

    const owner = await prisma.user.findUnique({ where: { id: ownerId } });
    if (!owner) throw new ApiError(404, "User not found");

    const recording = await prisma.recording.create({
        data: { userId: ownerId, title, s3Key, durationSec },
    });

    res.status(201).json({
        data: recording,
        message: "Recording created",
    });
}

export async function updateRecording(req: Request, res: Response) {
    const { title, s3Key, durationSec, status, errorMessage } = req.body as UpdateRecordInput;
    const id = req.params.id as string;
    await findRecordingOr404(id, req);

    const recording = await prisma.recording.update({
        where: { id },
        data: { title, s3Key, durationSec, status, errorMessage },
    });

    res.status(200).json({
        data: recording,
        message: "Recording updated",
    });
}

// Política de borrado: borrado físico en cascada hecho en el código (sin triggers ni ON DELETE CASCADE).
// Se eliminan summaries y transcription de la grabación y luego la grabación, todo en una transacción.
// El audio y el JSON de Transcribe se borran de S3 después; si falla, la grabación ya no existe y solo queda un warn
export async function deleteRecording(req: Request, res: Response) {
    const id = req.params.id as string;
    const recording = await findRecordingOr404(id, req);

    const audioFile = recording.audioFileId ? await prisma.fileAsset.findUnique({ where: { id: recording.audioFileId } }) : null;

    await prisma.$transaction([
        prisma.summary.deleteMany({ where: { recordingId: id } }),
        prisma.transcription.deleteMany({ where: { recordingId: id } }),
        prisma.recording.delete({ where: { id } }),
        ...(audioFile ? [prisma.fileAsset.delete({ where: { id: audioFile.id } })] : []),
    ]);

    // Solo se borra audio subido con upload-url para el dueño (nunca una llave ajena que alguien escribió a mano)
    const keys = storageConfigured() ? await list(transcriptPrefix(id), req.log).catch(() => [] as string[]) : [];
    if (recording.s3Key && belongsTo(recording.s3Key, recording.userId)) keys.push(recording.s3Key);
    if (audioFile && !keys.includes(audioFile.key)) keys.push(audioFile.key);
    await removeStoredFiles(keys, req.log, { recordingId: id, fileId: audioFile?.id });

    res.status(204).send();
}

// Paso 1 para subir audio: devuelve una URL firmada para hacer PUT del archivo directo a S3 y la s3Key que luego
// se manda en POST /recordings. La llave queda bajo recordings/<userId>/ del usuario que la pide
export async function createUploadUrl(req: Request, res: Response) {
    const { filename, contentType } = req.body as { filename: string; contentType: string };
    const s3Key = newAudioKey(currentUser(req).id, filename);
    const upload = await signUploadUrl(s3Key, contentType, req.log);

    res.status(201).json({
        data: { uploadUrl: upload.uploadUrl, s3Key, expiresIn: upload.expiresIn, method: "PUT", headers: { "Content-Type": contentType } },
        message: "Upload URL created",
    });
}

// Lanza la transcripción con Amazon Transcribe. Responde 202 de inmediato; la grabación pasa a DONE (con su
// transcripción) o a FAILED cuando el trabajo termina. GET /recordings/:id devuelve el estado al día
export async function processRecording(req: Request, res: Response) {
    const recording = await findRecordingOr404(req.params.id as string, req);
    assertAwsEnabled();
    const updated = await startTranscription(recording, Boolean(recording.transcription), req.log);

    res.status(202).json({
        data: updated,
        message: "Recording processing started",
    });
}

// Genera un resumen con Claude (Amazon Bedrock) a partir de la transcripción, lo guarda y avisa al dueño por correo
export async function summarizeRecording(req: Request, res: Response) {
    const { template } = req.body as { template: SummaryTemplate };
    const recording = await findFreshRecordingOr404(req.params.id as string, req);
    assertAwsEnabled();
    if (!recording.transcription) throw new ApiError(409, "Recording has no transcription yet");

    const content = await generateSummary(recording.transcription, template, req.log);
    const summary = await prisma.summary.create({ data: { recordingId: recording.id, template, content } });

    await notifySummaryReady(recording, summary, req.log);

    res.status(201).json({
        data: summary,
        message: "Summary generated",
    });
}
