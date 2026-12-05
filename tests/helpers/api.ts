import jwt from "jsonwebtoken";
import { prisma } from "../../src/lib/prisma.js";

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export function expiredToken(userId: string): string {
    return jwt.sign({ sub: userId, iat: Math.floor(Date.now() / 1000) - 7200, exp: Math.floor(Date.now() / 1000) - 3600 }, process.env.JWT_SECRET as string, {
        algorithm: "HS256",
    });
}

export function createRecording(userId: string, data: { title?: string; status?: "UPLOADED" | "PROCESSING" | "DONE" | "FAILED" } = {}) {
    return prisma.recording.create({ data: { userId, title: data.title ?? "Grabación de prueba", status: data.status ?? "UPLOADED" } });
}

export function pathOf(url: string): string {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search;
}
