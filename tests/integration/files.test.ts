import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { bearer, createRecording, pathOf } from "../helpers/api.js";
import { createUser, prisma, resetDatabase } from "../helpers/db.js";
import { exe, mp3, png, text } from "../helpers/files.js";

const API = "/api/v1";

let ana: Awaited<ReturnType<typeof createUser>>;
let beto: Awaited<ReturnType<typeof createUser>>;

beforeEach(async () => {
    await resetDatabase();
    ana = await createUser({ email: "ana@recall.test" });
    beto = await createUser({ email: "beto@recall.test" });
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe("avatar (integración, driver local)", () => {
    const avatar = () => `${API}/users/${ana.user.id}/avatar`;

    it("sube un avatar válido, se ve sin sesión y se borra", async () => {
        const up = await request(app).put(avatar()).set(bearer(ana.token)).attach("avatar", png(), "foto.png");
        expect(up.status).toBe(201);
        expect(up.body.data).toMatchObject({ originalName: "foto.png", mimeType: "image/png" });
        expect(up.text).not.toContain('"key"');

        const pub = await request(app).get(avatar());
        expect(pub.status).toBe(302);
        const file = await request(app).get(pathOf(pub.headers.location));
        expect(file.status).toBe(200);
        expect(file.headers["content-type"]).toBe("image/png");

        const me = await request(app).get(`${API}/auth/me`).set(bearer(ana.token));
        expect(me.body.data.avatar.id).toBe(up.body.data.id);

        expect((await request(app).delete(avatar()).set(bearer(ana.token))).status).toBe(204);
        expect((await request(app).get(avatar())).status).toBe(404);
    });

    it("mayor a 2 MB → 413 FILE_TOO_LARGE", async () => {
        const res = await request(app).put(avatar()).set(bearer(ana.token)).attach("avatar", Buffer.concat([png(), Buffer.alloc(2 * 1024 * 1024)]), "grande.png");
        expect(res.status).toBe(413);
        expect(res.body.error.code).toBe("FILE_TOO_LARGE");
    });

    it("contenido falso → 422 INVALID_FILE_TYPE (texto y .exe renombrados a .png)", async () => {
        for (const contenido of [text(), exe()]) {
            const res = await request(app).put(avatar()).set(bearer(ana.token)).attach("avatar", contenido, { filename: "foto.png", contentType: "image/png" });
            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe("INVALID_FILE_TYPE");
        }
    });

    it("sin archivo → 400, sin sesión → 401 y avatar ajeno → 403", async () => {
        expect((await request(app).put(avatar()).set(bearer(ana.token)).field("x", "y")).status).toBe(400);
        expect((await request(app).put(avatar()).attach("avatar", png(), "foto.png")).status).toBe(401);
        expect((await request(app).put(avatar()).set(bearer(beto.token)).attach("avatar", png(), "foto.png")).status).toBe(403);
    });
});

describe("audio de la grabación (integración, driver local)", () => {
    it("sube, descarga con URL firmada, es privado y se borra", async () => {
        const rec = await createRecording(ana.user.id, { status: "DONE" });
        const a = `${API}/recordings/${rec.id}/audio`;

        const up = await request(app).put(a).set(bearer(ana.token)).attach("audio", mp3(), "clase.mp3");
        expect(up.status).toBe(201);
        expect(up.body.data.mimeType).toBe("audio/mpeg");
        const after = await prisma.recording.findUniqueOrThrow({ where: { id: rec.id } });
        expect(after.status).toBe("UPLOADED");
        expect(after.s3Key).toMatch(new RegExp(`^recordings/${ana.user.id}/[0-9a-f-]{36}\\.mp3$`));

        expect((await request(app).get(a)).status).toBe(401);
        expect((await request(app).get(a).set(bearer(beto.token))).status).toBe(403);

        const redirect = await request(app).get(`${a}?download=true`).set(bearer(ana.token));
        expect(redirect.status).toBe(302);
        expect(redirect.headers["cache-control"]).toContain("no-store");
        const file = await request(app).get(pathOf(redirect.headers.location));
        expect(file.status).toBe(200);
        expect(file.headers["content-type"]).toBe("audio/mpeg");
        expect(file.headers["content-disposition"]).toMatch(/^attachment; filename="clase.mp3"/);

        const firma = new URL(redirect.headers.location);
        firma.searchParams.set("signature", "alterada");
        expect((await request(app).get(pathOf(firma.toString()))).status).toBe(403);

        expect((await request(app).delete(a).set(bearer(ana.token))).status).toBe(204);
        expect((await request(app).get(a).set(bearer(ana.token))).status).toBe(404);
    });

    it("no se reemplaza el audio de una grabación en PROCESSING (409)", async () => {
        const rec = await createRecording(ana.user.id, { status: "PROCESSING" });
        const res = await request(app).put(`${API}/recordings/${rec.id}/audio`).set(bearer(ana.token)).attach("audio", mp3(), "clase.mp3");
        expect(res.status).toBe(409);
    });
});
