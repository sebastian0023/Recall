import { execSync } from "node:child_process";
import { rm } from "node:fs/promises";
import pg from "pg";
import { applyTestEnv, TEST_DATABASE_URL, TEST_STORAGE_DIR } from "./test-env.js";

async function createDatabaseIfMissing() {
    const url = new URL(TEST_DATABASE_URL);
    const name = url.pathname.slice(1);
    url.pathname = "/postgres";
    const client = new pg.Client({ connectionString: url.toString() });
    try {
        await client.connect();
    } catch (err) {
        throw new Error(
            `Could not connect to PostgreSQL for the tests (${url.host}). Start it with "docker compose up -d db" or set TEST_DATABASE_URL. ${(err as Error).message}`,
            { cause: err },
        );
    }
    try {
        const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
        if (!rowCount) await client.query(`CREATE DATABASE "${name.replace(/"/g, "")}"`);
    } finally {
        await client.end();
    }
}

export async function setup() {
    applyTestEnv();
    await createDatabaseIfMissing();
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: process.env });
}

export async function teardown() {
    await rm(TEST_STORAGE_DIR, { recursive: true, force: true });
}
