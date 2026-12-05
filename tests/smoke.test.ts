import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { sendVerificationEmail } from "../src/services/mail.service.js";
import { createUser, prisma, resetDatabase, TEST_PASSWORD } from "./helpers/db.js";

beforeEach(async () => {
    await resetDatabase();
    vi.clearAllMocks();
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe("base de pruebas", () => {
    it("responde /health sin tocar la base de datos", async () => {
        const res = await request(app).get("/health");
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: "ok" });
        expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("usa la base de pruebas, nunca la de desarrollo", async () => {
        const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
        expect(db).toMatch(/_test$/);
    });

    it("registra un usuario sin mandar correos de verdad", async () => {
        const res = await request(app)
            .post("/api/v1/auth/register")
            .send({ name: "Ana Prueba", email: "ana@recall.test", password: TEST_PASSWORD });

        expect(res.status).toBe(201);
        expect(res.body.data).toMatchObject({ email: "ana@recall.test", role: "USER", emailVerified: false });
        expect(JSON.stringify(res.body)).not.toMatch(/password/i);
        expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    });

    it("inicia sesión y entra a una ruta protegida con el token", async () => {
        const { user } = await createUser({ email: "login@recall.test" });

        const login = await request(app).post("/api/v1/auth/login").send({ email: "login@recall.test", password: TEST_PASSWORD });
        expect(login.status).toBe(200);

        const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${login.body.data.accessToken}`);
        expect(me.status).toBe(200);
        expect(me.body.data.id).toBe(user.id);
    });

    it("limpia las tablas entre pruebas", async () => {
        expect(await prisma.user.count()).toBe(0);
    });
});
