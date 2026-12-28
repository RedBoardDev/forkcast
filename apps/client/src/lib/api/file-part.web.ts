export interface NativeFormFilePart {
  readonly name: string;
  readonly type: string;
  readonly bytes: () => Promise<Uint8Array>;
}

/**
 * Browser FormData requires a real Blob/File; passing a plain JS object serializes as
 * "[object Object]". Resolve any blob:/data:/http: URI into a real Blob when `blob` is absent.
 */
export const createMultipartFilePart = async (
  file: {
    readonly uri: string;
    readonly mimeType: string;
    readonly filename: string;
    readonly blob?: Blob | undefined;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<Blob | NativeFormFilePart> => {
  if (file.blob !== undefined) return file.blob;
  const response = await fetchImpl(file.uri);
  if (!response.ok) {
    throw new Error(`Failed to read browser file URI (HTTP ${response.status})`);
  }
  const rawBlob = await response.blob();
  if (rawBlob.type !== "" || file.mimeType === "") {
    return rawBlob;
  }
  return new Blob([rawBlob], { type: file.mimeType });
};
