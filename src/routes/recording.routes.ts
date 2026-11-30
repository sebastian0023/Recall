import { Router } from "express";
import {
    createRecording,
    createUploadUrl,
    deleteRecording,
    deleteRecordingAudioHandler,
    getRecordingAudio,
    getRecordingById,
    getRecordings,
    getRecordingSummaries,
    getRecordingTranscription,
    processRecording,
    requireRecordingAccess,
    summarizeRecording,
    updateRecording,
    uploadRecordingAudio,
} from "../controllers/recording.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireVerifiedEmail } from "../middlewares/authorize.js";
import { uploadSingle } from "../middlewares/upload.js";
import { validate } from "../middlewares/validate.js";
import { idParams } from "../schemas/common.schema.js";
import {
    audioQuery,
    createRecordingBody,
    listRecordingsQuery,
    summarizeBody,
    updateRecordingBody,
    uploadUrlBody,
} from "../schemas/recording.schema.js";

const router = Router();

router.use(requireAuth);

/**
 * @openapi
 * /recordings:
 *   get:
 *     tags: [Recordings]
 *     operationId: listRecordings
 *     summary: "Lista las grabaciones"
 *     description: |
 *       Un `USER` solo accede a lo que es suyo; un `ADMIN`, a todo. Cada grabación incluye su dueño y el número de resúmenes. Filtros opcionales: `status` y `userId` (un `USER` que pide el `userId` de otro recibe 403).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/RecordingStatusQuery"
 *       - $ref: "#/components/parameters/RecordingOwnerQuery"
 *     responses:
 *       200:
 *         description: "Lista de grabaciones, de la más reciente a la más antigua (`message: Recordings list`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/RecordingListEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 */
router.get("/", validate({ query: listRecordingsQuery }), getRecordings);
/**
 * @openapi
 * /recordings/upload-url:
 *   post:
 *     tags: [Recordings]
 *     operationId: createRecordingUploadUrl
 *     summary: "Pide una URL firmada para subir el audio a S3"
 *     description: |
 *       Exige tener el **correo verificado**. Es el primer paso para crear una grabación con audio real:
 *
 *       1. `POST /recordings/upload-url` con el nombre del archivo y su tipo → devuelve `uploadUrl` y `s3Key`.
 *       2. `PUT <uploadUrl>` con el archivo como body y el **mismo** `Content-Type` (va directo a S3, no pasa por el API). La URL vence en `expiresIn` segundos.
 *       3. `POST /recordings` con `title` y esa `s3Key`.
 *       4. `POST /recordings/{id}/process` para transcribir.
 *
 *       La llave queda bajo `recordings/<tu userId>/`. Formatos: mp3, mp4, m4a, wav, flac, ogg, webm y amr. Responde 503 si AWS no está configurado.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/UploadUrlInput" }
 *     responses:
 *       201:
 *         description: "URL creada (`message: Upload URL created`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UploadUrlEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/RecordingForbidden" }
 *       503: { $ref: "#/components/responses/AwsDisabled" }
 */
