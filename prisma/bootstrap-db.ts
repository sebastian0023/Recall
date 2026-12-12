// Prepara la base de producción antes de migrar (npm run db:bootstrap; lo corre `db:release` en la tarea de tools).
// Con el usuario maestro de RDS crea el usuario del API y su base, o los deja al día si ya existen:
//   * recall_app: puede iniciar sesión y es dueño SOLO de la base "recall". No es superusuario, no crea bases ni roles.
//   * recall: la base del API; PUBLIC no puede conectarse.
// Se puede correr las veces que sea: si el rol ya existe solo actualiza su contraseña (así la de SSM siempre manda).
// Ninguna contraseña se escribe en el log ni en un mensaje de error.
import { pathToFileURL } from "node:url";
import pg from "pg";

export interface BootstrapOptions {
    host: string;
    port: number;
    adminUser: string;
    adminPassword: string;
    /** Base a la que se conecta el maestro (en RDS, "postgres") */
    adminDatabase?: string;
    appUser: string;
    appPassword: string;
    database: string;
    /** TLS verificado (RDS). El CA de RDS llega por NODE_EXTRA_CA_CERTS en la imagen */
    ssl: boolean;
}

export interface BootstrapResult {
    role: "created" | "updated";
    database: "created" | "existing";
}

export async function bootstrapDatabase(options: BootstrapOptions): Promise<BootstrapResult> {
    const client = new pg.Client({
        host: options.host,
        port: options.port,
        user: options.adminUser,
        password: options.adminPassword,
        database: options.adminDatabase ?? "postgres",
        ssl: options.ssl ? { rejectUnauthorized: true } : false,
    });
    await client.connect();

    try {
        const role = client.escapeIdentifier(options.appUser);
        const database = client.escapeIdentifier(options.database);
        // CREATE ROLE y ALTER ROLE no aceptan parámetros ($1): el literal se escapa con la función de pg
        const password = client.escapeLiteral(options.appPassword);

        const { rowCount: roleExists } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [options.appUser]);
        if (roleExists) {
            await client.query(`ALTER ROLE ${role} WITH LOGIN PASSWORD ${password}`);
        } else {
            await client.query(`CREATE ROLE ${role} LOGIN PASSWORD ${password} NOSUPERUSER NOCREATEDB NOCREATEROLE`);
        }

        // Desde PostgreSQL 16, para crear una base cuyo dueño es otro rol hay que ser miembro de ese rol
        const { rowCount: isMember } = await client.query("SELECT 1 WHERE pg_has_role(current_user, $1, 'MEMBER')", [options.appUser]);
        if (!isMember) await client.query(`GRANT ${role} TO CURRENT_USER`);

        // CREATE DATABASE no puede ir dentro de un bloque DO ni de una transacción: primero se pregunta si existe
        const { rowCount: databaseExists } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [options.database]);
        if (!databaseExists) await client.query(`CREATE DATABASE ${database} OWNER ${role}`);

        // Solo el dueño (recall_app) y el maestro pueden conectarse a la base
        await client.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);

        return { role: roleExists ? "updated" : "created", database: databaseExists ? "existing" : "created" };
    } finally {
        await client.end();
    }
}

function requiredEnv(names: string[]): Record<string, string> {
    const missing = names.filter((name) => !process.env[name]?.trim());
    // El mensaje nombra las variables que faltan, nunca su valor
    if (missing.length) throw new Error(`Faltan variables de entorno: ${missing.join(", ")}`);
    return Object.fromEntries(names.map((name) => [name, process.env[name] as string]));
}

async function main() {
    const env = requiredEnv(["DB_HOST", "DB_ADMIN_USER", "DB_ADMIN_PASSWORD", "APP_DB_PASSWORD"]);
    const appUser = process.env.DB_APP_USER || "recall_app";
    const database = process.env.DB_NAME || "recall";

    const result = await bootstrapDatabase({
        host: env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        adminUser: env.DB_ADMIN_USER,
        adminPassword: env.DB_ADMIN_PASSWORD,
        appUser,
        appPassword: env.APP_DB_PASSWORD,
        database,
        ssl: process.env.DB_SSL !== "false",
    });

    const roleMessage = result.role === "created" ? "creado" : "ya existía (contraseña actualizada)";
    const databaseMessage = result.database === "created" ? "creada" : "ya existía";
    console.log(`Base lista: rol ${appUser} ${roleMessage}; base ${database} ${databaseMessage}`);
}

// Solo corre al ejecutarse como script (tsx prisma/bootstrap-db.ts), no al importarlo en las pruebas
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((err) => {
        console.error("El bootstrap de la base falló:", err instanceof Error ? err.message : err);
        process.exitCode = 1;
    });
}
