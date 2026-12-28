import type { ErrorCode } from "@forkcast/core/contracts";

export interface AppErrorInput {
  readonly code: ErrorCode;
  readonly status: number;
  readonly message: string;
  readonly details?: Record<string, unknown> | undefined;
  readonly cause?: unknown;
  /** When false, the client sees a generic message instead of `message`. */
  readonly expose?: boolean | undefined;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;
  readonly expose: boolean;

  constructor(input: AppErrorInput) {
    super(input.message, input.cause === undefined ? undefined : { cause: input.cause });
    this.name = "AppError";
    this.code = input.code;
    this.status = input.status;
    this.details = input.details;
    this.expose = input.expose ?? true;
  }
}
