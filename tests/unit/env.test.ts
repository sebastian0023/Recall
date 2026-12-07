import { afterEach, describe, expect, it, vi } from "vitest";

// src/config/env.ts valida al importarse: cada caso cambia process.env y lo vuelve a importar con vi.resetModules().
// Las variables que "faltan" se dejan vacías en vez de borrarlas, para que dotenv no las rellene desde un .env local
const ORIGINAL_ENV = { ...process.env };

const SECRET_DB_PASSWORD = "Db-Secreta-De-Prod-987";
const SECRET_JWT = "jwt-secreto-de-produccion-que-nunca-debe-salir-0123456789";

const PRODUCTION: Record<string, string> = {
    NODE_ENV: "production",
    DATABASE_URL: `postgresql://recall_app:${SECRET_DB_PASSWORD}@db.internal:5432/recall`,
    JWT_SECRET: SECRET_JWT,
    APP_URL: "https://recall.example.cloudfront.net",
    CORS_ORIGINS: "https://recall.example.cloudfront.net",
    S3_BUCKET: "recall-audio-prod",
    SMTP_HOST: "smtp.example.com",
};

async function loadEnv(vars: Record<string, string>) {
    vi.resetModules();
    Object.assign(process.env, vars);
    return (await import("../../src/config/env.js")).env;
}

async function loadError(vars: Record<string, string>): Promise<string> {
    return loadEnv(vars).then(
        () => {
            throw new Error("env.ts debió rechazar esta configuración");
        },
        (err: unknown) => (err as Error).message,
    );
}

afterEach(() => {
    for (const key of Object.keys(process.env)) if (!(key in ORIGINAL_ENV)) delete process.env[key];
    Object.assign(process.env, ORIGINAL_ENV);
});

describe("config/env en producción", () => {
    it("con todas las variables obligatorias, carga", async () => {
        const env = await loadEnv(PRODUCTION);
        expect(env).toMatchObject({ NODE_ENV: "production", APP_URL: "https://recall.example.cloudfront.net", S3_BUCKET: "recall-audio-prod" });
    });

    it("si faltan variables obligatorias, el error nombra todas las que faltan", async () => {
        const message = await loadError({ ...PRODUCTION, CORS_ORIGINS: "", S3_BUCKET: "  " });
        expect(message).toBe("Missing environment variables required in production: CORS_ORIGINS, S3_BUCKET");
    });

    it("APP_URL debe usar https://", async () => {
        const message = await loadError({ ...PRODUCTION, APP_URL: "http://recall.example.com" });
        expect(message).toBe("APP_URL must start with https:// when NODE_ENV=production");
    });

    it("rechaza el JWT_SECRET de ejemplo", async () => {
        const message = await loadError({ ...PRODUCTION, JWT_SECRET: "dev-only-secret-change-me-before-deploying-0123456789" });
        expect(message).toContain("JWT_SECRET");
    });

    it("ningún mensaje de error incluye el valor de un secreto", async () => {
        const cases = [{ CORS_ORIGINS: "" }, { APP_URL: "http://recall.example.com" }, { JWT_SECRET: "corto" }];
        for (const overrides of cases) {
            // Uno a la vez: cada import lee process.env al evaluarse
            const message = await loadError({ ...PRODUCTION, ...overrides });
            expect(message).not.toContain(SECRET_DB_PASSWORD);
            expect(message).not.toContain(SECRET_JWT);
            expect(message).not.toContain("corto");
        }
    });
});

describe("config/env: TRUST_PROXY y APP_VERSION", () => {
    it.each([
        ["", false],
        ["false", false],
        ["0", false],
        ["2", 2],
    ])("TRUST_PROXY=%j → %j", async (value, expected) => {
        expect((await loadEnv({ TRUST_PROXY: value })).TRUST_PROXY).toBe(expected);
    });

    it.each(["true", "abc", "-1", "99"])("TRUST_PROXY=%j se rechaza y pide un número de proxies", async (value) => {
        expect(await loadError({ TRUST_PROXY: value })).toMatch(/^TRUST_PROXY is invalid .*number of proxies/);
    });

    it("APP_VERSION es \"dev\" si no se define, y el valor recibido si sí", async () => {
        expect((await loadEnv({ APP_VERSION: "" })).APP_VERSION).toBe("dev");
        expect((await loadEnv({ APP_VERSION: "3f2c1a9" })).APP_VERSION).toBe("3f2c1a9");
    });
});

describe("config/env: MAIL_BLOCKED_DOMAINS", () => {
    it("vacía: no bloquea ningún dominio", async () => {
        expect((await loadEnv({ MAIL_BLOCKED_DOMAINS: "" })).MAIL_BLOCKED_DOMAINS).toEqual([]);
    });

    it("lista separada por comas: en minúsculas, sin espacios, sin @ inicial y sin elementos vacíos", async () => {
        const env = await loadEnv({ MAIL_BLOCKED_DOMAINS: " Recall.App, @otro.test ,," });
        expect(env.MAIL_BLOCKED_DOMAINS).toEqual(["recall.app", "otro.test"]);
    });
});
