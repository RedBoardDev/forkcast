import { ERROR_CODES } from "@forkcast/core/contracts";
import type { FastifyRequest } from "fastify";
import { AppError } from "../../kit/errors/app-error";

/** The calling device's id, for routes that act on "self". */
export const requireDeviceId = (request: FastifyRequest): string => {
  if (request.principal?.kind !== "device") {
    throw new AppError({
      code: ERROR_CODES.FORBIDDEN,
      status: 403,
      message: "This route needs a device token",
    });
  }
  return request.principal.id;
};