router.post("/upload-url", requireVerifiedEmail, validate({ body: uploadUrlBody }), createUploadUrl);
/**
 * @openapi
 * /recordings/{id}:
 *   get:
 *     tags: [Recordings]
 *     operationId: getRecording
 *     summary: "Obtiene una grabación"
 *     description: |
 *       Dueño o `ADMIN`. Incluye el dueño, la transcripción (`null` si todavía no tiene) y los resúmenes. Un id que no existe responde 404 antes de revisar al dueño.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       200:
 *         description: "Grabación con su dueño, transcripción y resúmenes (`message: Recording found`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/RecordingDetailEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
router.get("/:id", validate({ params: idParams }), getRecordingById);
/**
 * @openapi
 * /recordings/{id}/summaries:
 *   get:
 *     tags: [Recordings]
 *     operationId: listRecordingSummaries
 *     summary: "Lista los resúmenes de una grabación"
 *     description: |
 *       Dueño o `ADMIN`. Del más antiguo al más reciente.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       200:
 *         description: "Resúmenes de la grabación (`message: Recording summaries`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/RecordingSummariesEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
router.get("/:id/summaries", validate({ params: idParams }), getRecordingSummaries);
/**
 * @openapi
 * /recordings/{id}/transcription:
 *   get:
 *     tags: [Recordings]
 *     operationId: getRecordingTranscription
 *     summary: "Obtiene la transcripción de una grabación"
 *     description: |
 *       Dueño o `ADMIN`. Responde 404 si la grabación no existe o todavía no tiene transcripción.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       200:
 *         description: "Transcripción de la grabación (`message: Recording transcription`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/RecordingTranscriptionEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
router.get("/:id/transcription", validate({ params: idParams }), getRecordingTranscription);
/**
 * @openapi
 * /recordings:
 *   post:
 *     tags: [Recordings]
 *     operationId: createRecording
 *     summary: "Crea una grabación"
 *     description: |
 *       Exige tener el **correo verificado**: si no, responde 403 con `code: EMAIL_NOT_VERIFIED`.
 *
 *       `userId` es opcional: sin él, la grabación queda a nombre de quien la crea. Un `USER` que envía el `userId` de otro recibe 403; un `ADMIN` puede crearla para cualquier usuario (404 si ese usuario no existe). Queda en estado `UPLOADED`.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/CreateRecordingInput" }
 *     responses:
 *       201:
 *         description: "Grabación creada (`message: Recording created`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/RecordingEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/RecordingForbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
router.post("/", requireVerifiedEmail, validate({ body: createRecordingBody }), createRecording);
/**
 * @openapi
 * /recordings/{id}:
 *   patch:
 *     tags: [Recordings]
 *     operationId: updateRecording
 *     summary: "Actualiza una grabación"
 *     description: |
 *       Dueño o `ADMIN`. Se necesita al menos un campo.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/UpdateRecordingInput" }
 *     responses:
 *       200:
 *         description: "Grabación actualizada (`message: Recording updated`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/RecordingEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
router.patch("/:id", validate({ params: idParams, body: updateRecordingBody }), updateRecording);
/**
 * @openapi
 * /recordings/{id}:
 *   delete:
 *     tags: [Recordings]
 *     operationId: deleteRecording
 *     summary: "Elimina una grabación"
 *     description: |
 *       Dueño o `ADMIN`. Borra también su transcripción y sus resúmenes, todo en una transacción.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       204: { $ref: "#/components/responses/NoContent" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
router.delete("/:id", validate({ params: idParams }), deleteRecording);
/**
 * @openapi
 * /recordings/{id}/audio:
 *   put:
 *     tags: [Recordings]
 *     operationId: uploadRecordingAudio
 *     summary: "Sube o reemplaza el audio de una grabación (multipart)"
 *     description: |
 *       Dueño o `ADMIN`, con **correo verificado**. El archivo pasa por el API y se guarda con un nombre que genera el servidor
 *       (`recordings/<userId del dueño>/<uuid>.<extensión detectada>`); el nombre original solo se guarda como dato.
 *
 *       Si ya tenía audio, se reemplaza: el anterior se borra del almacenamiento y de la BD, se borra la transcripción
 *       y la grabación vuelve a `UPLOADED`. Con la grabación en `PROCESSING` responde 409.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     requestBody: { $ref: "#/components/requestBodies/AudioUpload" }
 *     responses:
 *       201:
 *         description: "Archivo guardado; si ya había uno, se reemplazó"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/FileAssetEnvelope" }
 *       400: { $ref: "#/components/responses/FileRequired" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/RecordingForbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409:
 *         description: "La grabación se está procesando"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *             example: { error: { message: "Recording is being processed; wait until it finishes to replace the audio", requestId: 3b9ca8e6-9c30-46e5-a12c-a4ebddb0e9d3 } }
 *       413: { $ref: "#/components/responses/FileTooLarge" }
 *       422: { $ref: "#/components/responses/InvalidFileType" }
 *       503: { $ref: "#/components/responses/ExternalServiceUnavailable" }
 */
/**
 * @openapi
 * /recordings/{id}/audio:
 *   get:
 *     tags: [Recordings]
 *     operationId: getRecordingAudio
 *     summary: "Reproduce o descarga el audio de una grabación (privado)"
 *     description: |
 *       Dueño o `ADMIN`. El audio es **privado**: responde 302 a una URL firmada que vence en `FILE_URL_TTL` (5 min por defecto),
 *       con el `Content-Type` del archivo y `Content-Disposition` `inline` (para el reproductor) o `attachment` con `?download=true`.
 *       Nunca hay una URL pública permanente: sin la firma, S3 responde `AccessDenied`.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *       - name: download
 *         in: query
 *         required: false
 *         description: "true para descargarlo como archivo (attachment)"
 *         schema: { type: string, enum: ["true", "false"] }
 *     responses:
 *       302: { $ref: "#/components/responses/FileRedirect" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       503: { $ref: "#/components/responses/ExternalServiceUnavailable" }
 *   delete:
 *     tags: [Recordings]
 *     operationId: deleteRecordingAudio
 *     summary: "Elimina el audio de una grabación"
 *     description: |
 *       Dueño o `ADMIN`. Borra el archivo del almacenamiento y su `FileAsset`; la grabación se queda sin audio (`s3Key` y `audioFile` en null).
 *       Después, `GET /recordings/{id}/audio` responde 404. Con la grabación en `PROCESSING` responde 409.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       204: { $ref: "#/components/responses/NoContent" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409: { $ref: "#/components/responses/Conflict" }
 */
