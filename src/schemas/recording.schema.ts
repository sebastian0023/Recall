import { z } from "zod";
import { AUDIO_EXTENSIONS, audioExtension } from "../lib/audio.js";
import { atLeastOne, uuid } from "./common.schema.js";
import { summaryTemplate } from "./summary.schema.js";

export const recordingStatus = z.enum(["UPLOADED", "PROCESSING", "DONE", "FAILED"], {
    error: "Must be one of: UPLOADED, PROCESSING, DONE, FAILED",
});

const title = z.string().trim().min(1, "Must not be empty").max(200, "Must be at most 200 characters");
const s3Key = z.string().trim().min(1, "Must not be empty").max(500, "Must be at most 500 characters");
const durationSec = z.number({ error: "Must be a number" }).int("Must be an integer").min(0, "Must be 0 or more");

export const createRecordingBody = z.strictObject({
    userId: uuid.optional(),
    title,
    s3Key: s3Key.optional(),
    durationSec: durationSec.nullish(),
});

export const audioQuery = z.strictObject({
    download: z
        .enum(["true", "false", "1", "0"], { error: "Must be true or false" })
        .transform((value) => value === "true" || value === "1")
        .optional(),
});

export const updateRecordingBody = atLeastOne(
    z.strictObject({
        title: title.optional(),
        s3Key: s3Key.optional(),
        durationSec: durationSec.nullable().optional(),
        status: recordingStatus.optional(),
        errorMessage: z.string().max(1000, "Must be at most 1000 characters").nullable().optional(),
    }),
);

// Tipos de contenido que se dejan subir; el PUT a S3 debe mandar exactamente el mismo
export const AUDIO_CONTENT_TYPES = [
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/x-m4a",
    "audio/m4a",
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/flac",
    "audio/x-flac",
    "audio/ogg",
    "audio/webm",
    "audio/amr",
    "video/mp4",
    "video/webm",
] as const;

export const uploadUrlBody = z.strictObject({
    filename: z
        .string()
        .trim()
        .min(1, "Must not be empty")
        .max(255, "Must be at most 255 characters")
        .refine((name) => AUDIO_EXTENSIONS.includes(audioExtension(name)), {
            error: `Extension must be one of: ${AUDIO_EXTENSIONS.join(", ")}`,
        }),
    contentType: z.enum(AUDIO_CONTENT_TYPES, { error: `Must be one of: ${AUDIO_CONTENT_TYPES.join(", ")}` }),
});

export const summarizeBody = z.strictObject({ template: summaryTemplate });

export const listRecordingsQuery = z.object({
    status: recordingStatus.optional(),
    userId: uuid.optional(),
});
