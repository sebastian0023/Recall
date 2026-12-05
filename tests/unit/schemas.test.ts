import type { ZodType } from "zod";
import { describe, expect, it } from "vitest";
import { loginBody, registerBody, resetPasswordBody, verifyEmailBody } from "../../src/schemas/auth.schema.js";
import { idParams } from "../../src/schemas/common.schema.js";
import { audioQuery, createRecordingBody, updateRecordingBody, uploadUrlBody } from "../../src/schemas/recording.schema.js";
import { createSummaryBody } from "../../src/schemas/summary.schema.js";
import { createTranscriptionBody } from "../../src/schemas/transcription.schema.js";
import { updateUserBody } from "../../src/schemas/user.schema.js";

const UUID = "22222222-2222-4222-8222-000000000001";
const TOKEN = "a".repeat(64);

function fieldsWithError(schema: ZodType, input: unknown): string[] {
    const result = schema.safeParse(input);
    expect(result.success).toBe(false);
    return result.success ? [] : result.error.issues.map((issue) => (issue.path.length ? issue.path.join(".") : issue.code));
}

describe("esquemas zod", () => {
    describe("registro", () => {
        const valid = { name: "Ana López", email: "ana@recall.test", password: "Recall2026!" };

        it("acepta un registro válido y recorta el nombre", () => {
            expect(registerBody.parse({ ...valid, name: "  Ana López  " }).name).toBe("Ana López");
        });

        it.each([
            ["correo mal formado", { ...valid, email: "ana-sin-arroba" }, "email"],
            ["contraseña corta", { ...valid, password: "corta" }, "password"],
            ["contraseña de más de 72 caracteres (límite de bcrypt)", { ...valid, password: "x".repeat(73) }, "password"],
            ["nombre vacío", { ...valid, name: "   " }, "name"],
        ])("rechaza %s", (_caso, input, field) => {
            expect(fieldsWithError(registerBody, input)).toContain(field);
        });

        it("rechaza campos de más, como role", () => {
            expect(fieldsWithError(registerBody, { ...valid, role: "ADMIN" })).toContain("unrecognized_keys");
        });
    });

    it("login exige contraseña pero no revisa su formato", () => {
        expect(loginBody.safeParse({ email: "ana@recall.test", password: "x" }).success).toBe(true);
        expect(fieldsWithError(loginBody, { email: "ana@recall.test", password: "" })).toContain("password");
    });

    it("los tokens de un solo uso son 64 caracteres hexadecimales", () => {
        expect(verifyEmailBody.safeParse({ token: TOKEN }).success).toBe(true);
        expect(fieldsWithError(verifyEmailBody, { token: "abc" })).toContain("token");
        expect(fieldsWithError(resetPasswordBody, { token: TOKEN, password: "corta" })).toContain("password");
    });

    it("los ids son UUID", () => {
        expect(idParams.safeParse({ id: UUID }).success).toBe(true);
        expect(fieldsWithError(idParams, { id: "123" })).toContain("id");
    });

    describe("grabaciones", () => {
        it("se crea sin audio y rechaza duración negativa o campos de más", () => {
            expect(createRecordingBody.safeParse({ title: "Clase" }).success).toBe(true);
            expect(fieldsWithError(createRecordingBody, { title: "Clase", durationSec: -1 })).toContain("durationSec");
            expect(fieldsWithError(createRecordingBody, { title: "Clase", userId: "no-uuid" })).toContain("userId");
            expect(fieldsWithError(createRecordingBody, { title: "Clase", extra: true })).toContain("unrecognized_keys");
        });

        it("al actualizar pide al menos un campo y un estado válido", () => {
            expect(updateRecordingBody.safeParse({}).success).toBe(false);
            expect(fieldsWithError(updateRecordingBody, { status: "LISTO" })).toContain("status");
            expect(updateRecordingBody.safeParse({ status: "DONE" }).success).toBe(true);
        });

        it("la URL de subida directa solo acepta extensiones y tipos de audio", () => {
            expect(uploadUrlBody.safeParse({ filename: "reunion.MP3", contentType: "audio/mpeg" }).success).toBe(true);
            expect(fieldsWithError(uploadUrlBody, { filename: "virus.exe", contentType: "audio/mpeg" })).toContain("filename");
            expect(fieldsWithError(uploadUrlBody, { filename: "reunion.mp3", contentType: "text/plain" })).toContain("contentType");
        });

        it("?download acepta true/false y lo convierte en booleano", () => {
            expect(audioQuery.parse({ download: "true" })).toEqual({ download: true });
            expect(audioQuery.parse({ download: "0" })).toEqual({ download: false });
            expect(fieldsWithError(audioQuery, { download: "quizá" })).toContain("download");
        });
    });

    it("resúmenes: plantilla del enum y contenido no vacío", () => {
        expect(createSummaryBody.safeParse({ recordingId: UUID, template: "CLASS", content: "Texto" }).success).toBe(true);
        expect(fieldsWithError(createSummaryBody, { recordingId: UUID, template: "POEMA", content: "Texto" })).toContain("template");
        expect(fieldsWithError(createSummaryBody, { recordingId: UUID, template: "CLASS", content: "" })).toContain("content");
    });

    it("transcripciones: idioma con formato y segmentos con fin mayor o igual al inicio", () => {
        const base = { recordingId: UUID, fullText: "Hola" };
        expect(createTranscriptionBody.safeParse({ ...base, language: "es-MX" }).success).toBe(true);
        expect(fieldsWithError(createTranscriptionBody, { ...base, language: "español" })).toContain("language");
        expect(fieldsWithError(createTranscriptionBody, { ...base, segments: [{ speaker: "spk_0", startMs: 500, endMs: 100, text: "x" }] })).toContain(
            "segments.0.endMs",
        );
    });

    it("usuarios: al menos un campo, rol del enum y correo válido", () => {
        expect(updateUserBody.safeParse({}).success).toBe(false);
        expect(fieldsWithError(updateUserBody, { role: "ROOT" })).toContain("role");
        expect(fieldsWithError(updateUserBody, { email: "mal" })).toContain("email");
        expect(updateUserBody.safeParse({ name: "Nuevo nombre" }).success).toBe(true);
    });
});
