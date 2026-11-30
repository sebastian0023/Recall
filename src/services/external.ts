import type { Logger } from "pino";
import { ApiError } from "../lib/apiError.js";

export type ExternalService = "transcribe" | "bedrock" | "s3";

export const EXTERNAL_ERROR_CODES = {
    error: "EXTERNAL_SERVICE_ERROR",
    unavailable: "EXTERNAL_SERVICE_UNAVAILABLE",
    timeout: "EXTERNAL_SERVICE_TIMEOUT",
} as const;

const SERVICE_NAMES: Record<ExternalService, string> = {
    transcribe: "Amazon Transcribe",
    bedrock: "Amazon Bedrock",
    s3: "Amazon S3",
};

const TIMEOUT_NAMES = new Set(["TimeoutError", "RequestTimeout", "RequestTimeoutException", "APIConnectionTimeoutError", "AbortError"]);
const TIMEOUT_CODES = new Set(["ETIMEDOUT", "ESOCKETTIMEDOUT", "ECONNABORTED", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT"]);
const UNAVAILABLE_NAMES = new Set([
    "CredentialsProviderError",
    "APIConnectionError",
    "RateLimitError",
    "InternalServerError",
    "ThrottlingException",
    "TooManyRequestsException",
    "LimitExceededException",
    "ServiceUnavailable",
    "ServiceUnavailableException",
    "SlowDown",
]);
const UNAVAILABLE_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_SOCKET"]);

interface ErrorFacts {
    name: string;
    code?: string;
    httpStatus?: number;
}

function factsOf(err: unknown): ErrorFacts {
    const facts: ErrorFacts = { name: "UnknownError" };
    let current: unknown = err;
    for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
        const value = current as { name?: unknown; code?: unknown; status?: unknown; $metadata?: { httpStatusCode?: unknown }; cause?: unknown };
        const constructorName = (current as object).constructor?.name;
        const name = typeof value.name === "string" && value.name !== "Error" ? value.name : constructorName;
        if (depth === 0 && name) facts.name = name;
        if (!facts.code && typeof value.code === "string") facts.code = value.code;
        if (facts.httpStatus === undefined) {
            const status = value.$metadata?.httpStatusCode ?? value.status;
            if (typeof status === "number") facts.httpStatus = status;
        }
        if (depth > 0 && name && (TIMEOUT_NAMES.has(name) || UNAVAILABLE_NAMES.has(name))) facts.name = name;
        current = value.cause;
    }
    return facts;
}

export function classifyExternalError(err: unknown): { status: 502 | 503 | 504; code: string; facts: ErrorFacts } {
    if (err instanceof ApiError && err.code && Object.values(EXTERNAL_ERROR_CODES).includes(err.code as never)) {
        return { status: err.status as 502 | 503 | 504, code: err.code, facts: { name: err.name } };
    }
    const facts = factsOf(err);
    if (TIMEOUT_NAMES.has(facts.name) || (facts.code && TIMEOUT_CODES.has(facts.code)) || facts.httpStatus === 408 || facts.httpStatus === 504) {
        return { status: 504, code: EXTERNAL_ERROR_CODES.timeout, facts };
    }
    if (
        UNAVAILABLE_NAMES.has(facts.name) ||
        (facts.code && UNAVAILABLE_CODES.has(facts.code)) ||
        facts.httpStatus === 429 ||
        facts.httpStatus === 503 ||
        facts.httpStatus === 529
    ) {
        return { status: 503, code: EXTERNAL_ERROR_CODES.unavailable, facts };
    }
    return { status: 502, code: EXTERNAL_ERROR_CODES.error, facts };
}

const PUBLIC_MESSAGES: Record<502 | 503 | 504, (service: string) => string> = {
    502: (service) => `${service} returned an error`,
    503: (service) => `${service} is unavailable, try again in a moment`,
    504: (service) => `${service} did not respond in time`,
};

export function externalServiceError(service: ExternalService, status: 502 | 503 | 504): ApiError {
    const code = status === 504 ? EXTERNAL_ERROR_CODES.timeout : status === 503 ? EXTERNAL_ERROR_CODES.unavailable : EXTERNAL_ERROR_CODES.error;
    return new ApiError(status, PUBLIC_MESSAGES[status](SERVICE_NAMES[service]), undefined, code);
}

export function invalidResponse(service: ExternalService, operation: string, log: Logger, reason: string): ApiError {
    log.error({ provider: service, operation, reason }, "External service returned an invalid response");
    return externalServiceError(service, 502);
}

export async function callExternal<T>(service: ExternalService, operation: string, log: Logger, call: () => Promise<T>): Promise<T> {
    const started = performance.now();
    try {
        const result = await call();
        log.debug({ provider: service, operation, durationMs: Math.round(performance.now() - started) }, "External service call");
        return result;
    } catch (err) {
        const durationMs = Math.round(performance.now() - started);
        const { status, code, facts } = classifyExternalError(err);
        log.error(
            { provider: service, operation, durationMs, status, code, errorName: facts.name, errorCode: facts.code, httpStatus: facts.httpStatus },
            "External service call failed",
        );
        throw externalServiceError(service, status);
    }
}
