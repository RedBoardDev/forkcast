import type { AppDeps } from "../../../../app/deps";
import type { CaptureJobContext, CaptureJobPayload } from "../../../../infra/adapters/queue/port";
import { matchIngredientLines } from "../../../catalog/exposed";
import { acquireCapture } from "./acquire";
import { convertCapture } from "./convert";
import { imageBuffers, videoDecoder } from "./media";
import { attemptState, checkCurrent, claimCapture } from "./persistence/attempt";
import { loadEvidence, saveEvidence } from "./persistence/evidence";
import { frameWriter, setVideoExpiry } from "./persistence/frames";
import { photoProcessor } from "./persistence/photo";
import { recipeModel } from "./providers/recipe";
import { speechReader } from "./providers/speech";
import { runAttempt } from "./run-attempt";

export { markCaptureDeadLetter } from "./persistence/attempt";

export const processCaptureRun = async (
  deps: AppDeps,
  payload: CaptureJobPayload,
  jobContext?: CaptureJobContext,
): Promise<void> => {
  const { db, storage } = deps;
  const signal = jobContext?.signal;
  signal?.throwIfAborted();
  const capture = await claimCapture(db, payload);
  if (!capture) return;

  const { id, runNo, attemptToken, sourceUrlNorm, localeHint } = capture;
  const fence = { id, runNo, attemptToken, signal };
  const requireCurrent = () => checkCurrent(db, fence);
  const isFinalAttempt = jobContext?.isFinalAttempt ?? true;
  const maxFileBytes = deps.config.maxUploadMb * 1024 * 1024;
  const images = imageBuffers(storage);
  const attempt = { signal, checkCurrent: requireCurrent };
  const speech = speechReader(deps, attempt, storage, localeHint);

  await runAttempt(
    { sourceUrlNorm, allowDuplicate: payload.allowDuplicate ?? false, signal, isFinalAttempt },
    attemptState(db, fence),
    {
      acquire: async () =>
        acquireCapture({ ...capture, isFinalAttempt, signal }, await loadEvidence(db, id), {
          checkCurrent: requireCurrent,
          page: deps.pageFetcher,
          voice: { transcribeRecording: speech.transcribeRecording },
          video: {
            ...videoDecoder(storage, deps.videoProcessor, requireCurrent, signal),
            setExpiry: (row, expiry) => setVideoExpiry(db, fence, row, expiry),
            transcribeTrack: speech.transcribeTrack,
          },
          image: photoProcessor(
            { db, storage, imageProcessor: deps.imageProcessor, maxFileBytes },
            fence,
            images.remember,
          ),
          saveEvidence: (rows, hint) => saveEvidence(db, fence, rows, hint),
          saveFrames: frameWriter(db, storage, maxFileBytes, fence, images.remember),
        }),
      convert: async (acquired) =>
        convertCapture(capture, await loadEvidence(db, id), acquired, {
          loadImage: images.load,
          model: recipeModel(deps.ai, attempt),
          matchLines: (input) => matchIngredientLines(db, input),
        }),
    },
  );
};
