import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import cors from "cors";
import express from "express";
import path from "node:path";
import { docsRouter } from "./docs/swagger.js";
import { hbsEngine } from "./lib/handlebars.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFound } from "./middlewares/notFound.js";
import { requestLogger } from "./middlewares/requestLogger.js";
import healthRoutes from "./routes/health.routes.js";
import routes from "./routes/index.js";
import storageRoutes from "./routes/storage.routes.js";
import viewRoutes from "./routes/view.routes.js";

const app = express();

// Proxies de confianza delante del API (TRUST_PROXY): con CloudFront → ALB, req.ip es la IP real del cliente
app.set("trust proxy", env.TRUST_PROXY);

const root = path.join(import.meta.dirname, "..");

app.engine(".hbs", hbsEngine);
app.set("view engine", ".hbs");
app.set("views", path.join(root, "views"));

// Primero, para que cada petición (incluidos los errores y los 404) tenga su línea de log y su X-Request-Id
app.use(requestLogger);
app.use(cors({ origin: env.CORS_ORIGINS, credentials: true, exposedHeaders: ["X-Request-Id", "Content-Disposition"] }));
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(root, "public")));

// /health (CI), /health/live (proceso vivo) y /health/ready (base de datos; health check del balanceador)
app.use("/health", healthRoutes);

// Documentación interactiva (Swagger UI) y especificación OpenAPI, públicas
app.use("/docs", docsRouter);

app.use("/api/v1", routes);
app.use("/storage", storageRoutes);
app.use(viewRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
