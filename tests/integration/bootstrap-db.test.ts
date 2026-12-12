import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapDatabase, type BootstrapOptions } from "../../prisma/bootstrap-db.js";
import { TEST_DATABASE_URL } from "../setup/test-env.js";

// Corre contra el mismo PostgreSQL de las pruebas, con nombres propios para no tocar la base de pruebas.
// El usuario de TEST_DATABASE_URL hace el papel del usuario maestro de RDS
const admin = new URL(TEST_DATABASE_URL);
const APP_USER = "recall_app_bootstrap_test";
const DATABASE = "recall_bootstrap_test";

const options = (appPassword: string): BootstrapOptions => ({
    host: admin.hostname,
    port: Number(admin.port || 5432),
    adminUser: decodeURIComponent(admin.username),
    adminPassword: decodeURIComponent(admin.password),
    appUser: APP_USER,
    appPassword,
    database: DATABASE,
    ssl: false,
});

async function asAdmin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
    const url = new URL(TEST_DATABASE_URL);
    url.pathname = "/postgres";
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    try {
        return await fn(client);
    } finally {
        await client.end();
    }
}

async function connectsAsApp(password: string): Promise<boolean> {
    const client = new pg.Client({ host: admin.hostname, port: Number(admin.port || 5432), user: APP_USER, password, database: DATABASE });
    try {
        await client.connect();
        return true;
    } catch {
        return false;
    } finally {
        await client.end().catch(() => undefined);
    }
}

async function dropAll() {
    await asAdmin(async (client) => {
        await client.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await client.query(`DROP ROLE IF EXISTS "${APP_USER}"`);
    });
}

beforeAll(dropAll);
afterAll(dropAll);

describe("bootstrap de la base de producción (prisma/bootstrap-db.ts)", () => {
    it("la primera vez crea el rol y la base, con el rol como dueño y sin privilegios de más", async () => {
        expect(await bootstrapDatabase(options("Primera-clave-123"))).toEqual({ role: "created", database: "created" });

        const role = await asAdmin(async (client) => {
            const { rows } = await client.query(
                `SELECT r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolcanlogin, pg_get_userbyid(d.datdba) AS owner
                 FROM pg_roles r, pg_database d WHERE r.rolname = $1 AND d.datname = $2`,
                [APP_USER, DATABASE],
            );
            return rows[0];
        });
        expect(role).toEqual({ rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolcanlogin: true, owner: APP_USER });
        expect(await connectsAsApp("Primera-clave-123")).toBe(true);
    });

    it("PUBLIC no puede conectarse a la base", async () => {
        const publicConnect = await asAdmin(async (client) => {
            const { rows } = await client.query(
                `SELECT count(*)::int AS n FROM pg_database d, aclexplode(d.datacl) a
                 WHERE d.datname = $1 AND a.grantee = 0 AND a.privilege_type = 'CONNECT'`,
                [DATABASE],
            );
            return rows[0].n;
        });
        expect(publicConnect).toBe(0);
    });

    it("se puede correr otra vez: no falla, conserva la base y deja la contraseña nueva", async () => {
        expect(await bootstrapDatabase(options("Segunda-clave-456"))).toEqual({ role: "updated", database: "existing" });

        expect(await connectsAsApp("Segunda-clave-456")).toBe(true);
        expect(await connectsAsApp("Primera-clave-123")).toBe(false);
    });

    it("una contraseña con comillas no rompe la sentencia (se escapa como literal)", async () => {
        const tricky = "a'b\"c;DROP ROLE x;--";
        await bootstrapDatabase(options(tricky));
        expect(await connectsAsApp(tricky)).toBe(true);
    });
});
