import { AppError } from "../../../../../kit/errors/app-error";
import { isRecord } from "../../domain/evidence";

export const isInvalidOutput = (error: unknown): boolean => {
  if (!isRecord(error)) return false;
  const status =
    typeof error.statusCode === "number"
      ? error.statusCode
      : typeof error.status === "number"
        ? error.status
        : null;
  if (error instanceof AppError && error.details?.invalidOutput === true) return true;
  if (status !== null && (status === 401 || status === 403 || status === 429 || status >= 500)) {
    return false;
  }
  const name = typeof error.name === "string" ? error.name : "";
  const message = typeof error.message === "string" ? error.message.toLowerCase() : "";
  if (
    message.includes("unauthorized") ||
    message.includes("invalid api key") ||
    message.includes("authentication") ||
    message.includes("econnrefused") ||
    message.includes("etimedout") ||
    message.includes("fetch failed")
  ) {
    return false;
  }
  return (
    name.includes("NoObjectGenerated") ||
    name.includes("JSONParse") ||
    name.includes("TypeValidation") ||
    message.includes("invalid structured recipe") ||
    message.includes("invalid json output")
  );
};
