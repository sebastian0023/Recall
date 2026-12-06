import { Router } from "express";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";

// Tiempo máximo que /health/ready espera a la base de datos antes de responder 503
const READY_TIMEOUT_MS = 2000;

const router = Router();

/**
 * @openapi
 * /health:
 *   servers:
 *     - url: /
 *       description: Raíz del servidor (esta ruta está fuera de /api/v1)
 *   get:
 *     tags: [Health]
 *     operationId: getHealth
 *     summary: Revisa que el servidor esté arriba
 *     description: Ruta pública. No consulta la base de datos; la usa el CI para saber cuándo arrancó el API.
 *     security: []
 *     responses:
 *       200:
 *         description: El servidor responde
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status]
 *               properties:
 *                 status:
 *                   type: string
 *                   enum: [ok]
 *             example:
 *               status: ok
 */
router.get("/", (_req, res) => {
  res.json({ status: "ok" });
});

/**
 * @openapi
 * /health/live:
 *   servers:
 *     - url: /
 *       description: Raíz del servidor (esta ruta está fuera de /api/v1)
 *   get:
 *     tags: [Health]
 *     operationId: getHealthLive
 *     summary: El proceso está vivo (liveness)
 *     description: Ruta pública. No consulta la base de datos. Devuelve la versión desplegada (`APP_VERSION`, el SHA del commit en producción).
 *     security: []
 *     responses:
 *       200:
 *         description: El proceso responde
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status, version]
 *               properties:
 *                 status:
 *                   type: string
 *                   enum: [ok]
 *                 version:
 *                   type: string
 *                   description: Valor de APP_VERSION; "dev" si no está definida
 *             example:
 *               status: ok
 *               version: 3f2c1a9
 */
router.get("/live", (_req, res) => {
  res.json({ status: "ok", version: env.APP_VERSION });
});

async function databaseResponds(): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`The database did not respond in ${READY_TIMEOUT_MS} ms`)), READY_TIMEOUT_MS);
  });
  try {
    await Promise.race([prisma.$queryRaw`SELECT 1`, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @openapi
 * /health/ready:
 *   servers:
 *     - url: /
 *       description: Raíz del servidor (esta ruta está fuera de /api/v1)
 *   get:
 *     tags: [Health]
 *     operationId: getHealthReady
 *     summary: El API puede atender peticiones (readiness)
 *     description: Ruta pública. Hace `SELECT 1` en la base de datos con un límite de 2 segundos. Es el health check del balanceador en producción.
 *     security: []
 *     responses:
 *       200:
 *         description: La base de datos responde
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status]
 *               properties:
 *                 status:
 *                   type: string
 *                   enum: [ok]
 *             example:
 *               status: ok
 *       503:
 *         description: La base de datos no respondió a tiempo o falló. El detalle queda en el log, no en la respuesta
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status]
 *               properties:
 *                 status:
 *                   type: string
 *                   enum: [unavailable]
 *             example:
 *               status: unavailable
 */
router.get("/ready", async (req, res) => {
  try {
    await databaseResponds();
    res.json({ status: "ok" });
  } catch (err) {
    req.log.warn({ err }, "Readiness check failed: the database did not respond");
    res.status(503).json({ status: "unavailable" });
  }
});

export default router;
