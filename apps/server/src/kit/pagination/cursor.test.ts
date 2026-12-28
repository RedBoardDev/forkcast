import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "../errors/app-error";
import { decodeCursor, encodeCursor } from "./cursor";

const keySchema = z.object({ id: z.uuid() });
const key = { id: "018f0000-0000-7000-8000-000000000000" };

describe("cursor", () => {
  it("round-trips a key", () => {
    expect(decodeCursor(encodeCursor(key), keySchema)).toEqual(key);
  });

  it("rejects garbage and keys of the wrong shape with a 400", () => {
    for (const cursor of ["%%%", "bm90IGpzb24", encodeCursor({ id: "nope" })]) {
      expect(() => decodeCursor(cursor, keySchema)).toThrow(AppError);
    }
  });
});
