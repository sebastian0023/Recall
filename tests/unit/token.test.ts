import jwt from "jsonwebtoken";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/lib/apiError.js";
import { signToken, verifyToken } from "../../src/lib/token.js";

const USER_ID = "11111111-1111-4111-8111-000000000001";

function expectInvalid(token: string, message: string) {
    let error: unknown;
    try {
        verifyToken(token);
    } catch (err) {
        error = err;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, message });
}

afterEach(() => {
    vi.useRealTimers();
});

describe("lib/token", () => {
    it("firma un JWT HS256 con el id del usuario como sub y su vigencia", () => {
        const { token, expiresIn } = signToken(USER_ID);
        const decoded = jwt.decode(token, { complete: true });

        expect(decoded?.header.alg).toBe("HS256");
        expect(decoded?.payload).toMatchObject({ sub: USER_ID });
        expect(expiresIn).toBe(3600);
        expect(verifyToken(token)).toBe(USER_ID);
    });

    it("no guarda el rol ni el correo dentro del token", () => {
        const payload = jwt.decode(signToken(USER_ID).token) as Record<string, unknown>;
        expect(Object.keys(payload).sort()).toEqual(["exp", "iat", "sub"]);
    });

    it("rechaza un token con la firma alterada", () => {
        const { token } = signToken(USER_ID);
        const last = token.at(-1) === "A" ? "B" : "A";
        expectInvalid(token.slice(0, -1) + last, "Invalid token");
    });

    it("rechaza un token con el sub cambiado", () => {
        const [header, , signature] = signToken(USER_ID).token.split(".");
        const payload = Buffer.from(JSON.stringify({ sub: "11111111-1111-4111-8111-000000000002", iat: 1, exp: 9999999999 })).toString("base64url");
        expectInvalid(`${header}.${payload}.${signature}`, "Invalid token");
    });

    it("rechaza un token firmado con otra clave", () => {
        const token = jwt.sign({}, "otra-clave-que-no-es-la-del-api-0123456789abcdef", { algorithm: "HS256", subject: USER_ID });
        expectInvalid(token, "Invalid token");
    });

    it("rechaza un token sin firma (alg none)", () => {
        const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
        const payload = Buffer.from(JSON.stringify({ sub: USER_ID, exp: 9999999999 })).toString("base64url");
        expectInvalid(`${header}.${payload}.`, "Invalid token");
    });

    it("rechaza un token expirado con un mensaje propio", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
        const { token } = signToken(USER_ID);
        vi.setSystemTime(new Date("2026-12-01T11:00:01Z"));
        expectInvalid(token, "Token expired");
    });

    it("rechaza un token sin sub y cualquier texto que no sea un JWT", () => {
        const sinSub = jwt.sign({ foo: "bar" }, process.env.JWT_SECRET as string, { algorithm: "HS256" });
        expectInvalid(sinSub, "Invalid token");
        expectInvalid("no-es-un-jwt", "Invalid token");
    });
});