router.get("/:id/audio", validate({ params: idParams, query: audioQuery }), getRecordingAudio);
router.delete("/:id/audio", validate({ params: idParams }), deleteRecordingAudioHandler);
router.put(
    "/:id/audio",
    requireVerifiedEmail,
    validate({ params: idParams }),
    requireRecordingAccess,
    uploadSingle("RECORDING_AUDIO"),
    uploadRecordingAudio,
);
/**
 * @openapi
 * /recordings/{id}/process:
 *   post:
 *     tags: [Recordings]
 *     operationId: processRecording
 *     summary: "Transcribe una grabación con Amazon Transcribe"
 *     description: |
 *       Dueño o `ADMIN`. Exige tener el **correo verificado**: si no, responde 403 con `code: EMAIL_NOT_VERIFIED`.
 *
 *       Lanza un trabajo de Amazon Transcribe (idioma `TRANSCRIBE_LANGUAGE`, con identificación de hasta 10 hablantes) sobre el audio en `s3Key` y deja la grabación en `PROCESSING`. Responde **202 sin esperar**: el API sondea el trabajo en segundo plano y, al terminar, guarda la transcripción (texto y segmentos por hablante) y pasa la grabación a `DONE`, o a `FAILED` con `errorMessage`. `GET /recordings/{id}` también consulta el trabajo, así que devuelve el estado al día.
 *
 *       Requisitos: el audio se subió con `POST /recordings/upload-url` (la `s3Key` está bajo `recordings/<userId del dueño>/`), ya está en S3 y la grabación no tiene transcripción ni está en proceso.
 *
 *       Si Amazon Transcribe o S3 fallan responde 502 `EXTERNAL_SERVICE_ERROR` (error o respuesta inválida), 503 `EXTERNAL_SERVICE_UNAVAILABLE` (no responde, saturado, sin credenciales o AWS sin configurar) o 504 `EXTERNAL_SERVICE_TIMEOUT` (pasó `TRANSCRIBE_TIMEOUT_MS`). La respuesta nunca incluye el mensaje del servicio.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       202:
 *         description: "Transcripción iniciada: la grabación queda en `PROCESSING` (`message: Recording processing started`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/RecordingEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/RecordingForbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409:
 *         description: "Ya está en proceso, ya tiene transcripción o el audio todavía no está en S3"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *             example: { error: { message: "Recording is already being processed", requestId: 3b9ca8e6-9c30-46e5-a12c-a4ebddb0e9d3 } }
 *       502: { $ref: "#/components/responses/ExternalServiceError" }
 *       503: { $ref: "#/components/responses/ExternalServiceUnavailable" }
 *       504: { $ref: "#/components/responses/ExternalServiceTimeout" }
 */
router.post("/:id/process", requireVerifiedEmail, validate({ params: idParams }), processRecording);
/**
 * @openapi
 * /recordings/{id}/summarize:
 *   post:
 *     tags: [Recordings]
 *     operationId: summarizeRecording
 *     summary: "Genera un resumen con IA (Claude en Amazon Bedrock)"
 *     description: |
 *       Dueño o `ADMIN`. Exige tener el **correo verificado**.
 *
 *       Manda la transcripción (con hablantes y tiempos) a Claude Haiku en Amazon Bedrock (`BEDROCK_MODEL_ID`) con el prompt de la plantilla elegida, guarda el resumen y **envía el correo "Tu resumen está listo"** al dueño (si su correo está verificado). Se pueden generar varios resúmenes por grabación, uno por llamada.
 *
 *       Responde 409 si la grabación todavía no tiene transcripción y 422 si es demasiado larga o el modelo se niega.
 *
 *       Si Bedrock falla responde 502 `EXTERNAL_SERVICE_ERROR` (error, llave inválida o resumen vacío), 503 `EXTERNAL_SERVICE_UNAVAILABLE` (no responde, saturado, sin credenciales o AWS sin configurar) o 504 `EXTERNAL_SERVICE_TIMEOUT` (pasó `BEDROCK_TIMEOUT_MS`). La respuesta nunca incluye el mensaje del servicio.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/SummarizeInput" }
 *     responses:
 *       201:
 *         description: "Resumen generado y guardado (`message: Summary generated`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/SummaryEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/RecordingForbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409:
 *         description: "La grabación todavía no tiene transcripción"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *             example: { error: { message: "Recording has no transcription yet", requestId: 3b9ca8e6-9c30-46e5-a12c-a4ebddb0e9d3 } }
 *       422:
 *         description: "La transcripción es demasiado larga o el modelo se negó a resumirla"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *       502: { $ref: "#/components/responses/ExternalServiceError" }
 *       503: { $ref: "#/components/responses/ExternalServiceUnavailable" }
 *       504: { $ref: "#/components/responses/ExternalServiceTimeout" }
 */
router.post(
    "/:id/summarize",
    requireVerifiedEmail,
    validate({ params: idParams, body: summarizeBody }),
    summarizeRecording,
);

export default router;
