import type { RecordingStatus } from "../models/recording.model.js";
import type { SummaryTemplate } from "../models/summary.model.js";

export type RoomAckCode = "INVALID_ID" | "NOT_FOUND" | "FORBIDDEN" | "SERVER_ERROR";
export type RoomAck = { ok: true } | { ok: false; code: RoomAckCode };

export interface RecordingStatusEvent {
    recordingId: string;
    status: RecordingStatus;
    errorMessage?: string;
}

export interface SummaryCreatedEvent {
    recordingId: string;
    summaryId: string;
    template: SummaryTemplate;
}

export interface RecordingFileEvent {
    recordingId: string;
    action: "uploaded" | "replaced" | "deleted";
}

export interface ServerToClientEvents {
    "recording:status": (payload: RecordingStatusEvent) => void;
    "summary:created": (payload: SummaryCreatedEvent) => void;
    "recording:file": (payload: RecordingFileEvent) => void;
}

export interface ClientToServerEvents {
    "recording:join": (payload: unknown, ack?: (result: RoomAck) => void) => void;
    "recording:leave": (payload: unknown, ack?: (result: RoomAck) => void) => void;
}

export const recordingRoom = (recordingId: string) => `recording:${recordingId}`;
