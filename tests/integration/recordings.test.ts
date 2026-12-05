import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { bearer, createRecording } from "../helpers/api.js";
import { createUser, prisma, resetDatabase } from "../helpers/db.js";

const API = "/api/v1";
const MISSING = "00000000-0000-4000-8000-000000000000";

let ana: Awaited<ReturnType<typeof createUser>>;
let beto: Awaited<ReturnType<typeof createUser>>;
let admin: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
    await resetDatabase();
    ana = await createUser({ email: "ana@recall.test" });
    beto = await createUser({ email: "beto@recall.test" });
    admin = await createUser({ email: "admin@recall.test", role: "ADMIN" });
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe("roles (integración)", () => {
    it("un usuario normal en una ruta de admin → 403; el admin → 200", async () => {
        expect((await request(app).get(`${API}/users`).set(bearer(ana.token))).status).toBe(403);
        const res = await request(app).get(`${API}/users`).set(bearer(admin.token));
        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(3);
    });

    it("la grabación de otro usuario → 403 para leer, editar, borrar o procesar", async () => {
        const ajena = await createRecording(beto.user.id);
        const r = `${API}/recordings/${ajena.id}`;
        expect((await request(app).get(r).set(bearer(ana.token))).status).toBe(403);
        expect((await request(app).patch(r).set(bearer(ana.token)).send({ title: "Mía" })).status).toBe(403);
        expect((await request(app).delete(r).set(bearer(ana.token))).status).toBe(403);
        expect((await request(app).post(`${r}/process`).set(bearer(ana.token))).status).toBe(403);
        expect((await request(app).get(r).set(bearer(admin.token))).status).toBe(200);
    });

    it("un usuario solo lista sus grabaciones y no puede filtrar las de otro", async () => {
        await createRecording(ana.user.id, { title: "De Ana" });
        await createRecording(beto.user.id, { title: "De Beto" });

        const res = await request(app).get(`${API}/recordings`).set(bearer(ana.token));
        expect(res.body.data.map((r: { title: string }) => r.title)).toEqual(["De Ana"]);
        expect((await request(app).get(`${API}/recordings?userId=${beto.user.id}`).set(bearer(ana.token))).status).toBe(403);
    });

    it("ver o editar a otro usuario → 403; cambiarse el rol → 403", async () => {
        expect((await request(app).get(`${API}/users/${beto.user.id}`).set(bearer(ana.token))).status).toBe(403);
        expect((await request(app).patch(`${API}/users/${ana.user.id}`).set(bearer(ana.token)).send({ role: "ADMIN" })).status).toBe(403);
    });

    it("sin correo verificado no puede crear grabaciones (403 EMAIL_NOT_VERIFIED)", async () => {
        const laura = await createUser({ emailVerified: false });
        const res = await request(app).post(`${API}/recordings`).set(bearer(laura.token)).send({ title: "Clase" });
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
    });
});

describe("CRUD de grabaciones (integración)", () => {
    it("crear, leer, actualizar y borrar", async () => {
        const created = await request(app).post(`${API}/recordings`).set(bearer(ana.token)).send({ title: "Clase de Redes", durationSec: 1800 });
        expect(created.status).toBe(201);
        expect(created.body.data).toMatchObject({ title: "Clase de Redes", userId: ana.user.id, status: "UPLOADED", s3Key: null });
        const r = `${API}/recordings/${created.body.data.id}`;

        const read = await request(app).get(r).set(bearer(ana.token));
        expect(read.status).toBe(200);
        expect(read.body.data).toMatchObject({ id: created.body.data.id, audioFile: null, transcription: null, summaries: [] });

        const updated = await request(app).patch(r).set(bearer(ana.token)).send({ title: "Clase de Redes (v2)" });
        expect(updated.status).toBe(200);
        expect(updated.body.data.title).toBe("Clase de Redes (v2)");

        expect((await request(app).delete(r).set(bearer(ana.token))).status).toBe(204);
        expect((await request(app).get(r).set(bearer(ana.token))).status).toBe(404);
    });

    it("cuerpo inválido → 400 con details por campo", async () => {
        const res = await request(app).post(`${API}/recordings`).set(bearer(ana.token)).send({ title: "", durationSec: -5 });
        expect(res.status).toBe(400);
        const fields = res.body.error.details.map((d: { field: string }) => d.field);
        expect(fields).toEqual(expect.arrayContaining(["title", "durationSec"]));
    });

    it("JSON mal formado → 400", async () => {
        const res = await request(app).post(`${API}/recordings`).set(bearer(ana.token)).set("Content-Type", "application/json").send('{"title": ');
        expect(res.status).toBe(400);
    });

    it("id inexistente → 404 y id mal formado → 400", async () => {
        expect((await request(app).get(`${API}/recordings/${MISSING}`).set(bearer(ana.token))).status).toBe(404);
        expect((await request(app).patch(`${API}/recordings/${MISSING}`).set(bearer(ana.token)).send({ title: "x" })).status).toBe(404);
        expect((await request(app).get(`${API}/recordings/123`).set(bearer(ana.token))).status).toBe(400);
    });

    it("borrar una grabación borra su transcripción y sus resúmenes", async () => {
        const rec = await createRecording(ana.user.id, { status: "DONE" });
        await prisma.transcription.create({ data: { recordingId: rec.id, fullText: "Hola" } });
        await prisma.summary.create({ data: { recordingId: rec.id, template: "CLASS", content: "Resumen" } });

        expect((await request(app).delete(`${API}/recordings/${rec.id}`).set(bearer(ana.token))).status).toBe(204);
        expect(await prisma.transcription.count()).toBe(0);
        expect(await prisma.summary.count()).toBe(0);
    });

    it("un usuario con grabaciones no se puede borrar (409); sin ellas sí (204)", async () => {
        await createRecording(beto.user.id);
        expect((await request(app).delete(`${API}/users/${beto.user.id}`).set(bearer(admin.token))).status).toBe(409);
        expect((await request(app).delete(`${API}/users/${ana.user.id}`).set(bearer(admin.token))).status).toBe(204);
    });

    it("procesar sin AWS configurado → 503 EXTERNAL_SERVICE_UNAVAILABLE", async () => {
        const rec = await createRecording(ana.user.id);
        const res = await request(app).post(`${API}/recordings/${rec.id}/process`).set(bearer(ana.token));
        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe("EXTERNAL_SERVICE_UNAVAILABLE");
    });
});
