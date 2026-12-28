import { createHash } from "node:crypto";
import { CATALOG_ID_NAMESPACE } from "@forkcast/core/contracts";

const uuidBytes = (uuid: string): Buffer => Buffer.from(uuid.replaceAll("-", ""), "hex");

/** RFC 9562 UUIDv5: SHA-1 of namespace and name, with the version and variant bits set. */
export const uuidV5 = (name: string, namespace: string): string => {
  const hash = createHash("sha1")
    .update(uuidBytes(namespace))
    .update(name, "utf8")
    .digest()
    .subarray(0, 16);
  hash.writeUInt8((hash.readUInt8(6) & 0x0f) | 0x50, 6);
  hash.writeUInt8((hash.readUInt8(8) & 0x3f) | 0x80, 8);
  const hex = hash.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export type CatalogKind = "ingredient" | "category" | "dev_recipe";

/** Deterministic id of a seeded row. The kind prefix keeps keys of different tables apart. */
export const catalogId = (kind: CatalogKind, key: string): string =>
  uuidV5(`${kind}:${key}`, CATALOG_ID_NAMESPACE);

/** lower + unaccent, as `ingredient_alias.name_norm` stores it. */
export const normalizeName = (name: string): string =>
  name
    .replaceAll("œ", "oe")
    .replaceAll("Œ", "OE")
    .replaceAll("æ", "ae")
    .replaceAll("Æ", "AE")
    .replaceAll("ß", "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
