import {
  createCollection,
  createCookLog,
  createTag,
  deleteCollection,
  getLibraryFacets,
  listCollections,
  listCookLogs,
  listTags,
  patchRecipeFlags,
  setRecipeCollections,
  setRecipeTags,
  updateCollection,
} from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import {
  createCollectionHandler,
  deleteCollectionHandler,
  listCollectionsHandler,
  updateCollectionHandler,
} from "./v1/routes/collections/handler";
import { getLibraryFacetsHandler } from "./v1/routes/get-library-facets/handler";
import {
  createCookLogHandler,
  listCookLogsHandler,
  patchRecipeFlagsHandler,
  setRecipeCollectionsHandler,
  setRecipeTagsHandler,
} from "./v1/routes/recipe-org/handler";
import { createTagHandler, listTagsHandler } from "./v1/routes/tags/handler";

export const libraryModule: AppModule = (app, deps) => {
  registerRoute(app, getLibraryFacets, getLibraryFacetsHandler(deps));
  registerRoute(app, listCollections, listCollectionsHandler(deps));
  registerRoute(app, createCollection, createCollectionHandler(deps));
  registerRoute(app, updateCollection, updateCollectionHandler(deps));
  registerRoute(app, deleteCollection, deleteCollectionHandler(deps));
  registerRoute(app, listTags, listTagsHandler(deps));
  registerRoute(app, createTag, createTagHandler(deps));
  registerRoute(app, patchRecipeFlags, patchRecipeFlagsHandler(deps));
  registerRoute(app, setRecipeCollections, setRecipeCollectionsHandler(deps));
  registerRoute(app, setRecipeTags, setRecipeTagsHandler(deps));
  registerRoute(app, listCookLogs, listCookLogsHandler(deps));
  registerRoute(app, createCookLog, createCookLogHandler(deps));
};
