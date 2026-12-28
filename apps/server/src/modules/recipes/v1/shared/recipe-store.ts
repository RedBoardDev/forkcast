import { normalizeCaptureUrl } from "@forkcast/core/capture";
import {
  ERROR_CODES,
  matchStatusSchema,
  qtyOriginSchema,
  type RecipeRevisionKind,
  type RecipeView,
  type RecipeWrite,
  recipeOriginSchema,
  recipeScopeSchema,
  sourceKindSchema,
  tagKindSchema,
} from "@forkcast/core/contracts";
import { Prisma } from "../../../../infra/db/generated/client";
import { AppError } from "../../../../kit/errors/app-error";
import { indexRecipeInTx } from "../../../search/exposed";

export const RECIPE_VIEW_INCLUDE = {
  groups: { orderBy: { position: "asc" }, include: { lines: { orderBy: { position: "asc" } } } },
  steps: { orderBy: { position: "asc" } },
  tags: { include: { tag: true }, orderBy: { tag: { name: "asc" } } },
  collections: { include: { collection: true }, orderBy: { collection: { name: "asc" } } },
  cookLogs: { orderBy: { cookedAt: "desc" }, take: 1, select: { cookedAt: true } },
  imageAsset: { select: { thumbhash: true } },
  _count: { select: { cookLogs: true } },
} satisfies Prisma.RecipeInclude;

export type RecipeRow = Prisma.RecipeGetPayload<{ include: typeof RECIPE_VIEW_INCLUDE }>;

const POSITION_SHIFT = 1_000_000;

const decimalToNumber = (value: Prisma.Decimal | null): number | null =>
  value === null ? null : value.toNumber();

/** Lower-cased host, no fragment, no tracking parameters: the duplicate-detection key. */
const normalizeSourceUrl = (url: string): string => {
  const canonical = normalizeCaptureUrl(url);
  if (canonical !== null) return canonical;
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.toString().replace(/\/$/, "");
};

/** The `recipe` columns a `RecipeWrite` sets. */
const toRecipeColumns = (recipe: RecipeWrite) => ({
  title: recipe.title,
  language: recipe.language,
  description: recipe.description,
  cuisine: recipe.cuisine,
  servings: recipe.servings,
  servingsEstimated: recipe.servingsEstimated,
  yieldLabel: recipe.yieldLabel,
  prepMin: recipe.times.prepMin,
  cookMin: recipe.times.cookMin,
  totalMin: recipe.times.totalMin,
  timesEstimated: recipe.timesEstimated,
  sourceKind: recipe.source.kind,
  sourceUrl: recipe.source.url,
  sourceUrlNorm: recipe.source.url === null ? null : normalizeSourceUrl(recipe.source.url),
  sourceAuthor: recipe.source.author,
  origin: recipe.origin,
  imageAssetId: recipe.imageAssetId,
});

const assertUniqueKeys = (keys: readonly (string | undefined)[], kind: string): void => {
  const seen = new Set<string>();
  for (const key of keys) {
    if (key === undefined) continue;
    const canonical = key.toLowerCase();
    if (seen.has(canonical)) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: `Duplicate ${kind} key: ${key}`,
      });
    }
    seen.add(canonical);
  }
};

const assertRecipeUniqueKeys = (recipe: RecipeWrite): void => {
  assertUniqueKeys(
    recipe.groups.map((group) => group.key),
    "group",
  );
  assertUniqueKeys(
    recipe.groups.flatMap((group) => group.lines.map((line) => line.key)),
    "ingredient line",
  );
  assertUniqueKeys(
    recipe.steps.map((step) => step.key),
    "step",
  );
};

/**
 * Writes groups, lines, and steps of a brand-new recipe.
 * Preserves client-supplied `key`s as `logicalKey`; lets Postgres assign UUIDv7 when omitted.
 */
