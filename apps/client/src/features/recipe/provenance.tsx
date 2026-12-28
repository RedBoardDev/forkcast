import { getRecipeProvenance } from "@forkcast/core/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { useApi } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { AppText, Button, Icon, Tactile, TaskModal, useTokens } from "../../ui";
import { ImageViewer } from "../../ui/image-viewer";

export const Provenance = ({ id }: { id: string }) => {
  const [visible, setVisible] = useState(false);
  const [asset, setAsset] = useState<string | null>(null);
  const api = useApi();
  const t = useTokens();
  const source = useQuery({
    queryKey: ["recipes", "provenance", api.baseUrl, id],
    queryFn: () => api.call(getRecipeProvenance, { params: { id } }),
    enabled: visible,
  });
  const items =
    source.data?.items.filter(
      (item) =>
        item.textContent || (item.assetId && (item.kind === "frame" || item.kind === "image")),
    ) ?? [];
  return (
    <>
      <Tactile
        style={{ flexDirection: "row", gap: 10, minHeight: 48, alignItems: "center" }}
        onPress={() => setVisible(true)}
      >
        <Icon name="fileText" size={20} color={t.oliveText} />
        <AppText tone="olive" style={{ flex: 1 }}>
          {strings.recipe.provenance}
        </AppText>
        <Icon name="chevronRight" size={20} color={t.oliveText} />
      </Tactile>
      <TaskModal
        visible={visible}
        title={strings.recipe.provenance}
        onClose={() => {
          setAsset(null);
          setVisible(false);
        }}
      >
        {source.isError || source.isPaused ? (
          <>
            <AppText tone="coral">{strings.capture.review.evidenceError}</AppText>
            <Button label={strings.library.retry} onPress={() => void source.refetch()} />
          </>
        ) : source.isPending ? (
          <AppText>{strings.loading}</AppText>
        ) : items.length === 0 ? (
          <AppText tone="secondary">{strings.recipe.noProvenance}</AppText>
        ) : (
          items.map((item) => (
            <View key={item.id} style={{ gap: 6 }}>
              <AppText variant="secondary" tone="olive">
                {strings.capture.evidenceKinds[item.kind]}
              </AppText>
              {item.textContent ? <AppText selectable>{item.textContent}</AppText> : null}
              {item.assetId && (item.kind === "image" || item.kind === "frame") ? (
                <Button
                  variant="secondary"
                  label={strings.capture.actions.viewFullscreen}
                  onPress={() => setAsset(item.assetId)}
                />
              ) : null}
            </View>
          ))
        )}
        {asset ? (
          <ImageViewer
            source={api.assetImageSource(asset)}
            label={strings.recipe.provenance}
            onClose={() => setAsset(null)}
          />
        ) : null}
      </TaskModal>
    </>
  );
};
