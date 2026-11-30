import type { RequestHandler } from "express";
import { fileTypeFromBuffer } from "file-type";
import multer from "multer";
import { allowedExtensions, ERROR_CODES, FILE_RULES } from "../config/files.js";
import { ApiError } from "../lib/apiError.js";
import type { FileKind } from "../models/file.model.js";
import { assertStorageReady } from "../services/storage.service.js";

export interface ValidatedUpload {
    kind: FileKind;
    buffer: Buffer;
    extension: string;
    mimeType: string;
    originalName: string;
    sizeBytes: number;
}

function cleanOriginalName(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? "";
    const cleaned = [...base].filter((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127).join("").trim().slice(0, 255);
    return cleaned || "archivo";
}

export function uploadSingle(kind: FileKind): RequestHandler {
    const rule = FILE_RULES[kind];
    const parse = multer({
        storage: multer.memoryStorage(),
        defParamCharset: "utf8",
        limits: { fileSize: rule.maxBytes, files: 1, fields: 10, parts: 20 },
    }).single(rule.field);

    return (req, res, next) => {
        assertStorageReady();
        parse(req, res, (err?: unknown) => {
            if (err) {
                if (err instanceof multer.MulterError) return next(err);
                return next(new ApiError(400, "The multipart body is malformed", undefined, ERROR_CODES.required));
            }
            validate(req.file)
                .then((upload) => {
                    req.upload = upload;
                    next();
                })
                .catch(next);
        });
    };

    async function validate(file: Express.Multer.File | undefined): Promise<ValidatedUpload> {
        if (!file || file.size === 0) {
            throw new ApiError(400, `Send the file in the "${rule.field}" field as multipart/form-data`, undefined, ERROR_CODES.required);
        }
        const detected = await fileTypeFromBuffer(file.buffer);
        const extension = detected ? (rule.aliases[detected.ext] ?? detected.ext) : undefined;
        const mimeType = extension ? rule.types[extension] : undefined;
        if (!extension || !mimeType) {
            throw new ApiError(
                422,
                `File type not allowed; use ${allowedExtensions(kind).join(", ")}`,
                [{ field: rule.field, message: detected ? `Detected ${detected.mime}` : "Could not detect the file type from its content" }],
                ERROR_CODES.invalidType,
            );
        }
        return { kind, buffer: file.buffer, extension, mimeType, originalName: cleanOriginalName(file.originalname), sizeBytes: file.size };
    }
}
