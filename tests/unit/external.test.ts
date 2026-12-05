import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/lib/apiError.js";
import { assertAwsEnabled } from "../../src/lib/aws.js";
import { callExternal, classifyExternalError, EXTERNAL_ERROR_CODES, invalidResponse } from "../../src/services/external.js";
import { assertS3Storage } from "../../src/services/storage.service.js";

const fakeLog = () => ({ debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() });
const named = (name: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(name), { name, ...extra });

async function failWith(err: unknown) {
    const log = fakeLog();
    const result = await callExternal("bedrock", "InvokeModel", log as never, () => Promise.reject(err)).catch((e: unknown) => e);
    return { error: result as ApiError, log };
}

describe("services/external", () => {
    it.each([
        ["timeout del SDK de AWS", named("TimeoutError"), 504, EXTERNAL_ERROR_CODES.timeout],
        ["timeout del SDK de Anthropic", named("APIConnectionTimeoutError"), 504, EXTERNAL_ERROR_CODES.timeout],
        ["ETIMEDOUT", Object.assign(new Error("socket"), { code: "ETIMEDOUT" }), 504, EXTERNAL_ERROR_CODES.timeout],
        ["HTTP 504 del proveedor", named("GatewayTimeout", { $metadata: { httpStatusCode: 504 } }), 504, EXTERNAL_ERROR_CODES.timeout],
        ["llave inválida", named("UnrecognizedClientException", { $metadata: { httpStatusCode: 400 } }), 502, EXTERNAL_ERROR_CODES.error],
        ["sin permisos en Bedrock", named("PermissionDeniedError", { status: 403 }), 502, EXTERNAL_ERROR_CODES.error],
        ["error desconocido", new Error("algo raro"), 502, EXTERNAL_ERROR_CODES.error],
        ["sin credenciales", named("CredentialsProviderError"), 503, EXTERNAL_ERROR_CODES.unavailable],
        ["conexión rechazada", Object.assign(new Error("refused"), { code: "ECONNREFUSED" }), 503, EXTERNAL_ERROR_CODES.unavailable],
        ["throttling (HTTP 429)", named("ThrottlingException", { $metadata: { httpStatusCode: 429 } }), 503, EXTERNAL_ERROR_CODES.unavailable],
        ["error de conexión de Anthropic", named("APIConnectionError"), 503, EXTERNAL_ERROR_CODES.unavailable],
    ])("clasifica %s", (_caso, err, status, code) => {
        expect(classifyExternalError(err)).toMatchObject({ status, code });
    });

    it("busca la causa real dentro de error.cause", () => {
        const wrapped = new Error("fallo", { cause: named("TimeoutError") });
        expect(classifyExternalError(wrapped).status).toBe(504);
    });

    it("callExternal regresa el resultado cuando la llamada sale bien", async () => {
        const log = fakeLog();
        await expect(callExternal("transcribe", "GetTranscriptionJob", log as never, async () => "ok")).resolves.toBe("ok");
        expect(log.error).not.toHaveBeenCalled();
    });

    it("timeout → 504 con mensaje público y sin el detalle del proveedor", async () => {
        const { error, log } = await failWith(named("APIConnectionTimeoutError", { message: "Request timed out after 60000ms at 10.1.2.3" }));
        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({ status: 504, code: "EXTERNAL_SERVICE_TIMEOUT", message: "Amazon Bedrock did not respond in time" });
        expect(error.message).not.toContain("10.1.2.3");
        expect(log.error).toHaveBeenCalledWith(
            expect.objectContaining({ provider: "bedrock", operation: "InvokeModel", status: 504, errorName: "APIConnectionTimeoutError" }),
            "External service call failed",
        );
    });

    it("error del proveedor → 502", async () => {
        const { error } = await failWith(named("PermissionDeniedError", { status: 403 }));
        expect(error).toMatchObject({ status: 502, code: "EXTERNAL_SERVICE_ERROR", message: "Amazon Bedrock returned an error" });
    });

    it("no disponible → 503", async () => {
        const { error } = await failWith(named("CredentialsProviderError"));
        expect(error).toMatchObject({ status: 503, code: "EXTERNAL_SERVICE_UNAVAILABLE", message: "Amazon Bedrock is unavailable, try again in a moment" });
    });

    it("una respuesta inválida del proveedor → 502 y queda en el log", () => {
        const log = fakeLog();
        expect(invalidResponse("transcribe", "ReadResult", log as never, "result is not valid JSON")).toMatchObject({ status: 502 });
        expect(log.error).toHaveBeenCalledWith(expect.objectContaining({ provider: "transcribe", reason: "result is not valid JSON" }), expect.any(String));
    });

    it("sin configurar → 503: sin S3_BUCKET o con el driver local", () => {
        expect(() => assertAwsEnabled()).toThrow(expect.objectContaining({ status: 503, code: "EXTERNAL_SERVICE_UNAVAILABLE" }));
        expect(() => assertS3Storage("Transcription")).toThrow(expect.objectContaining({ status: 503, message: "Transcription needs STORAGE_DRIVER=s3" }));
    });
});
