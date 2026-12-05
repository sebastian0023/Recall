import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { initRealtime } from "../../src/realtime/io.js";
import { bearer, createRecording, expiredToken } from "../helpers/api.js";
import { createUser, prisma, resetDatabase } from "../helpers/db.js";
import { mp3 } from "../helpers/files.js";

let server: Server;
let url: string;
const clients: Socket[] = [];

beforeAll(async () => {
    server = createServer(app);
    initRealtime(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
});

beforeEach(async () => {
    await resetDatabase();
});

afterEach(() => {
    while (clients.length) clients.pop()?.close();
});

function open(token?: string): Socket {
    const socket = connect(url, { auth: token ? { token } : {}, transports: ["websocket"], reconnection: false, forceNew: true });
    clients.push(socket);
    return socket;
}

function connected(socket: Socket) {
    return new Promise<void>((resolve, reject) => {
        socket.once("connect", () => resolve());
        socket.once("connect_error", reject);
    });
}

function rejected(socket: Socket) {
    return new Promise<Error & { data?: { code?: string } }>((resolve, reject) => {
        socket.once("connect", () => reject(new Error("should not connect")));
        socket.once("connect_error", resolve);
    });
}

function collect(socket: Socket, event: string) {
    const received: unknown[] = [];
    socket.on(event, (payload) => received.push(payload));
    return received;
}

const settle = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Socket.IO (integración)", () => {
    it("sin token → connect_error con code UNAUTHORIZED", async () => {
        const err = await rejected(open());
        expect(err.message).toBe("No autorizado");
        expect(err.data).toEqual({ code: "UNAUTHORIZED" });
    });

    it("con token inválido o expirado → UNAUTHORIZED", async () => {
        const { user } = await createUser();
        expect((await rejected(open("abc.def.ghi"))).data?.code).toBe("UNAUTHORIZED");
        expect((await rejected(open(expiredToken(user.id)))).data?.code).toBe("UNAUTHORIZED");
    });

    it("con token válido conecta", async () => {
        const { token } = await createUser();
        const socket = open(token);
        await connected(socket);
        expect(socket.connected).toBe(true);
    });

    it("recording:join responde con ack: ok para el dueño, FORBIDDEN para otro, INVALID_ID y NOT_FOUND", async () => {
        const ana = await createUser();
        const beto = await createUser();
        const rec = await createRecording(ana.user.id);
        const sa = open(ana.token);
        const sb = open(beto.token);
        await Promise.all([connected(sa), connected(sb)]);

        const join = (s: Socket, payload: unknown) => s.emitWithAck("recording:join", payload);
        expect(await join(sa, { recordingId: rec.id })).toEqual({ ok: true });
        expect(await join(sb, { recordingId: rec.id })).toEqual({ ok: false, code: "FORBIDDEN" });
        expect(await join(sb, { recordingId: "abc" })).toEqual({ ok: false, code: "INVALID_ID" });
        expect(await join(sb, { recordingId: "00000000-0000-4000-8000-000000000000" })).toEqual({ ok: false, code: "NOT_FOUND" });
    });

    it("recording:status le llega al dueño y al admin, y no a otro usuario", async () => {
        const ana = await createUser();
        const beto = await createUser();
        const admin = await createUser({ role: "ADMIN" });
        const rec = await createRecording(ana.user.id, { status: "DONE" });

        const [sa, sb, sadmin] = [open(ana.token), open(beto.token), open(admin.token)];
        await Promise.all([connected(sa), connected(sb), connected(sadmin)]);
        const [forAna, forBeto, forAdmin] = [collect(sa, "recording:status"), collect(sb, "recording:status"), collect(sadmin, "recording:status")];
        const filesForBeto = collect(sb, "recording:file");

        const res = await request(app).put(`/api/v1/recordings/${rec.id}/audio`).set(bearer(ana.token)).attach("audio", mp3(), "clase.mp3");
        expect(res.status).toBe(201);
        await settle();

        expect(forAna).toEqual([{ recordingId: rec.id, status: "UPLOADED" }]);
        expect(forAdmin).toEqual([{ recordingId: rec.id, status: "UPLOADED" }]);
        expect(forBeto).toEqual([]);
        expect(filesForBeto).toEqual([]);
    });

    it("summary:created llega una sola vez aunque el dueño esté en su room y en la de la grabación", async () => {
        const ana = await createUser();
        const rec = await createRecording(ana.user.id, { status: "DONE" });
        const sa = open(ana.token);
        await connected(sa);
        await sa.emitWithAck("recording:join", { recordingId: rec.id });
        const received = collect(sa, "summary:created");

        await request(app).post("/api/v1/summaries").set(bearer(ana.token)).send({ recordingId: rec.id, template: "MEETING", content: "Acuerdos" });
        await settle();

        expect(received).toHaveLength(1);
        expect(received[0]).toMatchObject({ recordingId: rec.id, template: "MEETING" });
        expect(JSON.stringify(received)).not.toMatch(/@|eyJhbGci|s3Key/);
    });
});
