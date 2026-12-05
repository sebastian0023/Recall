import { createHash } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { consumeToken, createToken } from "../../src/lib/oneTimeToken.js";
import { createUser, prisma, resetDatabase } from "../helpers/db.js";

let userId: string;

beforeEach(async () => {
    await resetDatabase();
    userId = (await createUser()).user.id;
});

afterAll(async () => {
    await prisma.$disconnect();
});

async function consumeError(token: string, purpose: "VERIFY_EMAIL" | "RESET_PASSWORD") {
    return consumeToken(token, purpose).then(
        () => null,
        (err: unknown) => err,
    );
}

describe("lib/oneTimeToken", () => {
    it("genera 64 caracteres hexadecimales y en la BD solo guarda su sha256", async () => {
        const token = await createToken(userId, "VERIFY_EMAIL");
        expect(token).toMatch(/^[0-9a-f]{64}$/);

        const rows = await prisma.authToken.findMany({ omit: { tokenHash: false } });
        expect(rows).toHaveLength(1);
        expect(rows[0].tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
        expect(rows[0].tokenHash).not.toBe(token);
    });

    it("sirve una sola vez", async () => {
        const token = await createToken(userId, "VERIFY_EMAIL");
        expect(await consumeToken(token, "VERIFY_EMAIL")).toBe(userId);
        expect(await consumeError(token, "VERIFY_EMAIL")).toMatchObject({ status: 400, message: "Token already used" });
    });

    it("dos usos al mismo tiempo: solo uno gana", async () => {
        const token = await createToken(userId, "RESET_PASSWORD");
        const results = await Promise.allSettled([consumeToken(token, "RESET_PASSWORD"), consumeToken(token, "RESET_PASSWORD")]);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    });

    it("vence", async () => {
        const token = await createToken(userId, "RESET_PASSWORD", -1);
        expect(await consumeError(token, "RESET_PASSWORD")).toMatchObject({ status: 400, message: "Token expired" });
    });

    it("no sirve para otro propósito ni si no existe", async () => {
        const token = await createToken(userId, "VERIFY_EMAIL");
        expect(await consumeError(token, "RESET_PASSWORD")).toMatchObject({ status: 400, message: "Invalid token" });
        expect(await consumeError("a".repeat(64), "VERIFY_EMAIL")).toMatchObject({ status: 400, message: "Invalid token" });
    });

    it("pedir uno nuevo invalida el anterior sin usar del mismo propósito", async () => {
        const first = await createToken(userId, "VERIFY_EMAIL");
        const reset = await createToken(userId, "RESET_PASSWORD");
        const second = await createToken(userId, "VERIFY_EMAIL");

        expect(await consumeError(first, "VERIFY_EMAIL")).toMatchObject({ status: 400, message: "Invalid token" });
        expect(await consumeToken(second, "VERIFY_EMAIL")).toBe(userId);
        expect(await consumeToken(reset, "RESET_PASSWORD")).toBe(userId);
    });
});
