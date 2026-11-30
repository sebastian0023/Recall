import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiError.js";
import { TEMPLATE_LABELS } from "../lib/labels.js";
import { assertAwsEnabled } from "../lib/aws.js";
import { assertCanAccess, currentUser, isAdmin } from "../lib/permissions.js";
import { newAudioKey } from "../lib/audio.js";
import { recordingAudioOf, storageConfigured } from "../services/file.service.js";
import { createUploadUrl } from "../services/storage.service.js";
import { prisma } from "../lib/prisma.js";
import { SESSION_COOKIE, setSessionCookie } from "../middlewares/auth.js";
import type { RecordingStatus } from "../models/recording.model.js";
import type { SummaryTemplate } from "../models/summary.model.js";
import { signToken } from "../lib/token.js";
import { forgotPasswordBody, loginBody, registerBody, resetPasswordBody, verifyEmailBody } from "../schemas/auth.schema.js";
import { createRecordingBody, summarizeBody, uploadUrlBody } from "../schemas/recording.schema.js";
import { generateSummary } from "../services/summary.service.js";
import { startTranscription, syncTranscription } from "../services/transcription.service.js";
import { notifySummaryReady } from "./summary.controller.js";
import {
    authenticate,
    createUser,
    FORGOT_PASSWORD_MESSAGE,
    requestPasswordResetInBackground,
    resendVerification,
    resetPassword,
    verifyEmail,
} from "./auth.controller.js";

const STATUSES: RecordingStatus[] = ["UPLOADED", "PROCESSING", "DONE", "FAILED"];

// Mensajes que /login muestra cuando el login con Google falla y redirige con ?error=<código>
const LOGIN_ERRORS: Record<string, string> = {
    google_denied: "Cancelaste el inicio de sesión con Google",
    google_state: "La sesión de Google expiró o no es válida. Inténtalo de nuevo",
    google_failed: "No se pudo iniciar sesión con Google",
    google_unverified: "Tu correo de Google no está verificado",
    google_disabled: "El inicio de sesión con Google no está configurado",
};

// Avisos que las vistas muestran arriba cuando la URL trae ?notice=<código> (lo ponen los redirects)
const NOTICES: Record<string, string> = {
    verification_sent: "Te mandamos un enlace de verificación. Revisa tu correo.",
    already_verified: "Tu correo ya estaba verificado.",
    password_reset: "Contraseña actualizada. Ya puedes iniciar sesión con la nueva.",
    processing_started: "Transcripción iniciada. Esta página se actualiza sola hasta que termine.",
    upload_not_processed: "La grabación se creó, pero no se pudo iniciar la transcripción. Inténtalo con el botón «Transcribir».",
    summary_ready: "Resumen generado.",
};

// Deja el texto del aviso en res.locals.notice para que lo pinte el layout
export function noticeFromQuery(req: Request, res: Response, next: NextFunction) {
    const code = req.query.notice;
    if (typeof code === "string" && NOTICES[code]) res.locals.notice = NOTICES[code];
    next();
}

// Mensajes en español para los errores de los tokens de un solo uso (los mensajes del API van en inglés)
export const TOKEN_ERRORS: Record<string, string> = {
    "Invalid token": "El enlace no es válido. Revisa que esté completo o pide uno nuevo.",
    "Token already used": "Este enlace ya se usó. Si lo necesitas, pide uno nuevo.",
    "Token expired": "El enlace expiró. Pide uno nuevo.",
};

export function tokenErrorMessage(err: ApiError): string {
    return TOKEN_ERRORS[err.message] ?? TOKEN_ERRORS["Invalid token"]!;
}

function loginError(code: unknown): string | undefined {
    return typeof code === "string" ? LOGIN_ERRORS[code] : undefined;
}

export function loginForm(req: Request, res: Response) {
    if ((req.cookies as Record<string, string | undefined>)[SESSION_COOKIE]) {
        res.redirect("/");
        return;
    }
    res.render("login", { title: "Iniciar sesión", googleEnabled: env.GOOGLE_ENABLED, error: loginError(req.query.error) });
}

