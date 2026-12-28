import { ERROR_CODES, type readySchema } from "@forkcast/core/contracts";
import type { z } from "zod";
import type { AppDeps } from "../../../../app/deps";
import { AppError } from "../../../../kit/errors/app-error";
import { pingDatabase } from "./db-access";

export const getHealthReadyHandler =
  ({ db }: AppDeps) =>
  async (): Promise<z.input<typeof readySchema>> => {
    try {
      await pingDatabase(db);
    } catch (cause) {
      throw new AppError({
        code: ERROR_CODES.NOT_READY,
        status: 503,
        message: "Database is not reachable",
        cause,
      });
    }
    return { status: "ok", checks: { database: "ok" } };
  };