const insertRecipeChildren = async (
  tx: Prisma.TransactionClient,
  recipeId: string,
  recipe: RecipeWrite,
): Promise<void> => {
  const groups = await tx.recipeIngredientGroup.createManyAndReturn({
    data: recipe.groups.map((group, position) => ({
      recipeId,
      ...(group.key === undefined ? {} : { logicalKey: group.key }),
      position,
      title: group.title,
    })),
    select: { id: true, position: true },
  });
  const groupIds = new Map(groups.map((group) => [group.position, group.id]));
  let position = 0;
  const lines = recipe.groups.flatMap((group, groupPosition) =>
    group.lines.map((line) => ({
      recipeId,
      groupId: groupIds.get(groupPosition) ?? null,
      ...(line.key === undefined ? {} : { logicalKey: line.key }),
      position: position++,
      rawText: line.rawText,
      nameText: line.nameText,
      note: line.note,
      quantityMin: line.quantityMin,
      quantityMax: line.quantityMax,
      unitId: line.unitId,
      unitRaw: line.unitRaw,
      packSize: line.packSize,
      packUnitId: line.packUnitId,
      qtyOrigin: line.qtyOrigin,
      ingredientId: line.ingredientId,
      optional: line.optional,
      matchStatus: line.matchStatus,
      matchConfidence: line.matchConfidence,
    })),
  );
  if (lines.length > 0) await tx.recipeIngredient.createMany({ data: lines });
  if (recipe.steps.length > 0) {
    await tx.recipeStep.createMany({
      data: recipe.steps.map((step, index) => ({
        recipeId,
        ...(step.key === undefined ? {} : { logicalKey: step.key }),
        position: index,
        sectionTitle: step.sectionTitle,
        text: step.text,
        durationS: step.durationSec,
      })),
    });
  }
};

/**
 * Synchronizes groups, lines, and steps in place by `(recipeId, logicalKey)`.
 * Surviving rows keep their `id` and `logicalKey` across edits, reorders, and cross-group moves;
 * only removed keys are deleted. Uses a temporary position shift so `UNIQUE(recipe_id, position)`
 * never collides while reordering.
 */
