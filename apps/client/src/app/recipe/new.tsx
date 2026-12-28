import { createRecipe } from "@forkcast/core/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RecipeEditor } from "../../features/recipe/editor";
import type { EditorSubmitPayload } from "../../features/recipe/editor-state";
import { useApi } from "../../lib/api/session";
import { strings } from "../../lib/strings";

const BLANK_INITIAL = { kind: "blank" } as const;

export default function NewRecipeScreen() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();

  const handleSubmit = async (payload: EditorSubmitPayload) => {
    const created = await api.call(createRecipe, {
      body: {
        ...payload.write,
        tagIds: [...payload.tagIds],
        collectionIds: [...payload.collectionIds],
      },
    });

    queryClient.setQueryData(["recipes", "detail", api.baseUrl, created.id], created);
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["recipes", "list"] }),
      queryClient.invalidateQueries({ queryKey: ["library", "facets"] }),
      queryClient.invalidateQueries({ queryKey: ["search"] }),
    ]);

    return () =>
      router.replace({
        pathname: "/recipe/[id]",
        params: { id: created.id },
      });
  };

  return (
    <RecipeEditor
      mode="create"
      initialValue={BLANK_INITIAL}
      submitLabel={strings.editor.createSubmit}
      onSubmit={handleSubmit}
      onCancel={() => router.back()}
    />
  );
}
