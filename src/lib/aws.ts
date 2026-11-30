import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import { S3Client } from "@aws-sdk/client-s3";
import { TranscribeClient } from "@aws-sdk/client-transcribe";
import { env } from "../config/env.js";
import { ApiError } from "./apiError.js";

// Un solo cliente por servicio. Las credenciales salen de la cadena por defecto del SDK de AWS
export const s3 = new S3Client({ region: env.AWS_REGION });
export const transcribe = new TranscribeClient({ region: env.AWS_REGION });
// Claude en Amazon Bedrock con el SDK oficial de Anthropic
export const bedrock = new AnthropicBedrock({ awsRegion: env.AWS_REGION });

// Los endpoints que usan AWS responden 503 si no está configurado S3_BUCKET
export function assertAwsEnabled() {
    if (!env.AWS_ENABLED) throw new ApiError(503, "AWS integration is not configured (set S3_BUCKET)");
}
