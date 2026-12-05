import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { sendPasswordResetEmail, sendVerificationEmail } from "../../src/services/mail.service.js";
import { bearer, expiredToken } from "../helpers/api.js";
import { createUser, prisma, resetDatabase, TEST_PASSWORD } from "../helpers/db.js";

const API = "/api/v1/auth";

beforeEach(async () => {
    await resetDatabase();
    vi.clearAllMocks();
});

afterAll(async () => {
    await prisma.$disconnect();
});

const tokenFromLink = (link: unknown) => new URL(String(link)).searchParams.get("token") as string;

describe("auth (integración)", () => {
    it("registro → 201 con rol USER, sin contraseña en la respuesta", async () => {
        const res = await request(app).post(`${API}/register`).send({ name: "Ana", email: "ana@recall.test", password: TEST_PASSWORD });

        expect(res.status).toBe(201);
        expect(res.body.data).toMatchObject({ email: "ana@recall.test", role: "USER", emailVerified: false });
        expect(res.text).not.toMatch(/password/i);
        const stored = await prisma.user.findUnique({ where: { email: "ana@recall.test" }, omit: { passwordHash: false } });
        expect(stored?.passwordHash).not.toBe(TEST_PASSWORD);
    });

    it("registro repetido → 409", async () => {
        await createUser({ email: "repetido@recall.test" });
        const res = await request(app).post(`${API}/register`).send({ name: "Otra", email: "repetido@recall.test", password: TEST_PASSWORD });
        expect(res.status).toBe(409);
    });

    it("registro con role ADMIN en el body → 400 con details", async () => {
        const res = await request(app).post(`${API}/register`).send({ name: "Mal", email: "mal@recall.test", password: TEST_PASSWORD, role: "ADMIN" });
        expect(res.status).toBe(400);
        expect(res.body.error.details).toBeInstanceOf(Array);
    });

    it("login con contraseña mala y con correo inexistente → el mismo 401", async () => {
        await createUser({ email: "login@recall.test" });
        const mala = await request(app).post(`${API}/login`).send({ email: "login@recall.test", password: "Incorrecta2026!" });
        const inexistente = await request(app).post(`${API}/login`).send({ email: "nadie@recall.test", password: "Incorrecta2026!" });

        expect(mala.status).toBe(401);
        expect(inexistente.status).toBe(401);
        expect(mala.body.error.message).toBe(inexistente.body.error.message);
    });

    it("login correcto → token Bearer que abre /auth/me", async () => {
        const { user } = await createUser({ email: "ok@recall.test" });
        const login = await request(app).post(`${API}/login`).send({ email: "ok@recall.test", password: TEST_PASSWORD });

        expect(login.status).toBe(200);
        expect(login.body.data).toMatchObject({ tokenType: "Bearer", expiresIn: 3600, user: { id: user.id } });
        const me = await request(app).get(`${API}/me`).set(bearer(login.body.data.accessToken));
        expect(me.status).toBe(200);
        expect(me.body.data).toMatchObject({ id: user.id, avatar: null });
    });

    it("ruta protegida sin token, con token inválido y con token expirado → 401", async () => {
        const { user } = await createUser();
        const sinToken = await request(app).get(`${API}/me`);
        const invalido = await request(app).get(`${API}/me`).set(bearer("abc.def.ghi"));
        const expirado = await request(app).get(`${API}/me`).set(bearer(expiredToken(user.id)));

        expect(sinToken.status).toBe(401);
        expect(invalido.status).toBe(401);
        expect(expirado.status).toBe(401);
        expect(expirado.body.error.message).toBe("Token expired");
    });

    it("verificación de correo con el enlace del correo (simulado)", async () => {
        const reg = await request(app).post(`${API}/register`).send({ name: "Vero", email: "vero@recall.test", password: TEST_PASSWORD });
        await vi.waitFor(() => expect(sendVerificationEmail).toHaveBeenCalledTimes(1));
        const token = tokenFromLink(vi.mocked(sendVerificationEmail).mock.calls[0][1]);

        expect((await request(app).post(`${API}/verify-email`).send({ token })).status).toBe(200);
        expect((await request(app).post(`${API}/verify-email`).send({ token })).body.error.message).toBe("Token already used");
        const user = await prisma.user.findUniqueOrThrow({ where: { id: reg.body.data.id } });
        expect(user.emailVerified).toBe(true);
    });

    it("recuperar contraseña: mismo 200 exista o no el correo, y el enlace cambia la contraseña", async () => {
        await createUser({ email: "olvido@recall.test" });
        const existe = await request(app).post(`${API}/forgot-password`).send({ email: "olvido@recall.test" });
        const noExiste = await request(app).post(`${API}/forgot-password`).send({ email: "nadie@recall.test" });
        expect(existe.status).toBe(200);
        expect(existe.body).toEqual(noExiste.body);

        await vi.waitFor(() => expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1));
        const token = tokenFromLink(vi.mocked(sendPasswordResetEmail).mock.calls[0][1]);
        expect((await request(app).post(`${API}/reset-password`).send({ token, password: "NuevaClave2026!" })).status).toBe(200);

        expect((await request(app).post(`${API}/login`).send({ email: "olvido@recall.test", password: TEST_PASSWORD })).status).toBe(401);
        expect((await request(app).post(`${API}/login`).send({ email: "olvido@recall.test", password: "NuevaClave2026!" })).status).toBe(200);
    });
});
