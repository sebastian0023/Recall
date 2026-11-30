import { Router } from "express";
import { ApiError } from "../lib/apiError.js";
import { contentDisposition, getStream, storageDriver, verifyLocalSignature } from "../services/storage.service.js";

const router = Router();

router.get("/local/*key", async (req, res) => {
    if (storageDriver !== "local") throw new ApiError(404, "Route not found");

    const key = (req.params.key as unknown as string[]).join("/");
    const { expires, signature, download, inline } = req.query as Record<string, string | undefined>;
    const isInline = inline === "1";
    if (!signature || !verifyLocalSignature(key, Number(expires), download ?? "", isInline, signature)) {
        throw new ApiError(403, "The file link is invalid or expired");
    }

    const file = await getStream(key, req.log);
    if (!file) throw new ApiError(404, "File not found");

    res.setHeader("Content-Type", file.contentType);
    if (file.sizeBytes !== undefined) res.setHeader("Content-Length", String(file.sizeBytes));
    res.setHeader("Cache-Control", "private, max-age=0, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (download) res.setHeader("Content-Disposition", contentDisposition(download, isInline));
    file.stream.pipe(res);
});

export default router;
