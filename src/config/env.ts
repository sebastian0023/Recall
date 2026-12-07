import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name} (check your .env file)`);
  return value;
}

const NODE_ENV = process.env.NODE_ENV ?? "development";

// En producción los valores por defecto (localhost, Mailpit, sin bucket) no sirven: si falta alguna de estas, el API no arranca.
// El mensaje nombra las variables que faltan, nunca su valor
const PRODUCTION_REQUIRED = ["DATABASE_URL", "JWT_SECRET", "APP_URL", "CORS_ORIGINS", "S3_BUCKET", "SMTP_HOST"];
if (NODE_ENV === "production") {
  const missing = PRODUCTION_REQUIRED.filter((name) => !process.env[name]?.trim());
  if (missing.length) throw new Error(`Missing environment variables required in production: ${missing.join(", ")}`);
}

// Secreto con el que se firman los JWT (HS256). Debe ser largo y no estar en el repositorio
const EXAMPLE_JWT_SECRET = "dev-only-secret-change-me-before-deploying-0123456789";
const JWT_SECRET = required("JWT_SECRET");
if (JWT_SECRET.length < 32) throw new Error("JWT_SECRET must be at least 32 characters long");
if (NODE_ENV === "production" && JWT_SECRET === EXAMPLE_JWT_SECRET) {
  throw new Error("JWT_SECRET must not use the example value when NODE_ENV=production");
}

// Duraciones: segundos ("3600") o un número con unidad ("30s", "15m", "1h", "7d")
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 } as const;
function duration(name: string, fallback: string): { raw: string; seconds: number } {
  const raw = process.env[name] || fallback;
  const match = /^(\d+)([smhd]?)$/.exec(raw);
  if (!match) {
    throw new Error(`${name} is invalid ("${raw}"); use seconds or a number with s, m, h or d (e.g. 15m)`);
  }
  const unit = (match[2] || "s") as keyof typeof UNIT_SECONDS;
  return { raw, seconds: Number(match[1]) * UNIT_SECONDS[unit] };
}

// Duración de la sesión
const JWT_EXPIRES_IN = duration("JWT_EXPIRES_IN", "1h").raw;

// Vigencia de los enlaces de un solo uso que se mandan por correo
const VERIFY_TOKEN_TTL = duration("VERIFY_TOKEN_TTL", "24h").seconds;
const RESET_TOKEN_TTL = duration("RESET_TOKEN_TTL", "1h").seconds;

// Login con Google (opcional): sin estas tres variables el botón no aparece y /auth/google responde 503.
// La ruta del callback sale de GOOGLE_CALLBACK_URL, y esa misma URL debe estar autorizada en Google Cloud Console
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID ?? "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET ?? "";
const GOOGLE_CALLBACK_URL = process.env.GOOGLE_CALLBACK_URL ?? "";
if (GOOGLE_CALLBACK_URL) {
  try {
    new URL(GOOGLE_CALLBACK_URL);
  } catch {
    throw new Error(`GOOGLE_CALLBACK_URL is not a valid URL ("${GOOGLE_CALLBACK_URL}")`);
  }
}

// Correo (nodemailer). Los valores por defecto apuntan a Mailpit (docker compose up -d), que no pide credenciales
const SMTP_PORT = Number(process.env.SMTP_PORT || 1025);
if (!Number.isInteger(SMTP_PORT) || SMTP_PORT < 1 || SMTP_PORT > 65535) {
  throw new Error(`SMTP_PORT is invalid ("${process.env.SMTP_PORT}"); use a port between 1 and 65535`);
}
const SMTP_SECURE_RAW = (process.env.SMTP_SECURE || "false").toLowerCase();
if (SMTP_SECURE_RAW !== "true" && SMTP_SECURE_RAW !== "false") {
  throw new Error(`SMTP_SECURE is invalid ("${process.env.SMTP_SECURE}"); use true or false`);
}
// Dominios a los que el API nunca manda correo (también sus subdominios), separados por comas. En producción va recall.app:
// es el dominio de los usuarios del seed y no es nuestro. Vacía en desarrollo: Mailpit recibe todos los correos
const MAIL_BLOCKED_DOMAINS = (process.env.MAIL_BLOCKED_DOMAINS ?? "")
  .split(",")
  .map((domain) => domain.trim().toLowerCase().replace(/^@/, ""))
  .filter(Boolean);

// URL pública del API: se usa para armar los enlaces de los correos. Sin "/" al final
const PORT = Number(process.env.PORT) || 3000;
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");
try {
  new URL(APP_URL);
} catch {
  throw new Error(`APP_URL is not a valid URL ("${APP_URL}")`);
}
if (NODE_ENV === "production" && !APP_URL.startsWith("https://")) {
  throw new Error("APP_URL must start with https:// when NODE_ENV=production");
}

// Cuántos proxies hay delante del API (2 en producción: CloudFront → ALB). Con eso req.ip es la IP del cliente.
// Vacío o false: ninguno (desarrollo). Se pide un número y no "true" para no creerle un X-Forwarded-For inventado
function trustProxy(): number | false {
  const raw = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
  if (raw === "" || raw === "false" || raw === "0") return false;
  if (/^\d+$/.test(raw) && Number(raw) <= 10) return Number(raw);
  throw new Error(
    `TRUST_PROXY is invalid ("${process.env.TRUST_PROXY}"); use the number of proxies in front of the API (2 behind CloudFront and an ALB) or leave it empty`,
  );
}
const TRUST_PROXY = trustProxy();

// Versión desplegada (el pipeline pone el SHA del commit); la devuelve GET /health/live
const APP_VERSION = process.env.APP_VERSION?.trim() || "dev";

// Nivel mínimo que se escribe en el log (de más a menos grave): fatal, error, warn, info, debug, trace o silent
const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
type LogLevel = (typeof LOG_LEVELS)[number];
const LOG_LEVEL = (process.env.LOG_LEVEL || "info").toLowerCase();
if (!LOG_LEVELS.includes(LOG_LEVEL as LogLevel)) {
  throw new Error(`LOG_LEVEL is invalid ("${LOG_LEVEL}"); use one of: ${LOG_LEVELS.join(", ")}`);
}

// AWS: S3 (audio), Transcribe (transcripción) y Bedrock (resúmenes). Las credenciales las toma el SDK de su cadena
// por defecto (AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY, ~/.aws/credentials o el rol de la instancia).
// Sin S3_BUCKET la integración queda apagada y sus endpoints responden 503
const S3_BUCKET = process.env.S3_BUCKET ?? "";

const STORAGE_DRIVER = (process.env.STORAGE_DRIVER || "s3").toLowerCase();
if (STORAGE_DRIVER !== "s3" && STORAGE_DRIVER !== "local") {
  throw new Error(`STORAGE_DRIVER is invalid ("${process.env.STORAGE_DRIVER}"); use s3 or local`);
}
const LOCAL_STORAGE_DIR = process.env.LOCAL_STORAGE_DIR || "uploads";
const FILE_URL_TTL = duration("FILE_URL_TTL", "5m").seconds;

const CORS_ORIGINS = (process.env.CORS_ORIGINS || APP_URL)
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);
for (const origin of CORS_ORIGINS) {
  try {
    new URL(origin);
  } catch {
    throw new Error(`CORS_ORIGINS has an invalid URL ("${origin}"); use a comma-separated list like http://localhost:5173,https://app.example.com`);
  }
}

