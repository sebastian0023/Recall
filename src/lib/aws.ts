import { env } from "../config/env.js";
import { ApiError } from "./apiError.js";
import { EXTERNAL_ERROR_CODES } from "../services/external.js";

// Los endpoints que usan AWS responden 503 si no está configurado S3_BUCKET
export function assertAwsEnabled() {
    if (!env.AWS_ENABLED) {
        throw new ApiError(503, "AWS integration is not configured (set S3_BUCKET)", undefined, EXTERNAL_ERROR_CODES.unavailable);
    }
}
