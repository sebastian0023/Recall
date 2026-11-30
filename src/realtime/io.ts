import type { Server as HttpServer } from "node:http";
import { parse as parseCookies } from "cookie";
import { Server, type Socket } from "socket.io";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { logger } from "../lib/logger.js";
import type { AuthUser } from "../lib/permissions.js";
import { SESSION_COOKIE, userFromToken } from "../middlewares/auth.js";
import type { ClientToServerEvents, ServerToClientEvents } from "./events.js";
import { registerRoomHandlers } from "./rooms.js";

export interface SocketData {
    user: AuthUser;
}

export type RealtimeServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type RealtimeSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export const ADMIN_ROOM = "role:admin";
export const userRoom = (userId: string) => `user:${userId}`;

let io: RealtimeServer | undefined;

export class UnauthorizedSocketError extends Error {
    readonly data = { code: "UNAUTHORIZED" as const };

    constructor() {
        super("No autorizado");
    }
}

function tokenFrom(socket: RealtimeSocket): string | undefined {
    const auth = (socket.handshake.auth ?? {}) as { token?: unknown };
    if (typeof auth.token === "string" && auth.token.trim()) return auth.token.trim().replace(/^Bearer\s+/i, "");
    const header = socket.handshake.headers.cookie;
    return header ? parseCookies(header)[SESSION_COOKIE] || undefined : undefined;
}

async function authenticate(socket: RealtimeSocket, next: (err?: Error) => void) {
    const token = tokenFrom(socket);
    try {
        if (!token) throw new ApiError(401, "Missing token");
        socket.data.user = await userFromToken(token);
        next();
    } catch (err) {
        const reason = err instanceof ApiError ? err.message : "Could not validate the session";
        logger.warn({ socketId: socket.id, reason }, "Socket connection rejected");
        next(new UnauthorizedSocketError());
    }
}

function onConnection(socket: RealtimeSocket) {
    const { user } = socket.data;
    void socket.join(userRoom(user.id));
    if (user.role === "ADMIN") void socket.join(ADMIN_ROOM);
    logger.info({ userId: user.id, socketId: socket.id, role: user.role }, "Socket connected");
    registerRoomHandlers(socket);

    socket.on("disconnect", (reason) => {
        logger.info({ userId: user.id, socketId: socket.id, reason }, "Socket disconnected");
    });
}

export function initRealtime(httpServer: HttpServer): RealtimeServer {
    if (io) return io;
    io = new Server(httpServer, { cors: { origin: env.CORS_ORIGINS, credentials: true } });
    io.use(authenticate);
    io.on("connection", onConnection);
    return io;
}

export function getIo(): RealtimeServer | undefined {
    return io;
}
