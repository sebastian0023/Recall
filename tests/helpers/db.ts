import { hashPassword } from "../../src/lib/password.js";
import { prisma } from "../../src/lib/prisma.js";
import { signToken } from "../../src/lib/token.js";

export const TEST_PASSWORD = "Prueba2026!";

const TABLES = ["AuthToken", "Summary", "Transcription", "Recording", "FileAsset", "User"];

export async function resetDatabase() {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

interface UserOptions {
    email?: string;
    name?: string;
    role?: "USER" | "ADMIN";
    emailVerified?: boolean;
}

let counter = 0;

export async function createUser(options: UserOptions = {}) {
    counter += 1;
    const user = await prisma.user.create({
        data: {
            email: options.email ?? `usuario${counter}-${Date.now()}@recall.test`,
            name: options.name ?? `Usuario ${counter}`,
            role: options.role ?? "USER",
            emailVerified: options.emailVerified ?? true,
            passwordHash: await hashPassword(TEST_PASSWORD),
        },
    });
    return { user, token: signToken(user.id).token };
}

export { prisma };