function positiveInt(name: string, fallback: number, { min = 1, max = 3_600_000 } = {}): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} is invalid ("${raw}"); use a whole number between ${min} and ${max}`);
  }
  return value;
}

const TRANSCRIBE_TIMEOUT_MS = positiveInt("TRANSCRIBE_TIMEOUT_MS", 10_000);
const S3_TIMEOUT_MS = positiveInt("S3_TIMEOUT_MS", 10_000);
const BEDROCK_TIMEOUT_MS = positiveInt("BEDROCK_TIMEOUT_MS", 60_000);
const AWS_MAX_ATTEMPTS = positiveInt("AWS_MAX_ATTEMPTS", 2, { min: 1, max: 5 });
const BEDROCK_MAX_RETRIES = positiveInt("BEDROCK_MAX_RETRIES", 1, { min: 0, max: 5 });
const MAX_AUDIO_BYTES = positiveInt("MAX_AUDIO_BYTES", 25 * 1024 * 1024, { max: 500 * 1024 * 1024 });
const MAX_AVATAR_BYTES = positiveInt("MAX_AVATAR_BYTES", 2 * 1024 * 1024, { max: 20 * 1024 * 1024 });
const BEDROCK_BASE_URL = (process.env.BEDROCK_BASE_URL ?? "").replace(/\/+$/, "");
if (BEDROCK_BASE_URL) {
  try {
    new URL(BEDROCK_BASE_URL);
  } catch {
    throw new Error(`BEDROCK_BASE_URL is not a valid URL ("${BEDROCK_BASE_URL}")`);
  }
}
const UPLOAD_URL_TTL = duration("UPLOAD_URL_TTL", "15m").seconds;
const TRANSCRIBE_LANGUAGE = process.env.TRANSCRIBE_LANGUAGE || "es-US";
if (!/^[a-z]{2}-[A-Z]{2}$/.test(TRANSCRIBE_LANGUAGE)) {
  throw new Error(`TRANSCRIBE_LANGUAGE is invalid ("${TRANSCRIBE_LANGUAGE}"); use a code like es-US or es-ES`);
}

export const env = {
  PORT,
  NODE_ENV,
  LOG_LEVEL: LOG_LEVEL as LogLevel,
  DATABASE_URL: required("DATABASE_URL"),
  JWT_SECRET,
  JWT_EXPIRES_IN,
  // En segundos
  VERIFY_TOKEN_TTL,
  RESET_TOKEN_TTL,
  APP_URL,
  TRUST_PROXY,
  APP_VERSION,
  SMTP_HOST: process.env.SMTP_HOST || "localhost",
  SMTP_PORT,
  SMTP_SECURE: SMTP_SECURE_RAW === "true",
  SMTP_USER: process.env.SMTP_USER ?? "",
  SMTP_PASS: process.env.SMTP_PASS ?? "",
  MAIL_FROM: process.env.MAIL_FROM || "Recall <no-reply@recall.local>",
  MAIL_BLOCKED_DOMAINS,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_CALLBACK_URL,
  GOOGLE_ENABLED: Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_CALLBACK_URL),
  AWS_REGION: process.env.AWS_REGION || "us-east-1",
  S3_BUCKET,
  AWS_ENABLED: Boolean(S3_BUCKET),
  // En segundos: vigencia de la URL firmada para subir el audio
  UPLOAD_URL_TTL,
  TRANSCRIBE_LANGUAGE,
  // Perfil de inferencia de Bedrock (Claude Haiku 4.5 en us-east-1 por defecto)
  BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID || "us.anthropic.claude-haiku-4-5-20251001-v1:0",
  STORAGE_DRIVER: STORAGE_DRIVER as "s3" | "local",
  LOCAL_STORAGE_DIR,
  FILE_URL_TTL,
  CORS_ORIGINS,
  TRANSCRIBE_TIMEOUT_MS,
  S3_TIMEOUT_MS,
  BEDROCK_TIMEOUT_MS,
  AWS_MAX_ATTEMPTS,
  MAX_AUDIO_BYTES,
  MAX_AVATAR_BYTES,
  BEDROCK_MAX_RETRIES,
  BEDROCK_BASE_URL,
};
