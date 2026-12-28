import { canTransitionCapture, scrubJsonLdBlock } from "@forkcast/core/capture";
import {
  CAPTURE_STATUSES,
  captureStatusSchema,
  ERROR_CODES,
  RECIPE_ORIGINS,
  type RecipeView,
  type RecipeWrite,
} from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";
import { AppError } from "../../../../../kit/errors/app-error";
import {
  RECIPE_VIEW_INCLUDE,
  rejectUnknownReferences,
  toRecipeView,
  writeRecipeInTx,
} from "../../../../recipes/exposed";
import { captureNotFound } from "../../shared/capture-view";

export interface CommitCaptureInput {
  readonly id: string;
  readonly draftVersion: number;
  readonly mode: "draft" | "manual";
  readonly recipe: RecipeWrite;
  readonly tagIds?: readonly string[] | undefined;
  readonly collectionIds?: readonly string[] | undefined;
}

export interface CommitCaptureResult {
  readonly created: boolean;
  readonly recipeId: string;
  readonly recipe: RecipeView;
}

export const commitCaptureInTx = async (
  db: Database,
  input: CommitCaptureInput,
): Promise<CommitCaptureResult> => {
  try {
    return await db.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        {
          id: string;
          status: string;
          draft_version: number;
          committed_recipe_id: string | null;
          created_at: Date;
          intent: string;
        }[]
      >`
        SELECT "id", "status", "draft_version", "committed_recipe_id", "created_at", "intent"
        FROM "capture"
        WHERE "id" = ${input.id}::uuid
        FOR UPDATE
      `;
      const row = locked[0];
      if (row === undefined) throw captureNotFound();

      // Idempotent replay when capture is already committed.
      if (row.status === CAPTURE_STATUSES.COMMITTED && row.committed_recipe_id !== null) {
        const existingRecipe = await tx.recipe.findUnique({
          where: { id: row.committed_recipe_id },
          include: RECIPE_VIEW_INCLUDE,
        });
        if (existingRecipe === null) {
          throw new AppError({
            code: ERROR_CODES.NOT_FOUND,
            status: 404,
            message: "Committed recipe no longer exists",
          });
        }
        return {
          created: false,
          recipeId: existingRecipe.id,
          recipe: toRecipeView(existingRecipe),
        };
      }

      const manual = input.mode === "manual";
      const editable =
        canTransitionCapture(captureStatusSchema.parse(row.status), CAPTURE_STATUSES.COMMITTED) &&
        (manual || row.status === CAPTURE_STATUSES.DRAFT_READY);
      if (!editable) {
        throw new AppError({
          code: ERROR_CODES.INVALID_TRANSITION,
          status: 409,
          message: `Capture in status '${row.status}' cannot be committed in ${input.mode} mode`,
        });
      }
      if (row.draft_version !== input.draftVersion) {
        throw new AppError({
          code: ERROR_CODES.VERSION_CONFLICT,
          status: 409,
          message: `Expected draftVersion ${input.draftVersion}, but current draftVersion is ${row.draft_version}`,
        });
      }

      const recipeRow = await writeRecipeInTx(tx, {
        recipe: {
          ...input.recipe,
          origin: manual
            ? RECIPE_ORIGINS.MANUAL
            : row.intent === "generate"
              ? RECIPE_ORIGINS.AI_GENERATED
              : RECIPE_ORIGINS.CAPTURED,
          tagIds: [...new Set([...(input.recipe.tagIds ?? []), ...(input.tagIds ?? [])])],
          collectionIds: [
            ...new Set([...(input.recipe.collectionIds ?? []), ...(input.collectionIds ?? [])]),
          ],
        },
        revisionKind: manual ? "create" : "capture",
        captureId: row.id,
        capturedAt: row.created_at,
      });

      // The capture and raw media expire independently of the recipe. Keep only normalized photos.
      const evidence = await tx.captureEvidence.findMany({
        where: {
          captureId: row.id,
          OR: [
            {
              kind: {
                in: ["user_text", "caption", "page_meta", "page_text", "jsonld", "transcript"],
              },
              textContent: { not: null },
            },
            { kind: "image", asset: { thumbhash: { not: null } } },
          ],
        },
        select: {
          id: true,
          kind: true,
          ordinal: true,
          textContent: true,
          assetId: true,
          createdAt: true,
        },
      });
      const sources = evidence
        .map((ev) => ({
          ...ev,
          recipeId: recipeRow.id,
          textContent:
            ev.kind === "jsonld" ? scrubJsonLdBlock(ev.textContent ?? "") : ev.textContent,
        }))
        .filter((ev) => ev.assetId !== null || ev.textContent !== null);
      if (sources.length > 0) await tx.recipeProvenance.createMany({ data: sources });

      await tx.capture.update({
        where: { id: row.id },
        data: {
          status: CAPTURE_STATUSES.COMMITTED,
          committedRecipeId: recipeRow.id,
          attemptToken: { increment: 1 },
          updatedAt: new Date(),
        },
      });

      return {
        created: true,
        recipeId: recipeRow.id,
        recipe: toRecipeView(recipeRow),
      };
    });
  } catch (error) {
    return rejectUnknownReferences(error);
  }
};
