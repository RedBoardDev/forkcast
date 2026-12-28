import type { lookupShoppingIngredients, ShoppingIngredient } from "@forkcast/core/contracts";
import {
  createIngredientAliases,
  ingredientNameForms,
  normalizeIngredientAlias,
  refineIngredientId,
  resolveIngredientIds,
  savedIngredientNeedsReview,
} from "@forkcast/core/domain";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { catalogId, normalizeName } from "../../domain/catalog-id";
import { readCatalogSeed } from "../../seed/seed-files";
import { findShoppingIngredients } from "./db-access";

type Row = Awaited<ReturnType<typeof findShoppingIngredients>>[number];

const seedIndex = () => {
  const seed = readCatalogSeed();
  const categories = new Map(seed.categories.map((c) => [c.key, c]));
  const rows: Row[] = seed.ingredients.map((i) => ({
    id: catalogId("ingredient", i.key),
    status: "active",
    locked: false,
    parentId: i.parentKey ? catalogId("ingredient", i.parentKey) : null,
    key: i.key,
    category: categories.get(i.categoryKey) ?? null,
    conversions: i.conversions,
    aliases: i.aliases,
  }));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const aliases = createIngredientAliases();
  for (const row of rows) {
    for (const a of row.aliases) aliases.add(normalizeIngredientAlias(a.name), a.lang, row.id);
  }
  return { byId, aliases };
};

type LookupLine = ReturnType<typeof lookupShoppingIngredients.body.parse>["lines"][number];

const lookupId = (
  line: LookupLine,
  lookup: ReturnType<typeof createIngredientAliases>["get"],
  rows: ReadonlyMap<string, Row>,
) => {
  if (savedIngredientNeedsReview(line)) return null;
  if (line.ingredientId) return refineIngredientId(line, line.name, lookup, rows);
  const ids = resolveIngredientIds(line.name, lookup);
  return ids.length === 1 ? ids[0] : null;
};

export const resolveShoppingIngredients = (
  lines: readonly LookupLine[],
  language: string | undefined,
  stored: readonly Row[],
  defaults: readonly Row[],
): (ShoppingIngredient | null)[] => {
  const rows = new Map(defaults.map((row) => [row.id, row]));
  for (const row of stored) {
    if (row.status !== "active") {
      rows.delete(row.id);
      continue;
    }
    const original = row.locked ? undefined : rows.get(row.id);
    // A server can be running the new client before the next seed update.
    rows.set(
      row.id,
      original
        ? {
            ...row,
            aliases: [...row.aliases, ...original.aliases],
            conversions: [
              ...row.conversions,
              ...original.conversions.filter(
                (c) => !row.conversions.some((r) => r.unitId === c.unitId),
              ),
            ],
          }
        : row,
    );
  }
  const aliases = createIngredientAliases(language);
  for (const row of rows.values()) {
    for (const alias of row.aliases)
      aliases.add(normalizeIngredientAlias(alias.name), alias.lang, row.id);
  }
  return lines.map((line) => {
    const id = lookupId(line, aliases.get, rows);
    const row = id ? rows.get(id) : undefined;
    if (!row) return null;
    const label = (lang: string) => row.aliases.find((a) => a.isPrimary && a.lang === lang)?.name;
    return {
      id: row.id,
      label: label("fr") ?? label("en") ?? label("fi") ?? label("und") ?? row.key,
      finnishName: label("fi") ?? null,
      categoryKey: row.category?.key ?? null,
      aisleOrder: row.category?.aisleOrder ?? null,
      conversions: row.conversions.map(({ unitId, gramsPerUnit }) => ({ unitId, gramsPerUnit })),
    };
  });
};

export const shoppingIngredientsHandler = ({
  db,
}: Pick<AppDeps, "db">): RouteHandler<typeof lookupShoppingIngredients> => {
  let seed: ReturnType<typeof seedIndex> | undefined;
  return async ({ body: { lines, language } }) => {
    seed ??= seedIndex();
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const line of lines) {
      if (savedIngredientNeedsReview(line)) continue;
      if (line.ingredientId) {
        ids.add(line.ingredientId);
        if (line.matchStatus !== "matched") continue;
      }
      const name = normalizeName(line.name);
      if (!name) continue;
      names.add(name);
      for (const form of ingredientNameForms(name)) {
        names.add(form);
        const matches = seed.aliases.get(form);
        if (matches) {
          for (const id of matches) ids.add(id);
          break;
        }
      }
    }
    const defaults: Row[] = [];
    for (const id of ids) {
      const row = seed.byId.get(id);
      if (row) defaults.push(row);
    }
    const stored =
      ids.size || names.size ? await findShoppingIngredients(db, [...ids], [...names]) : [];
    return { items: resolveShoppingIngredients(lines, language, stored, defaults) };
  };
};
