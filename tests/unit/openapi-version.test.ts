import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openapiSpec } from "../../src/docs/swagger.js";

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

describe("documentación del API", () => {
    it("info.version de OpenAPI es la misma que la version de package.json", () => {
        expect((openapiSpec as { info: { version: string } }).info.version).toBe(pkg.version);
    });

    it("documenta las rutas de todos los módulos", () => {
        const paths = Object.keys((openapiSpec as { paths: Record<string, unknown> }).paths);
        for (const path of ["/health", "/auth/login", "/users/{id}/avatar", "/recordings/{id}/audio", "/recordings/{id}/summarize", "/summaries", "/transcriptions"]) {
            expect(paths).toContain(path);
        }
    });
});
