import { scanFridge } from "@forkcast/core/contracts";
import { File } from "expo-file-system";
import type { ApiClient } from "../../lib/api/client";
import { isApiError } from "../../lib/api/client";
import { createMultipartFilePart } from "../../lib/api/file-part";
import { prepareImageForUpload } from "../capture/image-transcode";
import type { PickedMediaPage } from "../capture/media-capture";

export const scanPhoto = async (api: ApiClient, photo: PickedMediaPage, signal: AbortSignal) => {
  const prepared = await prepareImageForUpload(photo, { maxEdgePx: 1600, compress: 0.84 });
  try {
    const filename = `fridge.${prepared.mimeType === "image/jpeg" ? "jpg" : prepared.mimeType.slice(6)}`;
    const file = await createMultipartFilePart({ ...prepared, filename });
    const formData = new FormData();
    if (file instanceof Blob) formData.append("file", file, filename);
    else formData.append("file", file);
    if (signal.aborted) throw new Error("Cancelled");
    return scanFridge.response.parse(await api.call(scanFridge, { formData, signal }));
  } finally {
    if (prepared.transcoded && prepared.uri !== photo.uri) {
      try {
        const temp = new File(prepared.uri);
        if (temp.exists) temp.delete();
      } catch {}
    }
  }
};
export const photoError = (error: unknown) => {
  if (isApiError(error)) {
    if (error.status === 413)
      return "Cette photo est trop volumineuse. Essayez une image plus petite.";
    if (error.status === 422) return "Impossible de lire la photo. Essayez un fichier JPG ou PNG.";
    if (error.status === 429) return "Trop de demandes. Réessayez dans un instant.";
    if (error.code === "NETWORK") return "Connexion interrompue. Vérifiez le réseau et réessayez.";
  }
  return "L’analyse est indisponible. Réessayez ou ajoutez vos aliments à la main.";
};
