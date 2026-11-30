import type { Request, Response } from "express";
import { ApiError } from "../lib/apiError.js";
import { currentUser, isAdmin } from "../lib/permissions.js";
import { prisma } from "../lib/prisma.js";
import { toPublicUser, type UpdateUserInput } from "../models/user.model.js";
import { toPublicFile } from "../models/file.model.js";
import { avatarUrl, deleteUserAvatar, removeStoredFiles, setUserAvatar, signedFileUrl, withPublicAvatar } from "../services/file.service.js";

export async function getUsers(_req: Request, res: Response) {
    const users = await prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { recordings: true } } },
    });

    res.status(200).json({
        data: users.map(toPublicUser),
        message: "Users list",
    });
}

export async function getUserById(req: Request, res: Response) {
    const user = await prisma.user.findUnique({
        where: { id: req.params.id as string },
        include: { recordings: { orderBy: { createdAt: "desc" } }, avatarFile: true },
    });
    if (!user) throw new ApiError(404, "User not found");

    res.status(200).json({
        data: withPublicAvatar(toPublicUser(user)),
        message: "User found",
    });
}

export async function uploadAvatar(req: Request, res: Response) {
    const { file, replaced } = await setUserAvatar(req.params.id as string, req.upload!, req.log);

    res.status(201).json({
        data: toPublicFile(file, avatarUrl(req.params.id as string)),
        message: replaced ? "Avatar replaced" : "Avatar uploaded",
    });
}

export async function getAvatar(req: Request, res: Response) {
    const user = await prisma.user.findUnique({ where: { id: req.params.id as string }, select: { avatarFile: true } });
    if (!user) throw new ApiError(404, "User not found");
    if (!user.avatarFile) throw new ApiError(404, "User has no avatar");

    const url = await signedFileUrl(user.avatarFile, {}, req.log);
    res.setHeader("Cache-Control", "public, max-age=60");
    res.redirect(302, url);
}

export async function deleteAvatar(req: Request, res: Response) {
    await deleteUserAvatar(req.params.id as string, req.log);
    res.status(204).send();
}

export async function updateUser(req: Request, res: Response) {
    const { name, email, role } = req.body as UpdateUserInput;
    if (role && !isAdmin(currentUser(req))) throw new ApiError(403, "Forbidden");

    // Email repetido -> P2002 -> 409; usuario inexistente -> P2025 -> 404 (errorHandler)
    const user = await prisma.user.update({
        where: { id: req.params.id as string },
        data: { name, email, role },
    });

    res.status(200).json({
        data: toPublicUser(user),
        message: "User updated",
    });
}

// Política de borrado: un usuario con grabaciones no se puede eliminar (409)
export async function deleteUser(req: Request, res: Response) {
    const id = req.params.id as string;

    const user = await prisma.user.findUnique({
        where: { id },
        include: { _count: { select: { recordings: true } } },
    });
    if (!user) throw new ApiError(404, "User not found");
    if (user._count.recordings > 0) {
        throw new ApiError(409, "User has recordings; delete them first");
    }

    const files = await prisma.fileAsset.findMany({ where: { ownerId: id }, select: { id: true, key: true } });
    await prisma.$transaction([
        prisma.user.update({ where: { id }, data: { avatarFileId: null } }),
        prisma.fileAsset.deleteMany({ where: { ownerId: id } }),
        prisma.user.delete({ where: { id } }),
    ]);
    await removeStoredFiles(files.map((file) => file.key), req.log, { userId: id, fileIds: files.map((file) => file.id) });

    res.status(204).send();
}
