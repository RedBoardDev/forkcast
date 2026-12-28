import { ERROR_CODES, updateRecipe } from "@forkcast/core/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Platform } from "react-native";
import { recipeOptions } from "../../../features/recipe/display";
import { RecipeEditor } from "../../../features/recipe/editor";
import type { EditorSubmitPayload } from "../../../features/recipe/editor-state";
import { isApiError } from "../../../lib/api/client";
import { useApi } from "../../../lib/api/session";
import { strings } from "../../../lib/strings";
import { AppText, Button, Centered, Loading } from "../../../ui";

export default function EditRecipeScreen() {
  const { id, section } = useLocalSearchParams<{ id: string; section?: string }>();
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const recipe = useQuery(recipeOptions(api, id));
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  if (recipe.isPending && !recipe.isPaused) return <Loading />;
  const data = recipe.data;
  if (data === undefined) {
    return (
      <Centered>
        <AppText tone="secondary">{strings.errors.generic}</AppText>
        <Button
          label={strings.library.cancel}
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        />
        <Button
          label={strings.library.retry}
          variant="secondary"
          onPress={() => void recipe.refetch()}
        />
      </Centered>
    );
  }

  const handleSubmit = async (payload: EditorSubmitPayload) => {
    setConflictMessage(null);
    const patchBody = {
      ...(payload.patch ?? { ...payload.write, version: data.version }),
      tagIds: [...payload.tagIds],
      collectionIds: [...payload.collectionIds],
    };
    try {
      const saved = await api.call(updateRecipe, { params: { id }, body: patchBody });
      queryClient.setQueryData(["recipes", "detail", api.baseUrl, id], saved);
    } catch (err) {
      if (isApiError(err) && (err.status === 409 || err.code === ERROR_CODES.VERSION_CONFLICT)) {
        setConflictMessage(strings.editor.conflictBody);
      }
      throw err;
    }

    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["recipes", "list"] }),
      queryClient.invalidateQueries({ queryKey: ["library", "facets"] }),
      queryClient.invalidateQueries({ queryKey: ["search"] }),
    ]);

    return () => router.back();
  };

  const reload = () => {
    void recipe.refetch().then((result) => {
      if (!result.isError && result.data !== undefined) {
        setConflictMessage(null);
        setReloadNonce((n) => n + 1);
      } else {
        setConflictMessage(strings.editor.conflictReloadError);
      }
    });
  };

  const handleReloadConflict = () => {
    if (recipe.isFetching) return;
    if (Platform.OS === "web") {
      if (globalThis.confirm?.(strings.editor.reloadWarning)) reload();
      return;
    }
    Alert.alert(strings.editor.conflictTitle, strings.editor.reloadWarning, [
      { text: strings.library.cancel, style: "cancel" },
      { text: strings.editor.conflictReload, style: "destructive", onPress: reload },
    ]);
  };
  return (
    <RecipeEditor
      key={`${data.id}-r${reloadNonce}`}
      mode="edit"
      initialPage={section === "steps" || section === "ingredients" ? section : "basics"}
      initialValue={{ kind: "recipe", recipe: data }}
      submitLabel={strings.editor.editSubmit}
      onSubmit={handleSubmit}
      onCancel={() => router.back()}
      conflictMessage={conflictMessage}
      onReloadConflict={handleReloadConflict}
    />
  );
}
