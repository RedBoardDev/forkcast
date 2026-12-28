import { evidenceKindSchema, type getRecipeProvenance } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { recipeNotFound } from "../../shared/recipe-store";
import { findRecipeProvenance } from "./db-access";

export const getRecipeProvenanceHandler =
  ({ db }: AppDeps): RouteHandler<typeof getRecipeProvenance> =>
  async (request) => {
    const row = await findRecipeProvenance(db, request.params.id);
    if (row === null) throw recipeNotFound();
    return {
      recipeId: row.id,
      items: row.provenance.map((item) => ({ ...item, kind: evidenceKindSchema.parse(item.kind) })),
    };
  };
