import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { audioPrefix, belongsTo } from "../lib/audio.js";
import { prisma } from "../lib/prisma.js";
import { type FileAsset, type FileKind, type PublicFile, toPublicFile } from "../models/file.model.js";
import type { ValidatedUpload } from "../middlewares/upload.js";
import { getUrl, remove, removeMany, save, storageDriver } from "./storage.service.js";

export function storageConfigured(): boolean {
    return storageDriver === "local" || Boolean(env.S3_BUCKET);
}

export async function removeStoredFiles(keys: string[], log: Logger, context: Record<string, unknown>): Promise<void> {
    if (keys.length === 0 || !storageConfigured()) return;
    try {
        await removeMany(keys, log);
        log.info({ ...context, files: keys.length }, "Stored files deleted");
    } catch (err) {
        log.warn({ err, ...context }, "Could not delete stored files");
    }
}

export function newFileKey(kind: FileKind, ownerId: string, extension: string): string {
    const prefix = kind === "AVATAR" ? `avatars/${ownerId}/` : audioPrefix(ownerId);
    return `${prefix}${randomUUID()}.${extension}`;
}

export async function publicFileOf(file: FileAsset, log: Logger): Promise<PublicFile> {
    const downloadName = file.kind === "RECORDING_AUDIO" ? file.originalName : undefined;
    return toPublicFile(file, await getUrl(file.key, { downloadName }, log));
}

async function storeUpload(upload: ValidatedUpload, ownerId: string, log: Logger): Promise<string> {
    const key = newFileKey(upload.kind, ownerId, upload.extension);
    await save({ key, body: upload.buffer, contentType: upload.mimeType }, log);
    return key;
}

async function discardStored(key: string, log: Logger) {
    await remove(key, log).catch((err: unknown) => log.warn({ err }, "Could not delete the new file after a failed upload"));
}

function fileData(upload: ValidatedUpload, key: string, ownerId: string) {
    return { key, kind: upload.kind, originalName: upload.originalName, mimeType: upload.mimeType, sizeBytes: upload.sizeBytes, ownerId };
}

interface RecordingForUpload {
    id: string;
    userId: string;
    status: string;
    s3Key: string | null;
    audioFileId: string | null;
}

export async function attachRecordingAudio(recording: RecordingForUpload, upload: ValidatedUpload, log: Logger) {
    if (recording.status === "PROCESSING") throw new ApiError(409, "Recording is being processed; wait until it finishes to replace the audio");

    const previous = recording.audioFileId ? await prisma.fileAsset.findUnique({ where: { id: recording.audioFileId } }) : null;
    const key = await storeUpload(upload, recording.userId, log);

    let file: FileAsset;
    try {
        file = await prisma.$transaction(async (tx) => {
            const created = await tx.fileAsset.create({ data: fileData(upload, key, recording.userId) });
            await tx.transcription.deleteMany({ where: { recordingId: recording.id } });
            await tx.recording.update({
                where: { id: recording.id },
                data: { audioFileId: created.id, s3Key: key, status: "UPLOADED", transcribeJobId: null, errorMessage: null },
            });
            if (previous) await tx.fileAsset.delete({ where: { id: previous.id } });
            return created;
        });
    } catch (err) {
        await discardStored(key, log);
        throw err;
    }

    const ownedKey = recording.s3Key && belongsTo(recording.s3Key, recording.userId) ? recording.s3Key : undefined;
    const oldKeys = [previous?.key, ownedKey];
    const stale = [...new Set(oldKeys.filter((old): old is string => Boolean(old) && old !== key))];
    await removeStoredFiles(stale, log, { recordingId: recording.id, replacedFileId: previous?.id });

    const context = { fileId: file.id, kind: file.kind, sizeBytes: file.sizeBytes, recordingId: recording.id };
    const replaced = Boolean(previous || ownedKey);
    if (replaced) log.info({ ...context, replacedFileId: previous?.id }, "File replaced");
    else log.info(context, "File uploaded");
    return { file, replaced };
}

export async function setUserAvatar(userId: string, upload: ValidatedUpload, log: Logger) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, avatarFileId: true } });
    if (!user) throw new ApiError(404, "User not found");

    const previous = user.avatarFileId ? await prisma.fileAsset.findUnique({ where: { id: user.avatarFileId } }) : null;
    const key = await storeUpload(upload, userId, log);

    let file: FileAsset;
    try {
        file = await prisma.$transaction(async (tx) => {
            const created = await tx.fileAsset.create({ data: fileData(upload, key, userId) });
            await tx.user.update({ where: { id: userId }, data: { avatarFileId: created.id } });
            if (previous) await tx.fileAsset.delete({ where: { id: previous.id } });
            return created;
        });
    } catch (err) {
        await discardStored(key, log);
        throw err;
    }

    if (previous) await removeStoredFiles([previous.key], log, { userId, replacedFileId: previous.id });

    const context = { fileId: file.id, kind: file.kind, sizeBytes: file.sizeBytes, userId };
    if (previous) log.info({ ...context, replacedFileId: previous.id }, "File replaced");
    else log.info(context, "File uploaded");
    return { file, replaced: Boolean(previous) };
}