const syncRecipeChildren = async (
  tx: Prisma.TransactionClient,
  recipeId: string,
  recipe: RecipeWrite,
): Promise<void> => {
  const keptGroupKeys = recipe.groups
    .map((group) => group.key)
    .filter((key): key is string => key !== undefined);
  const keptLineKeys = recipe.groups
    .flatMap((group) => group.lines.map((line) => line.key))
    .filter((key): key is string => key !== undefined);
  const keptStepKeys = recipe.steps
    .map((step) => step.key)
    .filter((key): key is string => key !== undefined);

  // 1. Delete removed lines, then detach surviving lines from groups & shift positions before deleting groups.
  await tx.recipeIngredient.deleteMany({
    where:
      keptLineKeys.length > 0 ? { recipeId, logicalKey: { notIn: keptLineKeys } } : { recipeId },
  });
  await tx.$executeRaw`
    UPDATE "recipe_ingredient"
    SET "position" = "position" + ${POSITION_SHIFT}, "group_id" = NULL
    WHERE "recipe_id" = ${recipeId}::uuid
  `;

  // 2. Delete removed groups and shift surviving group positions.
  await tx.recipeIngredientGroup.deleteMany({
    where:
      keptGroupKeys.length > 0 ? { recipeId, logicalKey: { notIn: keptGroupKeys } } : { recipeId },
  });
  await tx.$executeRaw`
    UPDATE "recipe_ingredient_group"
    SET "position" = "position" + ${POSITION_SHIFT}
    WHERE "recipe_id" = ${recipeId}::uuid
  `;

  // 3. Delete removed steps and shift surviving step positions.
  await tx.recipeStep.deleteMany({
    where:
      keptStepKeys.length > 0 ? { recipeId, logicalKey: { notIn: keptStepKeys } } : { recipeId },
  });
  await tx.$executeRaw`
    UPDATE "recipe_step"
    SET "position" = "position" + ${POSITION_SHIFT}
    WHERE "recipe_id" = ${recipeId}::uuid
  `;

  // 4. Upsert groups and collect their database IDs by new position.
  const existingGroups = await tx.recipeIngredientGroup.findMany({
    where: { recipeId },
    select: { id: true, logicalKey: true },
  });
  const existingGroupMap = new Map(existingGroups.map((group) => [group.logicalKey, group.id]));
  const groupIds = new Map<number, string>();

  for (let groupPosition = 0; groupPosition < recipe.groups.length; groupPosition++) {
    const group = recipe.groups[groupPosition];
    if (group === undefined) continue;
    if (group.key !== undefined && existingGroupMap.has(group.key.toLowerCase())) {
      const updated = await tx.recipeIngredientGroup.update({
        where: { recipeId_logicalKey: { recipeId, logicalKey: group.key } },
        data: { position: groupPosition, title: group.title },
        select: { id: true },
      });
      groupIds.set(groupPosition, updated.id);
    } else {
      const created = await tx.recipeIngredientGroup.create({
        data: {
          recipeId,
          ...(group.key === undefined ? {} : { logicalKey: group.key }),
          position: groupPosition,
          title: group.title,
        },
        select: { id: true },
      });
      groupIds.set(groupPosition, created.id);
    }
  }

  // 5. Upsert lines: update surviving rows in place, batch-insert new rows.
  const existingLines = await tx.recipeIngredient.findMany({
    where: { recipeId },
    select: { logicalKey: true },
  });
  const existingLineKeys = new Set(existingLines.map((line) => line.logicalKey));

  let linePosition = 0;
  const newLines: Prisma.RecipeIngredientCreateManyInput[] = [];
  for (let groupPosition = 0; groupPosition < recipe.groups.length; groupPosition++) {
    const group = recipe.groups[groupPosition];
    if (group === undefined) continue;
    const groupId = groupIds.get(groupPosition) ?? null;
    for (const line of group.lines) {
      const position = linePosition++;
      if (line.key !== undefined && existingLineKeys.has(line.key.toLowerCase())) {
        await tx.recipeIngredient.update({
          where: { recipeId_logicalKey: { recipeId, logicalKey: line.key } },
          data: {
            groupId,
            position,
            rawText: line.rawText,
            nameText: line.nameText,
            note: line.note,
            quantityMin: line.quantityMin,
            quantityMax: line.quantityMax,
            unitId: line.unitId,
            unitRaw: line.unitRaw,
            packSize: line.packSize,
            packUnitId: line.packUnitId,
            qtyOrigin: line.qtyOrigin,
            ingredientId: line.ingredientId,
            optional: line.optional,
            matchStatus: line.matchStatus,
            matchConfidence: line.matchConfidence,
          },
        });
      } else {
        newLines.push({
          recipeId,
          groupId,
          ...(line.key === undefined ? {} : { logicalKey: line.key }),
          position,
          rawText: line.rawText,
          nameText: line.nameText,
          note: line.note,
          quantityMin: line.quantityMin,
          quantityMax: line.quantityMax,
          unitId: line.unitId,
          unitRaw: line.unitRaw,
          packSize: line.packSize,
          packUnitId: line.packUnitId,
          qtyOrigin: line.qtyOrigin,
          ingredientId: line.ingredientId,
          optional: line.optional,
          matchStatus: line.matchStatus,
          matchConfidence: line.matchConfidence,
        });
      }
    }
  }
  if (newLines.length > 0) await tx.recipeIngredient.createMany({ data: newLines });

  // 6. Upsert steps: update surviving rows in place, batch-insert new rows.
  const existingSteps = await tx.recipeStep.findMany({
    where: { recipeId },
    select: { logicalKey: true },
  });
  const existingStepKeys = new Set(existingSteps.map((step) => step.logicalKey));

  const newSteps: Prisma.RecipeStepCreateManyInput[] = [];
  for (let index = 0; index < recipe.steps.length; index++) {
    const step = recipe.steps[index];
    if (step === undefined) continue;
    if (step.key !== undefined && existingStepKeys.has(step.key.toLowerCase())) {
      await tx.recipeStep.update({
        where: { recipeId_logicalKey: { recipeId, logicalKey: step.key } },
        data: {
          position: index,
          sectionTitle: step.sectionTitle,
          text: step.text,
          durationS: step.durationSec,
        },
      });
    } else {
      newSteps.push({
        recipeId,
        ...(step.key === undefined ? {} : { logicalKey: step.key }),
        position: index,
        sectionTitle: step.sectionTitle,
        text: step.text,
        durationS: step.durationSec,
      });
    }
  }
  if (newSteps.length > 0) await tx.recipeStep.createMany({ data: newSteps });
};