export async function login(req: Request, res: Response) {
    const input = loginBody.safeParse(req.body);
    if (!input.success) {
        res.status(400).render("login", { title: "Iniciar sesión", googleEnabled: env.GOOGLE_ENABLED, error: "Escribe un correo válido y tu contraseña" });
        return;
    }

    try {
        const session = await authenticate(input.data.email, input.data.password, req.log);
        setSessionCookie(res, session.accessToken, session.expiresIn);
        res.redirect("/");
    } catch (err) {
        if (!(err instanceof ApiError) || err.status >= 500) throw err;
        res.status(err.status).render("login", { title: "Iniciar sesión", googleEnabled: env.GOOGLE_ENABLED, error: "Correo o contraseña incorrectos" });
    }
}

const REGISTER_ERRORS: Record<string, string> = {
    email: "Escribe un correo válido",
    password: "La contraseña debe tener entre 8 y 72 caracteres",
    name: "Escribe tu nombre (máximo 100 caracteres)",
};

function hasSession(req: Request): boolean {
    return Boolean((req.cookies as Record<string, string | undefined>)[SESSION_COOKIE]);
}

function renderRegister(res: Response, status: number, values: { email?: unknown; name?: unknown }, errors?: string[]) {
    res.status(status).render("register", {
        title: "Crear cuenta",
        googleEnabled: env.GOOGLE_ENABLED,
        email: typeof values.email === "string" ? values.email : "",
        name: typeof values.name === "string" ? values.name : "",
        errors,
    });
}

export function registerForm(req: Request, res: Response) {
    if (hasSession(req)) {
        res.redirect("/");
        return;
    }
    renderRegister(res, 200, {});
}

export async function register(req: Request, res: Response) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input = registerBody.safeParse(body);
    if (!input.success) {
        const fields = new Set(input.error.issues.map((issue) => String(issue.path[0] ?? "")));
        const errors = [...fields].map((field) => REGISTER_ERRORS[field] ?? "El formulario tiene campos no permitidos");
        renderRegister(res, 400, body, errors);
        return;
    }

    try {
        const user = await createUser(input.data, req.log);
        const { token, expiresIn } = signToken(user.id);
        setSessionCookie(res, token, expiresIn);
        res.redirect("/");
    } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 409) throw err;
        renderRegister(res, 409, body, ["Ese correo ya está registrado"]);
    }
}

// El enlace del correo apunta aquí. Es pública: el token ya identifica al usuario y el enlace se puede abrir en otro navegador
export async function verifyEmailPage(req: Request, res: Response) {
    const input = verifyEmailBody.safeParse({ token: req.query.token });
    if (!input.success) {
        res.status(400).render("verify-email", { title: "Verificar correo", error: TOKEN_ERRORS["Invalid token"] });
        return;
    }

    try {
        await verifyEmail(input.data.token, req.log);
        res.render("verify-email", { title: "Correo verificado", verified: true, loggedIn: hasSession(req) });
    } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 400) throw err;
        res.status(400).render("verify-email", { title: "Verificar correo", error: tokenErrorMessage(err) });
    }
}

// Botón "Reenviar enlace" del aviso del layout
export async function resendVerificationView(req: Request, res: Response) {
    const result = await resendVerification(currentUser(req).id, req.log);
    res.redirect(`/?notice=${result === "already" ? "already_verified" : "verification_sent"}`);
}

export function forgotPasswordForm(_req: Request, res: Response) {
    res.render("forgot-password", { title: "Recuperar contraseña" });
}

// Responde lo mismo exista o no el correo, y sin esperar el envío
export function forgotPasswordView(req: Request, res: Response) {
    const input = forgotPasswordBody.safeParse(req.body ?? {});
    if (!input.success) {
        res.status(400).render("forgot-password", { title: "Recuperar contraseña", error: "Escribe un correo válido" });
        return;
    }

    requestPasswordResetInBackground(input.data.email, req.log);
    res.render("forgot-password", { title: "Recuperar contraseña", sent: true, message: FORGOT_PASSWORD_MESSAGE });
}

