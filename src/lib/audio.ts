import { randomUUID } from "node:crypto";
import type { MediaFormat } from "@aws-sdk/client-transcribe";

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

export function mediaFormatOf(key: string): MediaFormat | undefined {
    return AUDIO_FORMATS[audioExtension(key)];
}

// Todo el audio de un usuario vive bajo recordings/<userId>/; así se comprueba que la llave le pertenece
export function audioPrefix(userId: string): string {
    return `recordings/${userId}/`;
}

export function newAudioKey(userId: string, filename: string): string {
    return `${audioPrefix(userId)}${randomUUID()}.${audioExtension(filename)}`;
}

export function belongsTo(key: string, userId: string): boolean {
    return key.startsWith(audioPrefix(userId));
}

// Carpeta con el JSON de Transcribe de una grabación (Transcribe también deja ahí un archivo de prueba de escritura)
export function transcriptPrefix(recordingId: string): string {
    return `transcripts/${recordingId}/`;
}

export function transcriptKey(recordingId: string, jobName: string): string {
    return `${transcriptPrefix(recordingId)}${jobName}.json`;
}
