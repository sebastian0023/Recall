import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { sendSummaryReadyEmail } from "../../src/services/mail.service.js";
import { bearer, createRecording } from "../helpers/api.js";
import { createUser, prisma, resetDatabase } from "../helpers/db.js";

const API = "/api/v1";

let ana: Awaited<ReturnType<typeof createUser>>;
let beto: Awaited<ReturnType<typeof createUser>>;
let recordingId: string;

beforeEach(async () => {
    await resetDatabase();
    vi.clearAllMocks();
    ana = await createUser({ email: "ana@recall.test" });
    beto = await createUser({ email: "beto@recall.test" });
    recordingId = (await createRecording(ana.user.id, { status: "DONE" })).id;
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe("transcripciones (integración)", () => {
    it("CRUD con una sola transcripción por grabación", async () => {
        const body = { recordingId, fullText: "Hola equipo", segments: [{ speaker: "spk_0", startMs: 0, endMs: 900, text: "Hola equipo" }] };
        const created = await request(app).post(`${API}/transcriptions`).set(bearer(ana.token)).send(body);
        expect(created.status).toBe(201);
        const t = `${API}/transcriptions/${created.body.data.id}`;

        expect((await request(app).post(`${API}/transcriptions`).set(bearer(ana.token)).send(body)).status).toBe(409);
        expect((await request(app).get(t).set(bearer(ana.token))).body.data.recording.id).toBe(recordingId);
        expect((await request(app).get(`${API}/transcriptions?recordingId=${recordingId}`).set(bearer(ana.token))).body.data).toHaveLength(1);
        expect((await request(app).get(`${API}/recordings/${recordingId}/transcription`).set(bearer(ana.token))).status).toBe(200);
        expect((await request(app).patch(t).set(bearer(ana.token)).send({ fullText: "Hola a todos" })).body.data.fullText).toBe("Hola a todos");
        expect((await request(app).get(t).set(bearer(beto.token))).status).toBe(403);
        expect((await request(app).delete(t).set(bearer(ana.token))).status).toBe(204);
        expect((await request(app).get(t).set(bearer(ana.token))).status).toBe(404);
    });

    it("segmento con fin antes del inicio → 400", async () => {
        const res = await request(app)
            .post(`${API}/transcriptions`)
            .set(bearer(ana.token))
            .send({ recordingId, fullText: "x", segments: [{ speaker: "spk_0", startMs: 900, endMs: 100, text: "x" }] });
        expect(res.status).toBe(400);
    });
});

describe("resúmenes (integración)", () => {
    it("crear avisa al dueño por correo (simulado) y el CRUD funciona", async () => {
        const created = await request(app).post(`${API}/summaries`).set(bearer(ana.token)).send({ recordingId, template: "CLASS", content: "Tema: redes" });
        expect(created.status).toBe(201);
        await vi.waitFor(() => expect(sendSummaryReadyEmail).toHaveBeenCalledTimes(1));
        const s = `${API}/summaries/${created.body.data.id}`;

        expect((await request(app).get(`${API}/summaries?template=CLASS`).set(bearer(ana.token))).body.data).toHaveLength(1);
        expect((await request(app).get(`${API}/recordings/${recordingId}/summaries`).set(bearer(ana.token))).body.data).toHaveLength(1);
        expect((await request(app).patch(s).set(bearer(ana.token)).send({ content: "Tema: redes (v2)" })).body.data.content).toBe("Tema: redes (v2)");
        expect((await request(app).get(s).set(bearer(beto.token))).status).toBe(403);
        expect((await request(app).delete(s).set(bearer(ana.token))).status).toBe(204);
        expect((await request(app).get(s).set(bearer(ana.token))).status).toBe(404);
    });

    it("plantilla inválida → 400 y en grabación ajena → 403", async () => {
        expect((await request(app).post(`${API}/summaries`).set(bearer(ana.token)).send({ recordingId, template: "POEMA", content: "x" })).status).toBe(400);
        expect((await request(app).post(`${API}/summaries`).set(bearer(beto.token)).send({ recordingId, template: "CLASS", content: "x" })).status).toBe(403);
    });
});
