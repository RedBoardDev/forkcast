import { Image } from "expo-image";
import { useRef, useState } from "react";
import { Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { strings } from "../lib/strings";
import { Button } from "./heroui";
import { AppText, GlassIconButton } from "./primitives";

interface ImageViewerProps {
  readonly source: { uri: string; headers?: Record<string, string> };
  readonly label: string;
  readonly thumbhash?: string | null | undefined;
  readonly onClose: () => void;
}

export const ImageViewer = ({ source, label, thumbhash, onClose }: ImageViewerProps) => {
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scale, setScale] = useState(1);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const zoomRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const nativeZoom = Platform.OS === "ios";
  const imageScale = nativeZoom ? 1 : scale;
  const zoom = (target: number) => {
    const next = Math.max(1, Math.min(4, target));
    if (!nativeZoom) {
      setScale(next);
      return;
    }
    const width = size.width / next;
    const height = size.height / next;
    zoomRef.current?.scrollResponderZoomTo({
      x: (size.width - width) / 2,
      y: (size.height - height) / 2,
      width,
      height,
      animated: true,
    });
  };
  const photo = (
    <Image
      source={source}
      placeholder={thumbhash ? { thumbhash } : null}
      placeholderContentFit="contain"
      contentFit="contain"
      accessibilityLabel={label}
      onLoad={() => setLoading(false)}
      onError={() => setFailed(true)}
      style={{ width: size.width * imageScale, height: size.height * imageScale }}
    />
  );
  return (
    <Modal
      visible
      animationType="fade"
      onRequestClose={onClose}
      supportedOrientations={["portrait", "landscape"]}
    >
      <View
        style={[
          styles.canvas,
          {
            paddingTop: Math.max(insets.top, 12),
            paddingBottom: insets.bottom,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
        ]}
      >
        <View style={styles.bar}>
          <AppText variant="secondary" style={styles.title} numberOfLines={2}>
            {label}
          </AppText>
          <GlassIconButton
            icon="minus"
            label={strings.zoomOut}
            disabled={scale <= 1 || failed}
            onPress={() => zoom(scale / 2)}
          />
          <GlassIconButton
            icon="plus"
            label={strings.zoomIn}
            disabled={scale >= 4 || failed}
            onPress={() => zoom(scale * 2)}
          />
          <GlassIconButton icon="x" label={strings.capture.actions.close} onPress={onClose} />
        </View>
        <View
          style={styles.viewport}
          onLayout={({ nativeEvent: { layout } }) =>
            setSize({ width: layout.width, height: layout.height })
          }
        >
          {failed ? (
            <View style={styles.center}>
              <AppText style={styles.message}>{strings.capture.review.imageUnavailable}</AppText>
              <Button
                variant="secondary"
                label={strings.library.retry}
                onPress={() => {
                  setFailed(false);
                  setScale(1);
                  setLoading(true);
                }}
              />
            </View>
          ) : size.width > 0 && size.height > 0 ? (
            nativeZoom ? (
              <ScrollView
                ref={zoomRef}
                minimumZoomScale={1}
                maximumZoomScale={4}
                centerContent
                onScroll={({ nativeEvent }) => setScale(nativeEvent.zoomScale ?? 1)}
                scrollEventThrottle={80}
              >
                {photo}
              </ScrollView>
            ) : (
              <ScrollView horizontal nestedScrollEnabled>
                <ScrollView nestedScrollEnabled style={{ width: size.width * scale }}>
                  {photo}
                </ScrollView>
              </ScrollView>
            )
          ) : null}
          {loading && !failed ? (
            <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
              <AppText style={styles.message}>{strings.loading}</AppText>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: "#1C1A16" },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },
  title: { flex: 1, color: "#FFF", fontWeight: "700" },
  viewport: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  message: { color: "#FFF", backgroundColor: "#1C1A16", padding: 8 },
});
