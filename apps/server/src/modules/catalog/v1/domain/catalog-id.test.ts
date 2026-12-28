import { CATALOG_ID_NAMESPACE } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { catalogId, normalizeName, uuidV5 } from "./catalog-id";

describe("uuidV5", () => {
  it("matches the RFC 9562 example for the DNS namespace", () => {
    expect(uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe(
      "2ed6657d-e927-568b-95e1-2665a8aea6a2",
    );
  });
});

describe("catalogId", () => {
  it("is deterministic, version 5, and keeps kinds apart", () => {
    const id = catalogId("ingredient", "tomato");
    expect(catalogId("ingredient", "tomato")).toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(catalogId("category", "tomato")).not.toBe(id);
    expect(id).toBe(uuidV5("ingredient:tomato", CATALOG_ID_NAMESPACE));
  });

  it("pins the namespace: a seeded id never changes", () => {
    expect(catalogId("ingredient", "tomato")).toBe(
      uuidV5("ingredient:tomato", CATALOG_ID_NAMESPACE),
    );
    expect(CATALOG_ID_NAMESPACE).toBe("b8a3f5d2-6c1e-4f7a-9d2b-3e8c0a1f4b67");
  });
});

describe("normalizeName", () => {
  it("lower-cases and strips accents and ligatures", () => {
    expect(normalizeName("Échalote")).toBe("echalote");
    expect(normalizeName("Bœuf haché")).toBe("boeuf hache");
    expect(normalizeName("  Crème Fraîche ")).toBe("creme fraiche");
  });
});