// El enlace del correo apunta aquí. La vista solo muestra el formulario; el token se usa al enviarlo
export function resetPasswordForm(req: Request, res: Response) {
    const input = verifyEmailBody.safeParse({ token: req.query.token });
    if (!input.success) {
        res.status(400).render("reset-password", { title: "Nueva contraseña", tokenError: TOKEN_ERRORS["Invalid token"] });
        return;
    }
    res.render("reset-password", { title: "Nueva contraseña", token: input.data.token });
}

export async function resetPasswordView(req: Request, res: Response) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input = resetPasswordBody.safeParse({ token: body.token, password: body.password });
    const token = typeof body.token === "string" ? body.token : "";

    if (!input.success) {
        const badToken = input.error.issues.some((issue) => issue.path[0] !== "password");
        if (badToken) {
            res.status(400).render("reset-password", { title: "Nueva contraseña", tokenError: TOKEN_ERRORS["Invalid token"] });
        } else {
            res.status(400).render("reset-password", { title: "Nueva contraseña", token, error: REGISTER_ERRORS.password });
        }
        return;
    }
    if (body.password !== body.confirm) {
        res.status(400).render("reset-password", { title: "Nueva contraseña", token, error: "Las contraseñas no coinciden" });
        return;
    }

    try {
        await resetPassword(input.data.token, input.data.password, req.log);
        res.redirect("/login?notice=password_reset");
    } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 400) throw err;
        res.status(400).render("reset-password", { title: "Nueva contraseña", tokenError: tokenErrorMessage(err) });
    }
}

export function logout(_req: Request, res: Response) {
    res.clearCookie(SESSION_COOKIE);
    res.redirect("/login");
}

export async function home(req: Request, res: Response) {
    const user = currentUser(req);
    const own = !isAdmin(user);
    const recordingScope = own ? { userId: user.id } : undefined;
    const childScope = own ? { recording: { userId: user.id } } : undefined;

    const [users, recordings, transcriptions, summaries, latest] = await Promise.all([
        own ? 0 : prisma.user.count(),
        prisma.recording.count({ where: recordingScope }),
        prisma.transcription.count({ where: childScope }),
        prisma.summary.count({ where: childScope }),
        prisma.recording.findMany({
            where: recordingScope,
            orderBy: { createdAt: "desc" },
            take: 5,
            include: { user: true },
        }),
    ]);

    res.render("home", {
        title: "Inicio",
        counts: { users, recordings, transcriptions, summaries },
        latest,
    });
}

export async function recordingList(req: Request, res: Response) {
    const { status, userId } = res.locals.query as { status?: RecordingStatus; userId?: string };
    const user = currentUser(req);
    if (userId) assertCanAccess(user, userId);

    const recordings = await prisma.recording.findMany({
        where: { status, userId: isAdmin(user) ? userId : user.id },
        orderBy: { createdAt: "desc" },
        include: { user: true, _count: { select: { summaries: true } }, transcription: { select: { id: true } } },
    });

    res.render("recordings/list", {
        title: "Grabaciones",
        canUpload: env.AWS_ENABLED && user.emailVerified,
        recordings,
        statuses: STATUSES.map((value) => ({ value, selected: value === status })),
        status,
    });
}

const RECORDING_DETAIL = {
    user: true,
    audioFile: true,
    transcription: true,
    summaries: { orderBy: { createdAt: "asc" } },
} as const;

async function findViewRecording(req: Request) {
    const id = req.params.id as string;
    const recording = await prisma.recording.findUnique({ where: { id }, include: RECORDING_DETAIL });
    if (!recording) throw new ApiError(404, "La grabación no existe");
    assertCanAccess(currentUser(req), recording.userId);
    return recording;
}

