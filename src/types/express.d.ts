import type { AuthUser } from "../lib/permissions.js";
import type { ValidatedUpload } from "../middlewares/upload.js";

declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
            upload?: ValidatedUpload;
        }
    }
}
