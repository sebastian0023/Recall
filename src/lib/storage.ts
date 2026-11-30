import { randomUUID } from "node:crypto";
import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import type { MediaFormat } from "@aws-sdk/client-transcribe";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env.js";
import { s3 } from "./aws.js";

// Formatos que acepta Amazon Transcribe, por extensión del archivo
export const AUDIO_FORMATS: Record<string, MediaFormat> = {
    mp3: "mp3",
    mp4: "mp4",
    m4a: "m4a",
    wav: "wav",
    flac: "flac",
    ogg: "ogg",
    webm: "webm",
    amr: "amr",
};
export const AUDIO_EXTENSIONS = Object.keys(AUDIO_FORMATS);

export function audioExtension(filename: string): string {
    return filename.split(".").pop()?.toLowerCase() ?? "";
}

export function mediaFormatOf(s3Key: string): MediaFormat | undefined {
    return AUDIO_FORMATS[audioExtension(s3Key)];
}

// Todo el audio de un usuario vive bajo recordings/<userId>/; así se comprueba que la llave le pertenece
export function audioPrefix(userId: string): string {
    return `recordings/${userId}/`;
}

export function belongsTo(s3Key: string, userId: string): boolean {
    return s3Key.startsWith(audioPrefix(userId));
}

// Carpeta con el JSON de Transcribe de una grabación (Transcribe también deja ahí un archivo de prueba de escritura)
export function transcriptPrefix(recordingId: string): string {
    return `transcripts/${recordingId}/`;
}

export function transcriptKey(recordingId: string, jobName: string): string {
    return `${transcriptPrefix(recordingId)}${jobName}.json`;
}

// URL firmada para que el cliente suba el audio directo a S3 con un PUT (el archivo no pasa por el API).
// El PUT debe llevar exactamente el mismo Content-Type que se firmó
export async function createUploadUrl(userId: string, filename: string, contentType: string) {
    const s3Key = `${audioPrefix(userId)}${randomUUID()}.${audioExtension(filename)}`;
    const command = new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: s3Key, ContentType: contentType });
    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: env.UPLOAD_URL_TTL });
    return { uploadUrl, s3Key, expiresIn: env.UPLOAD_URL_TTL };
}

export async function objectExists(key: string): Promise<boolean> {
    try {
        await s3.send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
        return true;
    } catch (err) {
        const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
        if (status === 404 || (err as Error).name === "NotFound") return false;
        throw err;
    }
}

export async function readObjectText(key: string): Promise<string> {
    const result = await s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    if (!result.Body) throw new Error(`S3 object ${key} has no body`);
    return result.Body.transformToString("utf-8");
}

export function s3Uri(key: string): string {
    return `s3://${env.S3_BUCKET}/${key}`;
}

export async function deleteObjects(keys: string[]) {
    if (keys.length === 0) return;
    await s3.send(
        new DeleteObjectsCommand({
            Bucket: env.S3_BUCKET,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
        }),
    );
}

export async function listKeys(prefix: string): Promise<string[]> {
    const result = await s3.send(new ListObjectsV2Command({ Bucket: env.S3_BUCKET, Prefix: prefix }));
    return (result.Contents ?? []).flatMap((object) => (object.Key ? [object.Key] : []));
}
