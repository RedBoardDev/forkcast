import { ERROR_CODES } from "@forkcast/core/contracts";
import { normalizeSearchText } from "@forkcast/core/domain";
import { Prisma } from "../../../../infra/db/generated/client";
import { AppError } from "../../../../kit/errors/app-error";

export const normalizeLabel = (value: string): string =>
  normalizeSearchText(value).replace(/\s+/g, " ");

export const mapLibraryWriteError = (error: unknown, conflictMessage: string): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      throw new AppError({
        code: ERROR_CODES.CONFLICT,
        status: 409,
        message: conflictMessage,
        cause: error,
      });
    }
    if (error.code === "P2003") {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Unknown referenced entity id",
        cause: error,
      });
    }
    if (error.code === "P2025") {
      throw new AppError({
        code: ERROR_CODES.NOT_FOUND,
        status: 404,
        message: "Resource not found",
        cause: error,
      });
    }
  }
  throw error;
};
