import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import {
    DeleteObjectCommand,
    DeleteObjectsCommand,
    GetObjectCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { logger } from "../lib/logger.js";
import { callExternal, EXTERNAL_ERROR_CODES } from "./external.js";

export interface SaveInput {
    key: string;
    body: Buffer;
    contentType: string;
}

export interface UrlOptions {
    expiresIn?: number;
    downloadName?: string;
    inline?: boolean;
}

export interface StoredObject {
    stream: Readable;
    contentType: string;
    sizeBytes?: number;
}

interface StorageDriver {
    save(input: SaveInput, log: Logger): Promise<void>;
    getUrl(key: string, options: UrlOptions, log: Logger): Promise<string>;
    getStream(key: string, log: Logger): Promise<StoredObject | null>;
    remove(key: string, log: Logger): Promise<void>;
    removeMany(keys: string[], log: Logger): Promise<void>;
    exists(key: string, log: Logger): Promise<boolean>;
    readText(key: string, log: Logger): Promise<string>;
    list(prefix: string, log: Logger): Promise<string[]>;
}

export function contentDisposition(downloadName: string, inline = false): string {
    const ascii = downloadName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`;
}

const s3 = new S3Client({
    region: env.AWS_REGION,
    maxAttempts: env.AWS_MAX_ATTEMPTS,
    requestHandler: { requestTimeout: env.S3_TIMEOUT_MS, connectionTimeout: env.S3_TIMEOUT_MS },
});

function httpStatusOf(err: unknown): number | undefined {
    return (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
}

const s3Driver: StorageDriver = {
    async save({ key, body, contentType }, log) {
        await callExternal("s3", "PutObject", log, () =>
            s3.send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType })),
        );
    },

    async getUrl(key, { expiresIn = env.FILE_URL_TTL, downloadName, inline = false }, log) {
        const command = new GetObjectCommand({
            Bucket: env.S3_BUCKET,
            Key: key,
            ...(downloadName && { ResponseContentDisposition: contentDisposition(downloadName, inline) }),
        });
        return callExternal("s3", "PresignGetObject", log, () => getSignedUrl(s3, command, { expiresIn }));
    },

    async getStream(key, log) {
        const result = await callExternal("s3", "GetObject", log, async () => {
            try {
                return await s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
            } catch (err) {
                if (httpStatusOf(err) === 404 || (err as Error).name === "NoSuchKey") return null;
                throw err;
            }
        });
        if (!result?.Body) return null;
        return {
            stream: result.Body as Readable,
            contentType: result.ContentType ?? "application/octet-stream",
            sizeBytes: result.ContentLength,
        };
    },

    async remove(key, log) {
        await callExternal("s3", "DeleteObject", log, () => s3.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key })));
    },

    async removeMany(keys, log) {
        if (keys.length === 0) return;
        await callExternal("s3", "DeleteObjects", log, () =>
            s3.send(
                new DeleteObjectsCommand({
                    Bucket: env.S3_BUCKET,
                    Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
                }),
            ),
        );
    },

    async exists(key, log) {
        return callExternal("s3", "HeadObject", log, async () => {
            try {
                await s3.send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
                return true;
            } catch (err) {
                if (httpStatusOf(err) === 404 || (err as Error).name === "NotFound") return false;
                throw err;
            }
        });
    },

    async readText(key, log) {
        const result = await callExternal("s3", "GetObject", log, () => s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key })));
        if (!result.Body) throw new Error(`S3 object ${key} has no body`);
        return result.Body.transformToString("utf-8");
    },

    async list(prefix, log) {
        const result = await callExternal("s3", "ListObjectsV2", log, () =>
            s3.send(new ListObjectsV2Command({ Bucket: env.S3_BUCKET, Prefix: prefix })),
        );
        return (result.Contents ?? []).flatMap((object) => (object.Key ? [object.Key] : []));
    },
};

const localRoot = path.resolve(env.LOCAL_STORAGE_DIR);

function localPath(key: string): string {
    const full = path.resolve(localRoot, ...key.split("/"));
    if (!full.startsWith(localRoot + path.sep)) throw new ApiError(400, "Invalid storage key");
    return full;
}

const metaPath = (full: string) => `${full}.meta.json`;

function signLocal(key: string, expires: number, downloadName: string, inline: boolean): string {
    const disposition = inline ? "inline" : "attachment";
    return createHmac("sha256", env.JWT_SECRET).update(`local-storage\n${key}\n${expires}\n${downloadName}\n${disposition}`).digest("base64url");
}

export function verifyLocalSignature(key: string, expires: number, downloadName: string, inline: boolean, signature: string): boolean {
    if (!Number.isInteger(expires) || expires * 1000 < Date.now()) return false;
    const expected = Buffer.from(signLocal(key, expires, downloadName, inline));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

async function walk(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const files = await Promise.all(
        entries.map((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : Promise.resolve([path.join(dir, entry.name)]))),
    );
    return files.flat();
}

const localDriver: StorageDriver = {
    async save({ key, body, contentType }) {
        const full = localPath(key);
        await mkdir(path.dirname(full), { recursive: true });
        await writeFile(full, body);
        await writeFile(metaPath(full), JSON.stringify({ contentType }));
    },

    async getUrl(key, { expiresIn = env.FILE_URL_TTL, downloadName = "", inline = false }) {
        const expires = Math.floor(Date.now() / 1000) + expiresIn;
        const url = new URL(`/storage/local/${key.split("/").map(encodeURIComponent).join("/")}`, `${env.APP_URL}/`);
        url.searchParams.set("expires", String(expires));
        if (downloadName) url.searchParams.set("download", downloadName);
        if (inline) url.searchParams.set("inline", "1");
        url.searchParams.set("signature", signLocal(key, expires, downloadName, inline));
        return url.toString();
    },

    async getStream(key) {
        const full = localPath(key);
        const info = await stat(full).catch(() => null);
        if (!info?.isFile()) return null;
        const meta = await readFile(metaPath(full), "utf8").then((raw) => JSON.parse(raw) as { contentType?: string }).catch(() => ({}) as { contentType?: string });
        return { stream: createReadStream(full), contentType: meta.contentType ?? "application/octet-stream", sizeBytes: info.size };
    },

    async remove(key) {
        const full = localPath(key);
        await rm(full, { force: true });
        await rm(metaPath(full), { force: true });
    },

    async removeMany(keys, log) {
        for (const key of keys) await localDriver.remove(key, log);
    },

    async exists(key) {
        const info = await stat(localPath(key)).catch(() => null);
        return Boolean(info?.isFile());
    },

    async readText(key) {
        return readFile(localPath(key), "utf8");
    },

    async list(prefix) {
        const files = await walk(localRoot);
        return files
            .filter((file) => !file.endsWith(".meta.json"))
            .map((file) => path.relative(localRoot, file).split(path.sep).join("/"))
            .filter((key) => key.startsWith(prefix));
    },
};

const driver: StorageDriver = env.STORAGE_DRIVER === "s3" ? s3Driver : localDriver;

export const storageDriver = env.STORAGE_DRIVER;

export function assertStorageReady() {
    if (env.STORAGE_DRIVER === "s3" && !env.S3_BUCKET) {
        throw new ApiError(503, "File storage is not configured (set S3_BUCKET or STORAGE_DRIVER=local)", undefined, EXTERNAL_ERROR_CODES.unavailable);
    }
}

export function assertS3Storage(feature: string) {
    assertStorageReady();
    if (env.STORAGE_DRIVER !== "s3") {
        throw new ApiError(503, `${feature} needs STORAGE_DRIVER=s3`, undefined, EXTERNAL_ERROR_CODES.unavailable);
    }
}

export function s3Uri(key: string): string {
    return `s3://${env.S3_BUCKET}/${key}`;
}

export async function createUploadUrl(key: string, contentType: string, log: Logger = logger) {
    assertS3Storage("Direct upload to the cloud");
    const command = new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, ContentType: contentType });
    const uploadUrl = await callExternal("s3", "PresignPutObject", log, () => getSignedUrl(s3, command, { expiresIn: env.UPLOAD_URL_TTL }));
    return { uploadUrl, expiresIn: env.UPLOAD_URL_TTL };
}

export const save = (input: SaveInput, log: Logger = logger) => {
    assertStorageReady();
    return driver.save(input, log);
};
export const getUrl = (key: string, options: UrlOptions = {}, log: Logger = logger) => {
    assertStorageReady();
    return driver.getUrl(key, options, log);
};
export const getStream = (key: string, log: Logger = logger) => {
    assertStorageReady();
    return driver.getStream(key, log);
};
export const remove = (key: string, log: Logger = logger) => {
    assertStorageReady();
    return driver.remove(key, log);
};
export const removeMany = (keys: string[], log: Logger = logger) => {
    assertStorageReady();
    return driver.removeMany(keys, log);
};
export const exists = (key: string, log: Logger = logger) => {
    assertStorageReady();
    return driver.exists(key, log);
};
export const readText = (key: string, log: Logger = logger) => {
    assertStorageReady();
    return driver.readText(key, log);
};
export const list = (prefix: string, log: Logger = logger) => {
    assertStorageReady();
    return driver.list(prefix, log);
};
