import { strings } from "../../lib/strings";
export const VideoPreview = ({ uri }: { uri: string }) => (
  <video
    aria-label={strings.capture.media.videoPreview}
    muted
    controls
    playsInline
    src={uri}
    preload="metadata"
    style={{ width: "100%", maxHeight: 280, borderRadius: 12 }}
  />
);
