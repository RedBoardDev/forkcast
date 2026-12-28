import { type ZodType, z } from "zod";

/** Query of every list route: an opaque keyset cursor and a page size. */
export const listQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const pageSchema = <T extends ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });
