import type { FileKind } from "../models/file.model.js";
import { env } from "./env.js";

export interface FileRule {
    field: string;
    label: string;
    maxBytes: number;
    types: Record<string, string>;
    aliases: Record<string, string>;
}

export const FILE_RULES: Record<FileKind, FileRule> = {
    RECORDING_AUDIO: {
        field: "audio",
        label: "audio de la grabación",
        maxBytes: env.MAX_AUDIO_BYTES,
        types: {
            mp3: "audio/mpeg",
            wav: "audio/wav",
            m4a: "audio/mp4",
            ogg: "audio/ogg",
            webm: "audio/webm",
            flac: "audio/flac",
        },
        aliases: { opus: "ogg", oga: "ogg" },
    },
    AVATAR: {
        field: "avatar",
        label: "foto de perfil",
        maxBytes: env.MAX_AVATAR_BYTES,
        types: {
            png: "image/png",
            jpg: "image/jpeg",
            webp: "image/webp",
        },
        aliases: {},
    },
};

export const ERROR_CODES = {
    tooLarge: "FILE_TOO_LARGE",
    invalidType: "INVALID_FILE_TYPE",
    required: "FILE_REQUIRED",
} as const;

export function formatBytes(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
    if (bytes >= 1024) return `${Number((bytes / 1024).toFixed(1))} KB`;
    return `${bytes} B`;
}

export function allowedExtensions(kind: FileKind): string[] {
    return Object.keys(FILE_RULES[kind].types).map((ext) => (ext === "jpg" ? "jpeg" : ext));
}

export function describeRule(kind: FileKind): string {
    const rule = FILE_RULES[kind];
    return `Campo \`${rule.field}\` (multipart/form-data). Tipos: ${allowedExtensions(kind).join(", ")}. Máximo ${formatBytes(rule.maxBytes)}. El tipo se detecta por el contenido del archivo, no por la extensión ni por el Content-Type.`;
}

export function ruleForField(field: string | undefined): FileRule | undefined {
    return Object.values(FILE_RULES).find((rule) => rule.field === field);
}
