import { ERROR_CODES, type ErrorCode, type ErrorEnvelope } from "@forkcast/core/contracts";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { AppError } from "./app-error";

export interface RenderedError {
  readonly status: number;
  readonly body: ErrorEnvelope;
}

const CODE_BY_CLIENT_STATUS: Readonly<Record<number, ErrorCode>> = {
  400: ERROR_CODES.VALIDATION,
  401: ERROR_CODES.UNAUTHENTICATED,
  403: ERROR_CODES.FORBIDDEN,
  404: ERROR_CODES.NOT_FOUND,
  409: ERROR_CODES.CONFLICT,
  413: ERROR_CODES.PAYLOAD_TOO_LARGE,
  426: ERROR_CODES.CLIENT_TOO_OLD,
  429: ERROR_CODES.RATE_LIMITED,
};

const clientStatusOf = (error: unknown): number | undefined => {
  if (typeof error !== "object" || error === null) return undefined;
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === "number" && status >= 400 && status < 500 ? status : undefined;
};

/** Order: AppError, validation, Fastify client errors, then an opaque 500. */
export const renderError = (error: unknown, requestId: string): RenderedError => {
  if (error instanceof AppError) {
    const message = error.expose ? error.message : "Request failed";
    const body: ErrorEnvelope = { code: error.code, message, requestId };
    return {
      status: error.status,
      body: error.expose && error.details ? { ...body, details: error.details } : body,
    };
  }
  if (hasZodFastifySchemaValidationErrors(error)) {
    return {
      status: 400,
      body: {
        code: ERROR_CODES.VALIDATION,
        message: "Request validation failed",
        requestId,
        details: { issues: error.validation },
      },
    };
  }
  const clientStatus = clientStatusOf(error);
  if (clientStatus !== undefined) {
    const message = error instanceof Error ? error.message : "Bad request";
    return {
      status: clientStatus,
      body: {
        code: CODE_BY_CLIENT_STATUS[clientStatus] ?? ERROR_CODES.UNPROCESSABLE,
        message,
        requestId,
      },
    };
  }
  return {
    status: 500,
    body: { code: ERROR_CODES.INTERNAL, message: "Internal server error", requestId },
  };
};
