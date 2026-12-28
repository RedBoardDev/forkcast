import { ERROR_CODES } from "@forkcast/core/contracts";
import type { ZodType, z } from "zod";
import { AppError } from "../errors/app-error";

/** Opaque keyset cursor: base64url JSON of the last row's sort key. */
export const encodeCursor = (key: unknown): string =>
  Buffer.from(JSON.stringify(key)).toString("base64url");

export const decodeCursor = <S extends ZodType>(cursor: string, schema: S): z.output<S> => {
  let key: unknown;
  try {
    key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    key = undefined;
  }
  const parsed = schema.safeParse(key);
  if (!parsed.success) {
    throw new AppError({ code: ERROR_CODES.VALIDATION, status: 400, message: "Invalid cursor" });
  }
  return parsed.data;
};
