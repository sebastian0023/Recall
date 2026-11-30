import { Router } from "express";
import { deleteAvatar, deleteUser, getAvatar, getUserById, getUsers, updateUser, uploadAvatar } from "../controllers/user.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { requireRole, requireSelfOrAdmin } from "../middlewares/authorize.js";
import { uploadSingle } from "../middlewares/upload.js";
import { validate } from "../middlewares/validate.js";
import { idParams } from "../schemas/common.schema.js";
import { updateUserBody } from "../schemas/user.schema.js";

const router = Router();

/**
 * @openapi
 * /users/{id}/avatar:
 *   get:
 *     tags: [Users]
 *     operationId: getAvatar
 *     summary: "Muestra la foto de perfil (pública)"
 *     description: |
 *       Ruta **pública**, sin sesión, para poder usarla en un `<img>`. Responde 302 a una URL firmada corta (`FILE_URL_TTL`)
 *       con el `Content-Type` de la imagen. El bucket sigue privado: lo público es esta ruta, no el objeto.
 *     security: []
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       302: { $ref: "#/components/responses/FileRedirect" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       503: { $ref: "#/components/responses/ExternalServiceUnavailable" }
 */
router.get("/:id/avatar", validate({ params: idParams }), getAvatar);

router.use(requireAuth);

/**
 * @openapi
 * /users:
 *   get:
 *     tags: [Users]
 *     operationId: listUsers
 *     summary: "Lista los usuarios"
 *     description: |
 *       Solo `ADMIN` (un `USER` recibe 403). Cada usuario incluye cuántas grabaciones tiene en `_count.recordings`.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: "Lista de usuarios, del más reciente al más antiguo (`message: Users list`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UserListEnvelope" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 */
router.get("/", requireRole("ADMIN"), getUsers);
/**
 * @openapi
 * /users/{id}:
 *   get:
 *     tags: [Users]
 *     operationId: getUser
 *     summary: "Obtiene un usuario con sus grabaciones"
 *     description: |
 *       Solo el propio usuario o un `ADMIN`. Si el id es de otro usuario, un `USER` recibe 403 (sin revelar si existe); el 404 solo lo ve un `ADMIN`.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       200:
 *         description: "Usuario con sus grabaciones (`message: User found`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UserDetailEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
router.get("/:id", validate({ params: idParams }), requireSelfOrAdmin, getUserById);
/**
 * @openapi
 * /users/{id}:
 *   patch:
 *     tags: [Users]
 *     operationId: updateUser
 *     summary: "Actualiza un usuario"
 *     description: |
 *       El propio usuario o un `ADMIN` pueden cambiar `name` y `email`. **Solo un `ADMIN` puede enviar `role`**; si un `USER` lo envía recibe 403. Se necesita al menos un campo.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/UpdateUserInput" }
 *     responses:
 *       200:
 *         description: "Usuario actualizado (`message: User updated`)"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/UserEnvelope" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409:
 *         description: "El correo ya está registrado por otro usuario"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *             example: { error: { message: "Resource already exists", requestId: 3b9ca8e6-9c30-46e5-a12c-a4ebddb0e9d3 } }
 */
router.patch("/:id", validate({ params: idParams, body: updateUserBody }), requireSelfOrAdmin, updateUser);
/**
 * @openapi
 * /users/{id}:
 *   delete:
 *     tags: [Users]
 *     operationId: deleteUser
 *     summary: "Elimina un usuario"
 *     description: |
 *       Solo `ADMIN`. Un usuario con grabaciones **no se elimina** (409): primero hay que borrar sus grabaciones.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     responses:
 *       204: { $ref: "#/components/responses/NoContent" }
 *       400: { $ref: "#/components/responses/BadRequest" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409:
 *         description: "El usuario todavía tiene grabaciones"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 *             example: { error: { message: "User has recordings; delete them first", requestId: 3b9ca8e6-9c30-46e5-a12c-a4ebddb0e9d3 } }
 */
router.delete("/:id", validate({ params: idParams }), requireRole("ADMIN"), deleteUser);
/**
 * @openapi
 * /users/{id}/avatar:
 *   put:
 *     tags: [Users]
 *     operationId: uploadAvatar
 *     summary: "Sube o reemplaza la foto de perfil (multipart)"
 *     description: |
 *       El mismo usuario o `ADMIN`. Se guarda como `avatars/<userId>/<uuid>.<extensión detectada>`.
 *       Si ya tenía foto, la anterior se borra del almacenamiento y de la BD.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - $ref: "#/components/parameters/IdPath"
 *     requestBody: { $ref: "#/components/requestBodies/AvatarUpload" }
 *     responses:
 *       201:
 *         description: "Archivo guardado; si ya había uno, se reemplazó"
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/FileAssetEnvelope" }
 *       400: { $ref: "#/components/responses/FileRequired" }
 *       401: { $ref: "#/components/responses/Unauthorized" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       413: { $ref: "#/components/responses/FileTooLarge" }
 *       422: { $ref: "#/components/responses/InvalidFileType" }
 *       503: { $ref: "#/components/responses/ExternalServiceUnavailable" }
 */
/**
 * @openapi
 * /users/{id}/avatar:
 *   delete:
 *     tags: [Users]
 *     operationId: deleteAvatar
 *     summary: "Elimina la foto de perfil"
 *     description: |
 *       El mismo usuario o `ADMIN`. Borra la imagen del almacenamiento y su `FileAsset`. Después, `GET /users/{id}/avatar` responde 404.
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
router.delete("/:id/avatar", validate({ params: idParams }), requireSelfOrAdmin, deleteAvatar);
router.put("/:id/avatar", validate({ params: idParams }), requireSelfOrAdmin, uploadSingle("AVATAR"), uploadAvatar);

export default router;
