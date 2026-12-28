import { Image } from "expo-image";
import { useState } from "react";
import { Platform } from "react-native";
import { strings } from "../../lib/strings";

export const VideoPreview = ({ uri }: { uri: string }) => {
  const [failed, setFailed] = useState<string | null>(null);
  // iOS previews and trims in the system picker. Android's Glide can decode a local video frame.
  if (Platform.OS !== "android" || failed === uri) return null;
  return (
    <Image
      source={{ uri }}
      contentFit="contain"
      accessibilityLabel={strings.capture.media.videoPreview}
      style={{ width: "100%", height: 210, borderRadius: 14 }}
      onError={() => setFailed(uri)}
    />
  );
};
