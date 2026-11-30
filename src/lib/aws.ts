import { S3Client } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";
import { ApiError } from "./apiError.js";
import { EXTERNAL_ERROR_CODES } from "../services/external.js";

// Un solo cliente por servicio. Las credenciales salen de la cadena por defecto del SDK de AWS
export const s3 = new S3Client({
    region: env.AWS_REGION,
    maxAttempts: env.AWS_MAX_ATTEMPTS,
    requestHandler: { requestTimeout: env.S3_TIMEOUT_MS, connectionTimeout: env.S3_TIMEOUT_MS },
});

// Los endpoints que usan AWS responden 503 si no está configurado S3_BUCKET
export function assertAwsEnabled() {
    if (!env.AWS_ENABLED) {
        throw new ApiError(503, "AWS integration is not configured (set S3_BUCKET)", undefined, EXTERNAL_ERROR_CODES.unavailable);
    }
}
