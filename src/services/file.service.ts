import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { audioPrefix, belongsTo } from "../lib/audio.js";
import { appLink } from "../lib/appLink.js";
import { prisma } from "../lib/prisma.js";
import { type FileAsset, type FileKind, type PublicFile, toPublicFile } from "../models/file.model.js";
import type { ValidatedUpload } from "../middlewares/upload.js";
import { notifyRecordingFile, notifyRecordingStatus } from "../realtime/notifications.js";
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

export const audioUrl = (recordingId: string) => appLink(`/api/v1/recordings/${recordingId}/audio`);
export const avatarUrl = (userId: string) => appLink(`/api/v1/users/${userId}/avatar`);

export function publicAudio(recording: { id: string; audioFile?: FileAsset | null }): PublicFile | null {
    return recording.audioFile ? toPublicFile(recording.audioFile, audioUrl(recording.id)) : null;
}

export function publicAvatar(user: { id: string; avatarFile?: FileAsset | null }): PublicFile | null {
    return user.avatarFile ? toPublicFile(user.avatarFile, avatarUrl(user.id)) : null;
}

export function signedFileUrl(file: { key: string; originalName: string }, { download = false } = {}, log: Logger): Promise<string> {
    return getUrl(file.key, { downloadName: file.originalName, inline: !download }, log);
}

interface RecordingAudioRef {
    id: string;
    userId: string;
    status: string;
    s3Key: string | null;
    audioFile?: FileAsset | null;
}

export function recordingAudioOf(recording: RecordingAudioRef): { key: string; originalName: string; file: FileAsset | null } | null {
    if (recording.audioFile) return { key: recording.audioFile.key, originalName: recording.audioFile.originalName, file: recording.audioFile };
    if (recording.s3Key && belongsTo(recording.s3Key, recording.userId)) {
        return { key: recording.s3Key, originalName: recording.s3Key.split("/").pop() ?? "audio", file: null };
    }
    return null;
}

export async function deleteRecordingAudio(recording: RecordingAudioRef, log: Logger) {
    if (recording.status === "PROCESSING") throw new ApiError(409, "Recording is being processed; wait until it finishes to delete the audio");
    const audio = recordingAudioOf(recording);
    if (!audio) throw new ApiError(404, "Recording has no audio");

    await prisma.$transaction([
        prisma.recording.update({ where: { id: recording.id }, data: { audioFileId: null, s3Key: null } }),
        ...(audio.file ? [prisma.fileAsset.delete({ where: { id: audio.file.id } })] : []),
    ]);
    await removeStoredFiles([audio.key], log, { recordingId: recording.id, fileId: audio.file?.id });
    log.info({ recordingId: recording.id, fileId: audio.file?.id, kind: "RECORDING_AUDIO" }, "File deleted");
    notifyRecordingFile(recording, "deleted");
}

export async function deleteUserAvatar(userId: string, log: Logger) {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { avatarFile: true } });
    if (!user) throw new ApiError(404, "User not found");
    if (!user.avatarFile) throw new ApiError(404, "User has no avatar");

    await prisma.$transaction([
        prisma.user.update({ where: { id: userId }, data: { avatarFileId: null } }),
        prisma.fileAsset.delete({ where: { id: user.avatarFile.id } }),
    ]);
    await removeStoredFiles([user.avatarFile.key], log, { userId, fileId: user.avatarFile.id });
    log.info({ userId, fileId: user.avatarFile.id, kind: "AVATAR" }, "File deleted");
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
    notifyRecordingFile(recording, replaced ? "replaced" : "uploaded");
    if (recording.status !== "UPLOADED") notifyRecordingStatus({ id: recording.id, userId: recording.userId, status: "UPLOADED" });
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

export function withPublicAvatar<T extends { id: string; avatarFile?: FileAsset | null }>(user: T): Omit<T, "avatarFile"> & { avatar: PublicFile | null } {
    const { avatarFile: _avatarFile, ...rest } = user;
    return { ...rest, avatar: publicAvatar(user) };
}

export function withPublicAudio<T extends { id: string; audioFile?: FileAsset | null }>(recording: T): Omit<T, "audioFile"> & { audioFile: PublicFile | null } {
    const { audioFile: _audioFile, ...rest } = recording;
    return { ...rest, audioFile: publicAudio(recording) };
}