const toRevisionSnapshot = (row: RecipeRow): Prisma.InputJsonObject => ({
  title: row.title,
  language: row.language,
  description: row.description,
  cuisine: row.cuisine,
  servings: row.servings,
  servingsEstimated: row.servingsEstimated,
  yieldLabel: row.yieldLabel,
  times: { prepMin: row.prepMin, cookMin: row.cookMin, totalMin: row.totalMin },
  timesEstimated: row.timesEstimated,
  groups: row.groups.map((group) => ({
    key: group.logicalKey,
    title: group.title,
    lines: group.lines.map((line) => ({
      key: line.logicalKey,
      rawText: line.rawText,
      nameText: line.nameText,
      note: line.note,
      quantityMin: decimalToNumber(line.quantityMin),
      quantityMax: decimalToNumber(line.quantityMax),
      unitId: line.unitId,
      unitRaw: line.unitRaw,
      packSize: decimalToNumber(line.packSize),
      packUnitId: line.packUnitId,
      qtyOrigin: line.qtyOrigin,
      optional: line.optional,
      ingredientId: line.ingredientId,
      matchStatus: line.matchStatus,
      matchConfidence: line.matchConfidence,
    })),
  })),
  steps: row.steps.map((step) => ({
    key: step.logicalKey,
    sectionTitle: step.sectionTitle,
    text: step.text,
    durationSec: step.durationS,
  })),
  source: {
    kind: row.sourceKind,
    url: row.sourceUrl,
    author: row.sourceAuthor,
  },
  origin: row.origin,
  imageAssetId: row.imageAssetId,
});

interface WriteRecipeInTxInput {
  readonly recipe: RecipeWrite;
  /** Set by seeds that need a stable id; the database generates one otherwise. */
  readonly id?: string | undefined;
  readonly revisionKind?: RecipeRevisionKind | undefined;
  readonly captureId?: string | undefined;
  readonly capturedAt?: Date | undefined;
}

const validateCoverAssetInTx = async (
  tx: Prisma.TransactionClient,
  imageAssetId: string | null,
  now: Date,
): Promise<void> => {
  if (imageAssetId === null) return;
  const asset = await tx.asset.findUnique({
    where: { id: imageAssetId },
    select: { id: true, mimeType: true, expiresAt: true },
  });
  if (
    asset === null ||
    !asset.mimeType.startsWith("image/") ||
    (asset.expiresAt !== null && asset.expiresAt <= now)
  ) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: "Cover image asset does not exist, is not an image, or has expired",
    });
  }
  // A frame chosen as a cover outlives the video. Only its evidence reference should expire.
  if (asset.expiresAt !== null) {
    await tx.asset.update({ where: { id: asset.id }, data: { expiresAt: null } });
  }
};

