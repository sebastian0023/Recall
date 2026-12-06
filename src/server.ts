import { createServer } from "node:http";
import app from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { initRealtime } from "./realtime/io.js";
import { resumePendingTranscriptions } from "./services/transcription.service.js";

async function main() {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch (err) {
    logger.fatal(
      { err },
      "Could not connect to the database. Check DATABASE_URL in your .env and that PostgreSQL is running (docker compose up -d).",
    );
    process.exit(1);
  }

  const httpServer = createServer(app);
  initRealtime(httpServer);

  httpServer.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV, logLevel: env.LOG_LEVEL }, "Connected to the database. Recall API listening");
    if (env.AWS_ENABLED) {
      logger.info({ region: env.AWS_REGION, bucket: env.S3_BUCKET, model: env.BEDROCK_MODEL_ID }, "AWS integration enabled");
      // Retoma el sondeo de las transcripciones que quedaron en curso si el servidor se reinició
      resumePendingTranscriptions().catch((err: unknown) => logger.error({ err }, "Could not resume transcription jobs"));
    } else {
      logger.warn("AWS integration disabled: set S3_BUCKET to enable uploads, Transcribe and Bedrock");
    }
  });
}

await main();
