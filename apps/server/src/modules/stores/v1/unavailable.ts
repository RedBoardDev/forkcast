import { ERROR_CODES } from "@forkcast/core/contracts";
import { AppError } from "../../../kit/errors/app-error";

export const storeUnavailable = () =>
  new AppError({
    code: ERROR_CODES.PROVIDER_UNAVAILABLE,
    status: 503,
    message: "Store pricing is temporarily unavailable",
  });
