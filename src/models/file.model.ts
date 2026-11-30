export type FileKind = "RECORDING_AUDIO" | "AVATAR";

export interface FileAsset {
    id: string;
    key: string;
    kind: FileKind;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    ownerId: string;
    createdAt: Date;
}

export interface PublicFile {
    id: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    url: string;
    createdAt: Date;
}

export function toPublicFile(file: FileAsset, url: string): PublicFile {
    return {
        id: file.id,
        originalName: file.originalName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        url,
        createdAt: file.createdAt,
    };
}
