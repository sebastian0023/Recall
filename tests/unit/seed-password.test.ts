import { describe, expect, it } from "vitest";
import { DEV_SEED_PASSWORD, resolveSeedPassword } from "../../prisma/seed-password.js";

const PROD_PASSWORD = "Contrasena-De-Prod-2026";

function errorOf(vars: NodeJS.ProcessEnv): string {
    try {
        resolveSeedPassword(vars);
    } catch (err) {
        return (err as Error).message;
    }
    throw new Error("resolveSeedPassword debió rechazar esta configuración");
}

describe("contraseña del seed (SEED_PASSWORD)", () => {
    it("en desarrollo, sin SEED_PASSWORD, usa la del README (Recall2026!)", () => {
        expect(resolveSeedPassword({ NODE_ENV: "development" })).toBe("Recall2026!");
        expect(resolveSeedPassword({ NODE_ENV: "test", SEED_PASSWORD: "" })).toBe(DEV_SEED_PASSWORD);
    });

    it("en desarrollo, si se define, usa SEED_PASSWORD", () => {
        expect(resolveSeedPassword({ NODE_ENV: "development", SEED_PASSWORD: "Otra-Local-1" })).toBe("Otra-Local-1");
    });

    it("en producción usa SEED_PASSWORD", () => {
        expect(resolveSeedPassword({ NODE_ENV: "production", SEED_PASSWORD: PROD_PASSWORD })).toBe(PROD_PASSWORD);
    });

    it("en producción es obligatoria", () => {
        expect(errorOf({ NODE_ENV: "production" })).toBe("SEED_PASSWORD is required when NODE_ENV=production");
        expect(errorOf({ NODE_ENV: "production", SEED_PASSWORD: "" })).toBe("SEED_PASSWORD is required when NODE_ENV=production");
    });

    it("en producción rechaza la contraseña de desarrollo, que está publicada en el repositorio", () => {
        expect(errorOf({ NODE_ENV: "production", SEED_PASSWORD: DEV_SEED_PASSWORD })).toContain("must not use the development password");
    });

    it("en producción pide al menos 12 caracteres", () => {
        expect(errorOf({ NODE_ENV: "production", SEED_PASSWORD: "Corta-2026!" })).toContain("at least 12 characters");
    });

    it("en cualquier entorno, entre 8 y 72 caracteres (como el registro y el límite de bcrypt)", () => {
        expect(errorOf({ NODE_ENV: "development", SEED_PASSWORD: "corta" })).toBe("SEED_PASSWORD must be between 8 and 72 characters long");
        expect(errorOf({ NODE_ENV: "production", SEED_PASSWORD: "x".repeat(73) })).toBe("SEED_PASSWORD must be between 8 and 72 characters long");
    });

    it("ningún mensaje de error incluye el valor", () => {
        for (const value of ["corta", DEV_SEED_PASSWORD, "Corta-2026!", "x".repeat(73)]) {
            expect(errorOf({ NODE_ENV: "production", SEED_PASSWORD: value })).not.toContain(value);
        }
    });
});
