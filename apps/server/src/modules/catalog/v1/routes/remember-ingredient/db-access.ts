import {
  ALIAS_KINDS,
  ALIAS_SOURCES,
  INGREDIENT_ORIGINS,
  INGREDIENT_STATUSES,
  type rememberIngredient,
} from "@forkcast/core/contracts";
import {
  createIngredientAliases,
  ingredientNameForms,
  normalizeIngredientAlias,
  resolveIngredientIds,
} from "@forkcast/core/domain";
import type { Database } from "../../../../../infra/db/port";
import { catalogId, normalizeName } from "../../domain/catalog-id";
import { aliasFilter } from "../../shared/alias-filter";

type NameInput = ReturnType<typeof rememberIngredient.body.parse>;
const details = {
  id: true,
  key: true,
  category: { select: { key: true } },
  aliases: { where: { isPrimary: true }, select: { lang: true, name: true } },
} as const;

export const rememberName = (db: Database, { name, lang, ingredientId }: NameInput) =>
  db.prisma.$transaction(async (tx) => {
    // Two simultaneous confirmations must not assign the same spelling to different foods.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('forkcast_ingredient_names'))`;
    const normalized = normalizeIngredientAlias(name);
    const forms = new Set(ingredientNameForms(name));
    const aliases = await tx.ingredientAlias.findMany({
      where: {
        ingredient: { status: INGREDIENT_STATUSES.ACTIVE },
        OR: aliasFilter([...forms, normalizeName(name)]),
      },
      select: { lang: true, ingredientId: true, nameNorm: true },
    });
    const owners = createIngredientAliases(lang);
    for (const alias of aliases) {
      const label = normalizeIngredientAlias(alias.nameNorm);
      if (!forms.has(label)) continue;
      owners.add(label, alias.lang, alias.ingredientId);
    }
    const ids = resolveIngredientIds(name, owners.get);
    if (ids.length > 1 || (ingredientId && ids.length && !ids.includes(ingredientId)))
      return "conflict" as const;
    const id = ingredientId ?? ids[0];
    const spelling = {
      name: name.trim().replace(/\s+/g, " "),
      nameNorm: normalizeName(name.replace(/\s+/g, " ")),
      lang,
      source: ALIAS_SOURCES.USER,
    };
    if (!id) {
      const key = `user_${catalogId("ingredient", `${lang}:${normalized}`).replaceAll("-", "")}`;
      if (await tx.ingredient.findUnique({ where: { key }, select: { id: true } }))
        return "conflict" as const;
      return tx.ingredient.create({
        data: {
          key,
          origin: INGREDIENT_ORIGINS.USER,
          aliases: { create: { ...spelling, kind: ALIAS_KINDS.LABEL, isPrimary: true } },
        },
        select: details,
      });
    }
    const food = await tx.ingredient.findFirst({
      where: { id, status: INGREDIENT_STATUSES.ACTIVE },
      select: details,
    });
    if (!food) return "missing" as const;
    if (!ids.length) {
      const isPrimary = !food.aliases.some((a) => a.lang === lang);
      await tx.ingredientAlias.create({
        data: {
          ...spelling,
          ingredientId: id,
          kind: isPrimary ? ALIAS_KINDS.LABEL : ALIAS_KINDS.ALIAS,
          isPrimary,
        },
      });
      if (isPrimary) food.aliases.push({ lang, name });
    }
    return food;
  });
