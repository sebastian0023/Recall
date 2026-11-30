import { parseArgs } from "node:util";
import { io } from "socket.io-client";

const { values } = parseArgs({
    options: {
        url: { type: "string", default: process.env.APP_URL || "http://localhost:3000" },
        email: { type: "string", default: "mariana.torres@recall.app" },
        password: { type: "string", default: "Recall2026!" },
        recording: { type: "string", default: "22222222-2222-4222-8222-000000000007" },
        "no-token": { type: "boolean", default: false },
        "bad-token": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
    },
});

if (values.help) {
    console.log(`Uso: npm run socket:demo -- [opciones]

  --url <url>          Dirección del API (por defecto APP_URL o http://localhost:3000)
  --email <correo>     Usuario del seed (por defecto mariana.torres@recall.app)
  --password <clave>   Contraseña (por defecto la del seed)
  --recording <id>     Grabación a la que se une con recording:join
  --no-token           Se conecta sin token: debe responder connect_error UNAUTHORIZED
  --bad-token          Se conecta con un token inválido: debe responder connect_error UNAUTHORIZED`);
    process.exit(0);
}

const time = () => new Date().toLocaleTimeString("es-MX", { hour12: false });
const print = (label: string, data?: unknown) => console.log(`[${time()}] ${label}${data === undefined ? "" : ` ${JSON.stringify(data)}`}`);

async function login(): Promise<string> {
    const response = await fetch(new URL("/api/v1/auth/login", values.url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: values.email, password: values.password }),
    });
    const body = (await response.json()) as { data?: { accessToken: string; user: { name: string; role: string } }; error?: { message: string } };
    if (!response.ok || !body.data) throw new Error(`Login falló (${response.status}): ${body.error?.message ?? "sin detalle"}`);
    print(`Sesión iniciada como ${body.data.user.name} (${body.data.user.role})`);
    return body.data.accessToken;
}

async function main() {
    let token: string | undefined;
    if (values["bad-token"]) token = "esto.no.es-un-token";
    else if (!values["no-token"]) token = await login();

    const socket = io(values.url, { auth: token ? { token } : {}, reconnection: !values["no-token"] && !values["bad-token"] });

    socket.on("connect", () => {
        print(`Conectado (socket ${socket.id})`);
        socket.emit("recording:join", { recordingId: values.recording }, (ack: unknown) => {
            print(`recording:join ${values.recording} →`, ack);
            print("Escuchando eventos… (Ctrl+C para salir)");
        });
    });
    socket.on("connect_error", (err: Error & { data?: unknown }) => {
        print(`connect_error: ${err.message}`, err.data);
        if (values["no-token"] || values["bad-token"]) process.exit(0);
    });
    socket.on("disconnect", (reason) => print(`Desconectado: ${reason}`));

    for (const event of ["recording:status", "summary:created", "recording:file"]) {
        socket.on(event, (payload: unknown) => print(event, payload));
    }

    process.on("SIGINT", () => {
        socket.close();
        process.exit(0);
    });
}

main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
});
