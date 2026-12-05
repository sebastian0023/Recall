import type { Request, Response } from "express";
import multer from "multer";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/lib/apiError.js";
import { errorHandler } from "../../src/middlewares/errorHandler.js";

function handle(err: unknown) {
    const log = { debug: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
    const req = { id: "req-123", log } as unknown as Request;
    const res = { statusCode: 0, body: undefined as unknown } as Response & { body: unknown };
    res.status = vi.fn((code: number) => {
        res.statusCode = code;
        return res;
    }) as unknown as Response["status"];
    res.json = vi.fn((body: unknown) => {
        res.body = body;
        return res;
    }) as unknown as Response["json"];
    errorHandler(err, req, res, vi.fn());
    return { status: res.statusCode, body: res.body as { error: Record<string, unknown> }, log };
}

const prismaError = (code: string) => Object.assign(new Error(`Prisma ${code}`), { code, name: "PrismaClientKnownRequestError" });

describe("middlewares/errorHandler", () => {
    it("responde un ApiError tal cual, con su code y el requestId", () => {
        const { status, body } = handle(new ApiError(403, "Forbidden", undefined, "EMAIL_NOT_VERIFIED"));
        expect(status).toBe(403);
        expect(body).toEqual({ error: { message: "Forbidden", code: "EMAIL_NOT_VERIFIED", requestId: "req-123" } });
    });

    it.each([
        ["P2002", 409, "Resource already exists"],
        ["P2025", 404, "Resource not found"],
        ["P2003", 409, "Operation conflicts with related resources"],
        ["P2023", 400, "Invalid id format"],
    ])("traduce el error de Prisma %s a %i sin exponer el código", (code, expected, message) => {
        const { status, body } = handle(prismaError(code));
        expect(status).toBe(expected);
        expect(body.error.message).toBe(message);
        expect(JSON.stringify(body)).not.toContain(code);
    });

    it("traduce LIMIT_FILE_SIZE de multer a 413 FILE_TOO_LARGE con el máximo del campo", () => {
        const { status, body } = handle(new multer.MulterError("LIMIT_FILE_SIZE", "audio"));
        expect(status).toBe(413);
        expect(body.error).toMatchObject({ code: "FILE_TOO_LARGE", message: "File is too large; the maximum is 25 MB" });
    });

    it.each([
        ["LIMIT_UNEXPECTED_FILE", "foto"],
        ["LIMIT_FILE_COUNT", "avatar"],
        ["LIMIT_PART_COUNT", undefined],
    ] as const)("traduce %s de multer a 400 FILE_REQUIRED", (multerCode, field) => {
        const { status, body } = handle(new multer.MulterError(multerCode, field));
        expect(status).toBe(400);
        expect(body.error.code).toBe("FILE_REQUIRED");
    });

    it("JSON mal formado responde 400 y un body enorme 413", () => {
        expect(handle(Object.assign(new SyntaxError("Unexpected token"), { body: "{" })).status).toBe(400);
        expect(handle(Object.assign(new Error("too large"), { type: "entity.too.large" })).status).toBe(413);
    });

    it("un error inesperado responde 500 sin stack ni mensaje interno, y lo registra con el stack", () => {
        const err = new Error("conexión perdida con la base en 10.0.0.5");
        const { status, body, log } = handle(err);

        expect(status).toBe(500);
        expect(body).toEqual({ error: { message: "Internal server error", requestId: "req-123" } });
        expect(JSON.stringify(body)).not.toMatch(/stack|10\.0\.0\.5|at /);
        expect(log.error).toHaveBeenCalledWith({ err }, "Unhandled error");
    });

    it("un ApiError 5xx se registra como error; uno 4xx no", () => {
        expect(handle(new ApiError(503, "Unavailable")).log.error).toHaveBeenCalled();
        expect(handle(new ApiError(404, "Not found")).log.error).not.toHaveBeenCalled();
    });
});
