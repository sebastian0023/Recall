import type { Logger } from "pino";
import { env } from "../config/env.js";
import { removeMany, storageDriver } from "./storage.service.js";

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
