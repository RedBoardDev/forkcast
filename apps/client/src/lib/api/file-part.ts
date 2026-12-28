import { File as ExpoFile } from "expo-file-system";

export interface NativeFormFilePart {
  readonly name: string;
  readonly type: string;
  readonly bytes: () => Promise<Uint8Array>;
}

const normalizeFileUri = (uri: string): string => (uri.includes("://") ? uri : `file://${uri}`);

/**
 * Expo SDK 58's global `fetch` rejects React Native `{ uri, type, name }` FormData descriptors
 * (`Unsupported FormDataPart implementation`). It accepts objects exposing `{ name, type, bytes() }`.
 */
export const createMultipartFilePart = async (file: {
  readonly uri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly blob?: Blob | undefined;
}): Promise<Blob | NativeFormFilePart> => {
  if (file.blob !== undefined) return file.blob;
  const uri = normalizeFileUri(file.uri);
  return {
    name: file.filename,
    type: file.mimeType,
    bytes: () => new ExpoFile(uri).bytes(),
  };
};
