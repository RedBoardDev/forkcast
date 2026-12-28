import type { commitCapture } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { commitCaptureInTx } from "./db-access";

export const commitCaptureHandler =
  ({ db }: AppDeps): RouteHandler<typeof commitCapture> =>
  async (request) => {
    const result = await commitCaptureInTx(db, {
      id: request.params.id,
      draftVersion: request.body.draftVersion,
      mode: request.body.mode,
      recipe: request.body.recipe,
      tagIds: request.body.tagIds,
      collectionIds: request.body.collectionIds,
    });
    return {
      status: result.created ? 201 : 200,
      body: {
        recipeId: result.recipeId,
        recipe: result.recipe,
      },
    };
  };
