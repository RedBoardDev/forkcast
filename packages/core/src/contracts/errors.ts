import { z } from "zod";

export const ERROR_CODES = {
  VALIDATION: "VALIDATION",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  UNPROCESSABLE: "UNPROCESSABLE",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL: "INTERNAL",
  NOT_READY: "NOT_READY",
  CAPTURE_TOO_LARGE: "CAPTURE_TOO_LARGE",
  UNSUPPORTED_SOURCE: "UNSUPPORTED_SOURCE",
  PROVIDER_UNAVAILABLE: "PROVIDER_UNAVAILABLE",
  UNSUPPORTED_FILE: "UNSUPPORTED_FILE",
  PAIRING_CODE_INVALID: "PAIRING_CODE_INVALID",
  VERSION_CONFLICT: "VERSION_CONFLICT",
  INVALID_TRANSITION: "INVALID_TRANSITION",
  CLIENT_TOO_OLD: "CLIENT_TOO_OLD",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

const errorCodeSchema = z.enum(Object.values(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]);

export const errorEnvelopeSchema = z.object({
  code: errorCodeSchema,
  message: z.string(),
  requestId: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
