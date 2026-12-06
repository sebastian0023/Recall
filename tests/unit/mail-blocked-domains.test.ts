import type { Logger } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as MailService from "../../src/services/mail.service.js";

// tests/setup/mocks.ts reemplaza mail.service en todas las pruebas; aquí se importa el módulo real (vi.importActual)
// con nodemailer simulado, para comprobar que a un dominio bloqueado no se intenta mandar nada
const sendMail = vi.hoisted(() => vi.fn(async () => ({ messageId: "prueba" })));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

const ORIGINAL = process.env.MAIL_BLOCKED_DOMAINS;

async function loadMail(blocked: string) {
    vi.resetModules();
    process.env.MAIL_BLOCKED_DOMAINS = blocked;
    return vi.importActual<typeof MailService>("../../src/services/mail.service.js");
}

function fakeLog() {
    return { info: vi.fn(), warn: vi.fn() } as unknown as Logger & { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
}

beforeEach(() => sendMail.mockClear());
afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.MAIL_BLOCKED_DOMAINS;
    else process.env.MAIL_BLOCKED_DOMAINS = ORIGINAL;
});

describe("isBlockedRecipient", () => {
    it.each([
        ["ana.lopez@recall.app", true],
        ["ANA.LOPEZ@Recall.APP", true],
        ["alguien@mx.recall.app", true],
        ["alguien@notrecall.app", false],
        ["alguien@recall.app.example.com", false],
        ["alguien@gmail.com", false],
    ])("%s con [recall.app] → %s", async (email, expected) => {
        const { isBlockedRecipient } = await loadMail("");
        expect(isBlockedRecipient(email, ["recall.app"])).toBe(expected);
    });

    it("sin dominios bloqueados no bloquea nada", async () => {
        const { isBlockedRecipient } = await loadMail("");
        expect(isBlockedRecipient("ana.lopez@recall.app")).toBe(false);
    });
});

describe("envío con MAIL_BLOCKED_DOMAINS", () => {
    const ana = { id: "11111111-1111-4111-8111-000000000003", email: "ana.lopez@recall.app", name: "Ana López" };

    it("a un dominio bloqueado no llama al SMTP, regresa false y lo anota en el log sin el correo", async () => {
        const { sendPasswordResetEmail } = await loadMail("recall.app");
        const log = fakeLog();

        await expect(sendPasswordResetEmail(ana, "https://recall.example/reset-password?token=secreto", log)).resolves.toBe(false);

        expect(sendMail).not.toHaveBeenCalled();
        expect(log.info).toHaveBeenCalledWith({ mail: "reset-password", userId: ana.id, reason: "blocked_domain" }, "Email not sent");
        expect(JSON.stringify(log.info.mock.calls)).not.toContain("ana.lopez@");
        expect(JSON.stringify(log.info.mock.calls)).not.toContain("secreto");
    });

    it("a cualquier otro dominio sí lo manda", async () => {
        const { sendPasswordResetEmail } = await loadMail("recall.app");
        const log = fakeLog();

        await expect(sendPasswordResetEmail({ ...ana, email: "ana@gmail.com" }, "https://recall.example/reset-password?token=t", log)).resolves.toBe(true);

        expect(sendMail).toHaveBeenCalledTimes(1);
        expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "ana@gmail.com" }));
        expect(log.info).toHaveBeenCalledWith({ mail: "reset-password", userId: ana.id }, "Email sent");
    });
});
