import os from "node:os";
import path from "node:path";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || "postgresql://recall:recall@localhost:5432/recall_test";

export const TEST_STORAGE_DIR = path.join(os.tmpdir(), "recall-tests-storage");

export const TEST_ENV: Record<string, string> = {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATABASE_URL: TEST_DATABASE_URL,
    JWT_SECRET: "test-only-jwt-secret-not-used-anywhere-else-0123456789",
    JWT_EXPIRES_IN: "1h",
    APP_URL: "http://localhost:3000",
    CORS_ORIGINS: "http://localhost:3000,http://allowed.test",
    STORAGE_DRIVER: "local",
    LOCAL_STORAGE_DIR: TEST_STORAGE_DIR,
    S3_BUCKET: "",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    GOOGLE_CALLBACK_URL: "",
    SMTP_HOST: "localhost",
    SMTP_PORT: "1025",
};

export function applyTestEnv() {
    const name = new URL(TEST_DATABASE_URL).pathname.slice(1);
    if (!name.endsWith("_test")) {
        throw new Error(`TEST_DATABASE_URL must point to a database whose name ends in _test (got "${name}"): the tests empty its tables`);
    }
    Object.assign(process.env, TEST_ENV);
}
