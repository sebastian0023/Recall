import type { TranscriptSegment } from "../models/transcription.model.js";

// Forma (la parte que se usa) del JSON que Amazon Transcribe deja en S3
interface TranscribeItem {
    type: "pronunciation" | "punctuation";
    start_time?: string;
    end_time?: string;
    speaker_label?: string;
    alternatives: { content: string }[];
}

export interface TranscribeOutput {
    results: {
        transcripts: { transcript: string }[];
        items: TranscribeItem[];
    };
}

// Agrupa las palabras en segmentos por hablante: un segmento nuevo cada vez que cambia quien habla
export function parseTranscribeOutput(json: TranscribeOutput): { fullText: string; segments: TranscriptSegment[] } {
    const fullText = json.results.transcripts[0]?.transcript ?? "";
    const items = json.results.items ?? [];

    const segments: TranscriptSegment[] = [];
    let current: TranscriptSegment | null = null;
    let lastSpeaker = "spk_0";

    for (const item of items) {
        const word = item.alternatives[0]?.content ?? "";

        if (item.type === "punctuation") {
            if (current) current.text += word;
            continue;
        }

        const speaker = item.speaker_label ?? lastSpeaker;
        const startMs = Math.round(Number(item.start_time) * 1000);
        const endMs = Math.round(Number(item.end_time) * 1000);

        if (!current || current.speaker !== speaker) {
            current = { speaker, startMs, endMs, text: word };
            segments.push(current);
        } else {
            current.text += ` ${word}`;
            current.endMs = endMs;
        }
        lastSpeaker = speaker;
    }

    return { fullText, segments };
}