const syncRecipeOrganizationInTx = async (
  tx: Prisma.TransactionClient,
  recipeId: string,
  recipe: RecipeWrite,
  replaceExisting: boolean,
): Promise<void> => {
  if (recipe.tagIds !== undefined) {
    const uniqueTagIds = [...new Set(recipe.tagIds)];
    if (replaceExisting) {
      await tx.recipeTag.deleteMany({ where: { recipeId } });
    }
    if (uniqueTagIds.length > 0) {
      await tx.recipeTag.createMany({
        data: uniqueTagIds.map((tagId) => ({ recipeId, tagId })),
        skipDuplicates: true,
      });
    }
  }
  if (recipe.collectionIds !== undefined) {
    const uniqueCollectionIds = [...new Set(recipe.collectionIds)];
    if (replaceExisting) {
      await tx.collectionRecipe.deleteMany({ where: { recipeId } });
    }
    if (uniqueCollectionIds.length > 0) {
      await tx.collectionRecipe.createMany({
        data: uniqueCollectionIds.map((collectionId) => ({ collectionId, recipeId })),
        skipDuplicates: true,
      });
    }
  }
};

/**
 * Transactional writer creating a personal recipe, its children, optional tags/collections,
 * a baseline revision row, and its search index row. Reusable by HTTP create and capture commits.
 */
export const writeRecipeInTx = async (
  tx: Prisma.TransactionClient,
  { recipe, id, revisionKind = "create", captureId, capturedAt }: WriteRecipeInTxInput,
): Promise<RecipeRow> => {
  assertRecipeUniqueKeys(recipe);
  await validateCoverAssetInTx(tx, recipe.imageAssetId, new Date());
  const { id: recipeId } = await tx.recipe.create({
    data: {
      ...(id === undefined ? {} : { id }),
      ...(captureId === undefined ? {} : { captureId }),
      ...(capturedAt === undefined ? {} : { capturedAt }),
      ...toRecipeColumns(recipe),
    },
    select: { id: true },
  });
  await insertRecipeChildren(tx, recipeId, recipe);
  await syncRecipeOrganizationInTx(tx, recipeId, recipe, false);
  const row = await tx.recipe.findUniqueOrThrow({
    where: { id: recipeId },
    include: RECIPE_VIEW_INCLUDE,
  });
  await tx.recipeRevision.create({
    data: {
      recipeId,
      version: row.version,
      kind: revisionKind,
      snapshot: toRevisionSnapshot(row),
    },
  });
  await indexRecipeInTx(tx, recipeId);
  return row;
};

interface UpdateRecipeInTxInput {
  readonly id: string;
  /** The version the caller read. The write applies only if it is still current. */
  readonly version: number;
  readonly recipe: RecipeWrite;
  readonly now: Date;
  readonly revisionKind?: RecipeRevisionKind | undefined;
}

type UpdateRecipeInTxResult =
  | { readonly status: "missing" }
  | { readonly status: "conflict" }
  | { readonly status: "updated"; readonly row: RecipeRow };

/**
 * Transactional updater replacing a personal recipe under optimistic version lock while
 * preserving logical keys on surviving groups, lines, and steps, atomically syncing optional
 * tags/collections, recording a revision row, and updating the search index row.
 */
export const updateRecipeInTx = async (
  tx: Prisma.TransactionClient,
  { id, version, recipe, now, revisionKind = "edit" }: UpdateRecipeInTxInput,
): Promise<UpdateRecipeInTxResult> => {
  assertRecipeUniqueKeys(recipe);
  await validateCoverAssetInTx(tx, recipe.imageAssetId, now);
  const where = { id, deletedAt: null, scope: "personal" };
  const { count } = await tx.recipe.updateMany({
    where: { ...where, version },
    data: { ...toRecipeColumns(recipe), version: { increment: 1 }, updatedAt: now },
  });
  if (count === 0) {
    const current = await tx.recipe.findFirst({ where, select: { id: true } });
    if (current === null) return { status: "missing" } as const;
    return { status: "conflict" } as const;
  }
  await syncRecipeChildren(tx, id, recipe);
  await syncRecipeOrganizationInTx(tx, id, recipe, true);
  const row = await tx.recipe.findUniqueOrThrow({ where: { id }, include: RECIPE_VIEW_INCLUDE });
  await tx.recipeRevision.create({
    data: {
      recipeId: id,
      version: row.version,
      kind: revisionKind,
      snapshot: toRevisionSnapshot(row),
    },
  });
  await indexRecipeInTx(tx, id);
  return { status: "updated", row } as const;
};