export async function recordingDetail(req: Request, res: Response) {
    let recording = await findViewRecording(req);
    // Mientras se transcribe, cada visita consulta a Transcribe; la plantilla recarga la página cada 10 s
    if (recording.status === "PROCESSING" && env.AWS_ENABLED && (await syncTranscription(recording, req.log))) {
        recording = await findViewRecording(req);
    }

    const user = currentUser(req);
    const canAct = env.AWS_ENABLED && user.emailVerified;
    res.render("recordings/detail", {
        title: recording.title,
        recording,
        processing: recording.status === "PROCESSING",
        hasAudio: storageConfigured() && Boolean(recordingAudioOf(recording)),
        canProcess: canAct && !recording.transcription && recording.status !== "PROCESSING",
        canSummarize: canAct && Boolean(recording.transcription),
        templates: Object.entries(TEMPLATE_LABELS).map(([value, label]) => ({ value, label })),
    });
}

// Formulario "Subir grabación": el navegador pide la URL firmada aquí (con la cookie de sesión), sube el audio
// directo a S3 y después llama a recordingCreateView. Responde JSON porque lo usa el script de la vista
export async function recordingUploadUrlView(req: Request, res: Response) {
    assertAwsEnabled();
    const input = uploadUrlBody.safeParse(req.body ?? {});
    if (!input.success) {
        res.status(400).json({ error: { message: "Formato de audio no soportado (usa mp3, m4a, mp4, wav, flac, ogg, webm o amr)" } });
        return;
    }
    const s3Key = newAudioKey(currentUser(req).id, input.data.filename);
    const upload = await createUploadUrl(s3Key, input.data.contentType, req.log);
    res.status(201).json({ data: { uploadUrl: upload.uploadUrl, s3Key, expiresIn: upload.expiresIn } });
}

// Crea la grabación con el audio ya subido y lanza la transcripción de una vez
export async function recordingCreateView(req: Request, res: Response) {
    assertAwsEnabled();
    const input = createRecordingBody.pick({ title: true, s3Key: true }).safeParse(req.body ?? {});
    if (!input.success) {
        res.status(400).json({ error: { message: "Escribe un título (máximo 200 caracteres)" } });
        return;
    }

    const user = currentUser(req);
    const recording = await prisma.recording.create({ data: { userId: user.id, ...input.data } });
    let notice = "processing_started";
    try {
        await startTranscription(recording, false, req.log);
    } catch (err) {
        req.log.warn({ err, recordingId: recording.id }, "Could not start transcription after upload");
        notice = "upload_not_processed";
    }
    res.status(201).json({ data: { id: recording.id, redirect: `/recordings/${recording.id}?notice=${notice}` } });
}

export async function recordingProcessView(req: Request, res: Response) {
    assertAwsEnabled();
    const recording = await findViewRecording(req);
    await startTranscription(recording, Boolean(recording.transcription), req.log);
    res.redirect(`/recordings/${recording.id}?notice=processing_started`);
}

export async function recordingSummarizeView(req: Request, res: Response) {
    assertAwsEnabled();
    const input = summarizeBody.safeParse(req.body ?? {});
    if (!input.success) throw new ApiError(400, "Elige una plantilla válida");

    const recording = await findViewRecording(req);
    if (!recording.transcription) throw new ApiError(409, "La grabación todavía no tiene transcripción");

    const template: SummaryTemplate = input.data.template;
    const content = await generateSummary(recording.transcription, template, req.log);
    const summary = await prisma.summary.create({ data: { recordingId: recording.id, template, content } });
    await notifySummaryReady(recording, summary, req.log);
    res.redirect(`/recordings/${recording.id}?notice=summary_ready#summaries`);
}

export async function userList(_req: Request, res: Response) {
    const users = await prisma.user.findMany({
        orderBy: { name: "asc" },
        include: { _count: { select: { recordings: true } } },
    });

    res.render("users/list", { title: "Usuarios", users });
}

export function viewNotFound(_req: Request, _res: Response, next: NextFunction) {
    next(new ApiError(404, "La página no existe"));
}

export function viewErrorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
    const status = err instanceof ApiError ? err.status : 500;
    if (status >= 500) req.log.error({ err }, "View error");

    res.status(status).render("error", {
        title: `Error ${status}`,
        status,
        message: err instanceof ApiError ? err.message : "Ocurrió un error inesperado",
        details: err instanceof ApiError ? err.details : undefined,
    });
}
