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

describe("health (integración)", () => {
    it("/health responde 200", async () => {
        expect((await request(app).get("/health")).status).toBe(200);
    });

    it("/health/live responde 200 con la versión desplegada", async () => {
        const res = await request(app).get("/health/live");
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: "ok", version: expect.any(String) });
    });

    it("/health/ready responde 200 con la base de datos arriba", async () => {
        const res = await request(app).get("/health/ready");
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: "ok" });
    });

    it("/health/ready responde 503 cuando Prisma falla, sin el detalle del error", async () => {
        vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("database is down"));
        vi.spyOn(prisma, "$queryRawUnsafe").mockRejectedValue(new Error("database is down"));
        const res = await request(app).get("/health/ready");
        expect(res.status).toBe(503);
        expect(res.body).toEqual({ status: "unavailable" });
    });

    it("/health/ready responde 503 si la base no contesta en 2 segundos", async () => {
        vi.spyOn(prisma, "$queryRaw").mockReturnValue(new Promise(() => undefined) as never);
        const started = Date.now();
        const res = await request(app).get("/health/ready");
        expect(res.status).toBe(503);
        expect(Date.now() - started).toBeLessThan(4000);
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
