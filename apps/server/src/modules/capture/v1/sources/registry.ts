import type { CaptureInputKind } from "@forkcast/core/contracts";
import { imageSource } from "./image/acquire";
import { instagramSource } from "./instagram/acquire";
import type { UrlSource } from "./page";
import { socialSource } from "./social/acquire";
import { textSource } from "./text/acquire";
import { videoSource } from "./video/acquire";
import { voiceSource } from "./voice/acquire";
import { webSource } from "./web/acquire";

const urlSources: readonly UrlSource[] = [instagramSource, socialSource, webSource];

// The wire kind identifies a part. Prompt generation is controlled by intent, independently of uploads.
export const sources = {
  text: textSource,
  prompt: textSource,
  url: urlSources,
  audio: voiceSource,
  image: imageSource,
  video: videoSource,
} satisfies Record<CaptureInputKind, unknown>;
