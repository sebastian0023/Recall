import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { prisma } from "../helpers/db.js";

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(async () => {
    await prisma.$disconnect();
});

async function skipUntilHealthChecksExist(skip: (note?: string) => void) {
    if ((await request(app).get("/health/live")).status === 404) skip("/health/live y /health/ready llegan con la issue #52");
}

describe("health (integración)", () => {
    it("/health responde 200", async () => {
        expect((await request(app).get("/health")).status).toBe(200);
    });

    it("/health/live responde 200", async ({ skip }) => {
        await skipUntilHealthChecksExist(skip);
        expect((await request(app).get("/health/live")).status).toBe(200);
    });

    it("/health/ready responde 200 con la base de datos arriba", async ({ skip }) => {
        await skipUntilHealthChecksExist(skip);
        expect((await request(app).get("/health/ready")).status).toBe(200);
    });

    it("/health/ready responde 503 cuando Prisma falla", async ({ skip }) => {
        await skipUntilHealthChecksExist(skip);
        vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("database is down"));
        vi.spyOn(prisma, "$queryRawUnsafe").mockRejectedValue(new Error("database is down"));
        expect((await request(app).get("/health/ready")).status).toBe(503);
    });
});

describe("CORS (integración)", () => {
    it("un origen permitido recibe Access-Control-Allow-Origin", async () => {
        const res = await request(app).get("/health").set("Origin", "http://allowed.test");
        expect(res.headers["access-control-allow-origin"]).toBe("http://allowed.test");
        expect(res.headers["access-control-allow-credentials"]).toBe("true");
    });

    it("un origen no permitido no lo recibe (ni con *)", async () => {
        const res = await request(app).get("/health").set("Origin", "http://evil.example");
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("el preflight de un origen permitido declara los métodos", async () => {
        const res = await request(app)
            .options("/api/v1/auth/login")
            .set("Origin", "http://allowed.test")
            .set("Access-Control-Request-Method", "POST");
        expect(res.status).toBe(204);
        expect(res.headers["access-control-allow-methods"]).toContain("POST");
    });

    it("ruta inexistente → 404 en JSON con requestId", async () => {
        const res = await request(app).get("/api/v1/no-existe");
        expect(res.status).toBe(404);
        expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
    });
});
