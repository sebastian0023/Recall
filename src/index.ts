// Punto de entrada (npm start y npm run dev). Primero valida la configuración (src/config/env.ts) y después arranca
// el servidor (src/server.ts). Con imports estáticos, un error de configuración saldría como un stack de Node sin formato;
// así sale en una sola línea (JSON en producción, como el resto del log), con el nombre de la variable y sin stack.
// El logger no se puede usar aquí: también depende de env.ts
let configError: string | undefined;
try {
  await import("./config/env.js");
} catch (err) {
  configError = err instanceof Error ? err.message : String(err);
}

if (configError === undefined) {
  await import("./server.js");
} else {
  const line =
    process.env.NODE_ENV === "production"
      ? JSON.stringify({ level: "fatal", time: new Date().toISOString(), service: "recall-api", msg: "Invalid configuration", error: configError })
      : `Invalid configuration: ${configError}`;
  process.stderr.write(`${line}\n`);
  // Sin process.exit: el proceso termina solo (no queda nada abierto) y así la línea se escribe completa
  process.exitCode = 1;
}

// Sin imports estáticos TypeScript no lo trata como módulo y no acepta los await de arriba
export {};
