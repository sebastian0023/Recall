import { logger } from "../lib/logger.js";
import type { RecordingStatus } from "../models/recording.model.js";
import type { SummaryTemplate } from "../models/summary.model.js";
import { type RecordingFileEvent, recordingRoom, type ServerToClientEvents } from "./events.js";
import { ADMIN_ROOM, getIo, userRoom } from "./io.js";

interface RecordingRef {
    id: string;
    userId: string;
}

function roomsFor(recording: RecordingRef): string[] {
    return [userRoom(recording.userId), recordingRoom(recording.id), ADMIN_ROOM];
}

function emit<E extends keyof ServerToClientEvents>(recording: RecordingRef, event: E, payload: Parameters<ServerToClientEvents[E]>[0]) {
    const io = getIo();
    if (!io) return;
    try {
        io.to(roomsFor(recording)).emit(event, ...([payload] as Parameters<ServerToClientEvents[E]>));
        logger.debug({ event, recordingId: recording.id }, "Realtime event sent");
    } catch (err) {
        logger.warn({ err, event, recordingId: recording.id }, "Could not send realtime event");
    }
}

export function notifyRecordingStatus(recording: RecordingRef & { status: RecordingStatus; errorMessage?: string | null }) {
    emit(recording, "recording:status", {
        recordingId: recording.id,
        status: recording.status,
        ...(recording.errorMessage && { errorMessage: recording.errorMessage }),
    });
}

export function notifySummaryCreated(summary: { id: string; template: SummaryTemplate }, recording: RecordingRef) {
    emit(recording, "summary:created", { recordingId: recording.id, summaryId: summary.id, template: summary.template });
}

export function notifyRecordingFile(recording: RecordingRef, action: RecordingFileEvent["action"]) {
    emit(recording, "recording:file", { recordingId: recording.id, action });
}
