import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../src/lib/permissions.js";
import { assertCanAccess, currentUser, isAdmin } from "../../src/lib/permissions.js";
import { requireRole, requireSelfOrAdmin, requireVerifiedEmail } from "../../src/middlewares/authorize.js";

const user = (overrides: Partial<AuthUser> = {}): AuthUser => ({
    id: "11111111-1111-4111-8111-000000000003",
    email: "ana@recall.test",
    name: "Ana",
    role: "USER",
    emailVerified: true,
    avatarFileId: null,
    ...overrides,
});
const ana = user();
const otro = user({ id: "11111111-1111-4111-8111-000000000004", email: "otro@recall.test" });
const admin = user({ id: "11111111-1111-4111-8111-000000000001", role: "ADMIN" });
const sinVerificar = user({ emailVerified: false });

function run(middleware: (req: Request, res: Response, next: NextFunction) => void, req: Partial<Request>) {
    const next = vi.fn();
    try {
        middleware(req as Request, {} as Response, next);
        return { passed: next.mock.calls.length === 1, error: null as unknown };
    } catch (error) {
        return { passed: false, error };
    }
}

describe("lib/permissions", () => {
    it("isAdmin solo es verdadero para ADMIN", () => {
        expect(isAdmin(admin)).toBe(true);
        expect(isAdmin(ana)).toBe(false);
    });

    it.each([
        ["el dueño entra a lo suyo", ana, ana.id, true],
        ["un usuario no entra a lo de otro", ana, otro.id, false],
        ["el admin entra a lo de cualquiera", admin, ana.id, true],
        ["el admin entra a lo suyo", admin, admin.id, true],
    ])("assertCanAccess: %s", (_caso, quien, ownerId, permitido) => {
        if (permitido) expect(() => assertCanAccess(quien, ownerId)).not.toThrow();
        else expect(() => assertCanAccess(quien, ownerId)).toThrow(expect.objectContaining({ status: 403, message: "Forbidden" }));
    });

    it("currentUser responde 401 si no hay sesión", () => {
        expect(() => currentUser({} as Request)).toThrow(expect.objectContaining({ status: 401 }));
        expect(currentUser({ user: ana } as Request)).toBe(ana);
    });
});

describe("middlewares/authorize", () => {
    it.each([
        ["USER en ruta de ADMIN", ana, ["ADMIN"], false],
        ["ADMIN en ruta de ADMIN", admin, ["ADMIN"], true],
        ["USER en ruta de USER o ADMIN", ana, ["USER", "ADMIN"], true],
    ] as const)("requireRole: %s", (_caso, quien, roles, permitido) => {
        const { passed, error } = run(requireRole(...roles), { user: quien });
        expect(passed).toBe(permitido);
        if (!permitido) expect(error).toMatchObject({ status: 403 });
    });

    it("requireRole sin sesión responde 401, no 403", () => {
        expect(run(requireRole("ADMIN"), {}).error).toMatchObject({ status: 401 });
    });

    it.each([
        ["su propio id", ana, ana.id, true],
        ["el id de otro", ana, otro.id, false],
        ["el admin con cualquier id", admin, otro.id, true],
    ])("requireSelfOrAdmin: %s", (_caso, quien, id, permitido) => {
        const { passed, error } = run(requireSelfOrAdmin, { user: quien, params: { id } });
        expect(passed).toBe(permitido);
        if (!permitido) expect(error).toMatchObject({ status: 403 });
    });

    it("requireVerifiedEmail bloquea con EMAIL_NOT_VERIFIED y deja pasar al verificado", () => {
        expect(run(requireVerifiedEmail, { user: sinVerificar }).error).toMatchObject({ status: 403, code: "EMAIL_NOT_VERIFIED" });
        expect(run(requireVerifiedEmail, { user: ana }).passed).toBe(true);
        expect(run(requireVerifiedEmail, { user: admin }).passed).toBe(true);
    });
});
