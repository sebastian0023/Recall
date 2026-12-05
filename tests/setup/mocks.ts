import { vi } from "vitest";
import type * as TranscribeClient from "../../src/services/transcribe.client.ts";

vi.mock("../../src/services/mail.service.ts", () => ({
    sendVerificationEmail: vi.fn(async () => undefined),
    sendPasswordResetEmail: vi.fn(async () => undefined),
    sendSummaryReadyEmail: vi.fn(async () => undefined),
}));

vi.mock("../../src/services/transcribe.client.ts", async (importOriginal) => ({
    ...(await importOriginal<typeof TranscribeClient>()),
    startJob: vi.fn(async () => undefined),
    getJob: vi.fn(async () => ({ status: "IN_PROGRESS" })),
    readResult: vi.fn(async () => ({ fullText: "", segments: [] })),
}));

vi.mock("../../src/services/bedrock.client.ts", () => ({
    summarize: vi.fn(async () => ({ text: "Resumen de prueba", stopReason: "end_turn", inputTokens: 10, outputTokens: 5 })),
}));
