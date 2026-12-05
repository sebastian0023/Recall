import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler } from "../../src/middlewares/errorHandler.js";
import { uploadSingle } from "../../src/middlewares/upload.js";
import { exe, mp3, png, text } from "../helpers/files.js";

function appFor(kind: "RECORDING_AUDIO" | "AVATAR") {
    const app = express();
    app.use((req: Request, _res: Response, next: NextFunction) => {
        Object.assign(req, { id: "test-request", log: { debug: () => undefined, error: () => undefined, info: () => undefined, warn: () => undefined } });
        next();
    });
    app.put("/upload", uploadSingle(kind), (req, res) => {
        const { extension, mimeType, originalName, sizeBytes } = req.upload!;
        res.status(201).json({ extension, mimeType, originalName, sizeBytes });
    });
    app.use(errorHandler);
    return app;
}

describe("validación de archivos por contenido", () => {
    it("un mp3 real pasa y el tipo sale del contenido, no del nombre ni del Content-Type", async () => {
        const res = await request(appFor("RECORDING_AUDIO"))
            .put("/upload")
            .attach("audio", mp3(), { filename: "Reunión.bin", contentType: "application/octet-stream" });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ extension: "mp3", mimeType: "audio/mpeg", originalName: "Reunión.bin" });
    });

    it("un .txt renombrado a .mp3 se rechaza con 422 INVALID_FILE_TYPE", async () => {
        const res = await request(appFor("RECORDING_AUDIO"))
            .put("/upload")
            .attach("audio", text(), { filename: "clase.mp3", contentType: "audio/mpeg" });

        expect(res.status).toBe(422);
        expect(res.body.error).toMatchObject({ code: "INVALID_FILE_TYPE" });
        expect(res.body.error.details[0]).toMatchObject({ field: "audio", message: "Could not detect the file type from its content" });
    });

    it("un .exe renombrado a .png no pasa como avatar", async () => {
        const res = await request(appFor("AVATAR")).put("/upload").attach("avatar", exe(), { filename: "foto.png", contentType: "image/png" });
        expect(res.status).toBe(422);
        expect(res.body.error.details[0].message).toContain("msdownload");
    });

    it("una imagen real no pasa como audio", async () => {
        const res = await request(appFor("RECORDING_AUDIO")).put("/upload").attach("audio", png(), { filename: "audio.mp3", contentType: "audio/mpeg" });
        expect(res.status).toBe(422);
        expect(res.body.error.details[0].message).toBe("Detected image/png");
    });

    it("un PNG real pasa como avatar", async () => {
        const res = await request(appFor("AVATAR")).put("/upload").attach("avatar", png(), "foto.png");
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ extension: "png", mimeType: "image/png" });
    });

    it("sin archivo o en otro campo responde 400 FILE_REQUIRED", async () => {
        const sinArchivo = await request(appFor("AVATAR")).put("/upload").field("nombre", "x");
        const otroCampo = await request(appFor("AVATAR")).put("/upload").attach("foto", png(), "foto.png");

        expect(sinArchivo.status).toBe(400);
        expect(sinArchivo.body.error.code).toBe("FILE_REQUIRED");
        expect(otroCampo.status).toBe(400);
        expect(otroCampo.body.error.code).toBe("FILE_REQUIRED");
    });

    it("un avatar de más de 2 MB responde 413 FILE_TOO_LARGE", async () => {
        const grande = Buffer.concat([png(), Buffer.alloc(2 * 1024 * 1024)]);
        const res = await request(appFor("AVATAR")).put("/upload").attach("avatar", grande, "grande.png");
        expect(res.status).toBe(413);
        expect(res.body.error).toMatchObject({ code: "FILE_TOO_LARGE", message: "File is too large; the maximum is 2 MB" });
    });
});
