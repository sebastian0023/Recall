import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { DUMMY_HASH, hashPassword, verifyPassword } from "../../src/lib/password.js";

describe("lib/password", () => {
    it("el hash no es la contraseña en texto plano y usa bcrypt con 10 rondas", async () => {
        const hash = await hashPassword("Recall2026!");
        expect(hash).not.toContain("Recall2026!");
        expect(hash).toMatch(/^\$2[aby]\$10\$/);
        expect(bcrypt.getRounds(hash)).toBe(10);
    });

    it("la misma contraseña da hashes distintos (sal aleatoria)", async () => {
        expect(await hashPassword("Recall2026!")).not.toBe(await hashPassword("Recall2026!"));
    });

    it("acepta la contraseña correcta y rechaza una incorrecta", async () => {
        const hash = await hashPassword("Recall2026!");
        expect(await verifyPassword("Recall2026!", hash)).toBe(true);
        expect(await verifyPassword("recall2026!", hash)).toBe(false);
        expect(await verifyPassword("", hash)).toBe(false);
    });

    it("el hash de relleno no coincide con ninguna contraseña real", async () => {
        expect(DUMMY_HASH).toMatch(/^\$2[aby]\$10\$/);
        expect(await verifyPassword("Recall2026!", DUMMY_HASH)).toBe(false);
    });
});
