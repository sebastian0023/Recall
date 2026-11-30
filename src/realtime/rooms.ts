import { z } from "zod";
import { ApiError } from "../lib/apiError.js";
import { logger } from "../lib/logger.js";
import { assertCanAccess } from "../lib/permissions.js";
import { prisma } from "../lib/prisma.js";
import { uuid } from "../schemas/common.schema.js";
import { type RoomAck, recordingRoom } from "./events.js";
import type { RealtimeSocket } from "./io.js";

const roomPayload = z.object({ recordingId: uuid });

function reply(ack: unknown, result: RoomAck) {
    if (typeof ack === "function") (ack as (result: RoomAck) => void)(result);
}

async function joinRecording(socket: RealtimeSocket, payload: unknown): Promise<RoomAck> {
    const input = roomPayload.safeParse(payload);
    if (!input.success) return { ok: false, code: "INVALID_ID" };
    const { recordingId } = input.data;

    const recording = await prisma.recording.findUnique({ where: { id: recordingId }, select: { userId: true } });
    if (!recording) return { ok: false, code: "NOT_FOUND" };
    try {
        assertCanAccess(socket.data.user, recording.userId);
    } catch (err) {
        if (err instanceof ApiError) return { ok: false, code: "FORBIDDEN" };
        throw err;
    }

    await socket.join(recordingRoom(recordingId));
    return { ok: true };
}

export function registerRoomHandlers(socket: RealtimeSocket) {
    const userId = socket.data.user.id;

    socket.on("recording:join", (payload, ack) => {
        joinRecording(socket, payload)
            .then((result) => {
                const recordingId = (payload as { recordingId?: unknown } | null)?.recordingId;
                logger.info({ userId, socketId: socket.id, recordingId: typeof recordingId === "string" ? recordingId.slice(0, 64) : undefined, ...result }, "Socket recording:join");
                reply(ack, result);
            })
            .catch((err: unknown) => {
                logger.error({ err, userId, socketId: socket.id }, "Socket recording:join failed");
                reply(ack, { ok: false, code: "SERVER_ERROR" });
            });
    });

    socket.on("recording:leave", (payload, ack) => {
        const input = roomPayload.safeParse(payload);
        if (!input.success) return reply(ack, { ok: false, code: "INVALID_ID" });
        void socket.leave(recordingRoom(input.data.recordingId));
        reply(ack, { ok: true });
    });
}