export const toRecipeView = (row: RecipeRow): RecipeView => ({
  id: row.id,
  version: row.version,
  scope: recipeScopeSchema.parse(row.scope),
  title: row.title,
  language: row.language,
  description: row.description,
  cuisine: row.cuisine,
  servings: row.servings,
  servingsEstimated: row.servingsEstimated,
  yieldLabel: row.yieldLabel,
  times: { prepMin: row.prepMin, cookMin: row.cookMin, totalMin: row.totalMin },
  timesEstimated: row.timesEstimated,
  groups: row.groups.map((group) => ({
    key: group.logicalKey,
    title: group.title,
    lines: group.lines.map((line) => ({
      key: line.logicalKey,
      rawText: line.rawText,
      nameText: line.nameText,
      note: line.note,
      quantityMin: decimalToNumber(line.quantityMin),
      quantityMax: decimalToNumber(line.quantityMax),
      unitId: line.unitId,
      unitRaw: line.unitRaw,
      packSize: decimalToNumber(line.packSize),
      packUnitId: line.packUnitId,
      qtyOrigin: qtyOriginSchema.parse(line.qtyOrigin),
      optional: line.optional,
      ingredientId: line.ingredientId,
      matchStatus: matchStatusSchema.parse(line.matchStatus),
      matchConfidence: line.matchConfidence,
    })),
  })),
  steps: row.steps.map((step) => ({
    key: step.logicalKey,
    sectionTitle: step.sectionTitle,
    text: step.text,
    durationSec: step.durationS,
  })),
  source: {
    kind: row.sourceKind === null ? null : sourceKindSchema.parse(row.sourceKind),
    url: row.sourceUrl,
    author: row.sourceAuthor,
  },
  origin: recipeOriginSchema.parse(row.origin),
  imageAssetId: row.imageAssetId,
  imageThumbhash: row.imageAsset?.thumbhash ?? null,
  rating: row.rating,
  isFavorite: row.isFavorite,
  toCook: row.toCook,
  cookCount: row._count.cookLogs,
  lastCookedAt: row.cookLogs[0]?.cookedAt.toISOString() ?? null,
  tags: row.tags.map((entry) => ({
    id: entry.tag.id,
    name: entry.tag.name,
    kind: tagKindSchema.parse(entry.tag.kind),
  })),
  collections: row.collections.map((entry) => ({
    id: entry.collection.id,
    name: entry.collection.name,
    emoji: entry.collection.emoji,
  })),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export const recipeNotFound = (): AppError =>
  new AppError({ code: ERROR_CODES.NOT_FOUND, status: 404, message: "Recipe not found" });

/** A line, cover, tag, or collection referencing a missing foreign key fails cleanly. */
export const rejectUnknownReferences = (error: unknown): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
    const constraint =
      `${String(error.meta?.constraint ?? "")} ${String(error.meta?.field_name ?? "")}`.toLowerCase();
    if (constraint.includes("image_asset")) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Cover image asset does not exist or has expired",
        cause: error,
      });
    }
    if (constraint.includes("tag_id") || constraint.includes("collection_id")) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Recipe references an unknown tagId or collectionId",
        cause: error,
      });
    }
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: "A line names an unknown unitId, packUnitId, or ingredientId",
      cause: error,
    });
  }
  throw error;
};
