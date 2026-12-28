import {
  type AssetVariant,
  type CaptureMetaInput,
  type CaptureSummary,
  type CoverAssetResponse,
  ERROR_CODES,
  type ErrorCode,
  putCapture,
  type RouteInput,
  uploadCoverAsset,
} from "@forkcast/core/contracts";
import { createMultipartFilePart, type NativeFormFilePart } from "./file-part";

/** Structural Zod 4 inference, so the client needs no direct `zod` dependency. */
type ZodType = { readonly _zod: { readonly input: unknown; readonly output: unknown } };
type ZodInput<S> = S extends { readonly _zod: { readonly input: infer I } } ? I : never;
type ZodOutput<S> = S extends { readonly _zod: { readonly output: infer O } } ? O : never;

/** `UNKNOWN` covers codes added by a newer server; `NETWORK` covers no response at all. */
type ApiErrorCode = ErrorCode | "UNKNOWN" | "NETWORK";

export type ApiError = Error & {
  readonly name: "ApiError";
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly requestId: string | null;
  readonly details: Record<string, unknown> | undefined;
};

type ApiErrorFields = Pick<ApiError, "code" | "status" | "requestId" | "details">;

export const createApiError = (message: string, fields: ApiErrorFields): ApiError =>
  Object.assign(new Error(message), { name: "ApiError" as const, ...fields });

export const isApiError = (value: unknown): value is ApiError =>
  value instanceof Error && value.name === "ApiError" && "code" in value;

const knownCodes: ReadonlySet<string> = new Set(Object.values(ERROR_CODES));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toErrorCode = (value: unknown): ApiErrorCode => {
  if (typeof value !== "string" || !knownCodes.has(value)) return "UNKNOWN";
  return value as ErrorCode;
};

/** Reads the error envelope leniently: an unknown code must not hide the error. */
const parseErrorEnvelope = (status: number, body: unknown): ApiError => {
  if (!isRecord(body)) {
    return createApiError(`HTTP ${status}`, {
      code: "UNKNOWN",
      status,
      requestId: null,
      details: undefined,
    });
  }
  return createApiError(typeof body.message === "string" ? body.message : `HTTP ${status}`, {
    code: toErrorCode(body.code),
    status,
    requestId: typeof body.requestId === "string" ? body.requestId : null,
    details: isRecord(body.details) ? body.details : undefined,
  });
};

type Field<R, K extends string, Mode extends "in" | "out"> = R extends {
  [P in K]: infer S extends ZodType;
}
  ? { [P in K]: Mode extends "in" ? ZodInput<S> : ZodOutput<S> }
  : { [P in K]?: never };

type RouteRequest<R extends RouteInput> = Field<R, "params", "out"> &
  Field<R, "query", "in"> &
  (R extends { transport: "multipart" }
    ? { formData: FormData; signal?: AbortSignal }
    : Field<R, "body", "in">);

type RouteResponse<R extends RouteInput> = ZodOutput<R["response"]>;

type HasRequiredInput<R extends RouteInput> = R extends
  | { params: ZodType }
  | { body: ZodType }
  | { transport: "multipart" }
  ? true
  : false;

type CallArgs<R extends RouteInput> =
  HasRequiredInput<R> extends true ? [request: RouteRequest<R>] : [request?: RouteRequest<R>];

interface UploadCaptureFile {
  readonly uri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly role?: string;
  /** Optional Blob/File used on web when uploading from browser memory. */
  readonly blob?: Blob;
}

interface UploadCoverFile {
  readonly uri: string;
  readonly mimeType: string;
  readonly name?: string;
  /** Optional Blob/File used on web when uploading from browser memory. */
  readonly blob?: Blob;
}

interface AuthenticatedAssetSource {
  readonly uri: string;
  readonly headers: Record<string, string>;
}

export interface ApiClientOptions {
  readonly baseUrl: string;
  readonly getToken?: () => string | null;
  readonly fetch?: typeof fetch;
}

export interface ApiClient {
  readonly baseUrl: string;
  call<R extends RouteInput>(route: R, ...args: CallArgs<R>): Promise<RouteResponse<R>>;
  uploadCapture(
    id: string,
    meta: CaptureMetaInput,
    files?: readonly UploadCaptureFile[],
    options?: { readonly signal?: AbortSignal },
  ): Promise<CaptureSummary>;
  uploadCover(file: UploadCoverFile): Promise<CoverAssetResponse>;
  assetImageSource(assetId: string, variant?: AssetVariant): AuthenticatedAssetSource;
}

const buildPath = (path: string, params: Record<string, unknown> | undefined): string =>
  path.replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) => {
    const value = params?.[name];
    if (value === undefined || value === null) throw new Error(`Missing path parameter ${name}`);
    return encodeURIComponent(String(value));
  });

const buildQuery = (query: Record<string, unknown> | undefined): string => {
  if (query === undefined) return "";
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) search.append(key, String(value));
  }
  const text = search.toString();
  return text === "" ? "" : `?${text}`;
};

export const normalizeBaseUrl = (url: string): string => url.trim().replace(/\/+$/, "");

const readJson = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const isExpectedStatus = (route: RouteInput, status: number): boolean => {
  const primary = route.status ?? 200;
  if (status === primary) return true;
  return route.altStatuses?.some((allowed) => allowed === status) ?? false;
};

declare global {
  interface FormData {
    append(name: string, value: NativeFormFilePart): void;
  }
}

const defaultCoverFilename = (mimeType: string): string => {
  switch (mimeType.toLowerCase().split(";")[0]?.trim()) {
    case "image/png":
      return "cover.png";
    case "image/webp":
      return "cover.webp";
    case "image/heic":
      return "cover.heic";
    case "image/heif":
      return "cover.heif";
    default:
      return "cover.jpg";
  }
};

export const createApiClient = (options: ApiClientOptions): ApiClient => {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const doFetch = options.fetch ?? fetch;

  const authHeaders = (isPublic: boolean): Record<string, string> => {
    if (isPublic) return {};
    const token = options.getToken?.() ?? null;
    return token !== null ? { Authorization: `Bearer ${token}` } : {};
  };

  const performFetch = async (url: string, init: RequestInit): Promise<Response> => {
    try {
      return await doFetch(url, init);
    } catch (cause) {
      throw createApiError(cause instanceof Error ? cause.message : "Network error", {
        code: "NETWORK",
        status: 0,
        requestId: null,
        details: undefined,
      });
    }
  };

  const call = async <R extends RouteInput>(
    route: R,
    ...args: CallArgs<R>
  ): Promise<RouteResponse<R>> => {
    const request: {
      params?: unknown;
      query?: unknown;
      body?: unknown;
      formData?: FormData;
      signal?: AbortSignal;
    } = args[0] ?? {};
    const params = isRecord(request.params) ? request.params : undefined;
    const query = isRecord(request.query) ? request.query : undefined;
    const url = `${baseUrl}${buildPath(route.path, params)}${buildQuery(query)}`;

    const headers: Record<string, string> = {
      Accept: "application/json",
      ...authHeaders(route.auth === "public"),
    };
    const hasBody = request.body !== undefined;
    if (hasBody) headers["Content-Type"] = "application/json";

    const response = await performFetch(url, {
      method: route.method,
      headers,
      ...(request.formData
        ? { body: request.formData }
        : hasBody
          ? { body: JSON.stringify(request.body) }
          : {}),
      ...(request.signal ? { signal: request.signal } : {}),
    });

    const body = response.status === 204 ? undefined : await readJson(response);
    if (!response.ok) throw parseErrorEnvelope(response.status, body);
    if (!isExpectedStatus(route, response.status)) {
      throw createApiError(`Unexpected HTTP ${response.status}`, {
        code: "UNKNOWN",
        status: response.status,
        requestId: null,
        details: undefined,
      });
    }
    // Responses are not re-validated: server enums stay open on the client.
    return body as RouteResponse<R>;
  };

  const uploadCapture = async (
    id: string,
    meta: CaptureMetaInput,
    files: readonly UploadCaptureFile[] = [],
    uploadOptions?: { readonly signal?: AbortSignal },
  ): Promise<CaptureSummary> => {
    const url = `${baseUrl}${buildPath(putCapture.path, { id })}`;
    const formData = new FormData();
    // Server expects the JSON metadata part named "meta" first, followed by ordered "file" parts.
    formData.append("meta", JSON.stringify(meta));

    for (const file of files) {
      const part = await createMultipartFilePart(file);
      if (part instanceof Blob) {
        formData.append("file", part, file.filename);
      } else {
        formData.append("file", part);
      }
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      ...authHeaders(false),
    };

    const response = await performFetch(url, {
      method: putCapture.method,
      headers,
      body: formData,
      ...(uploadOptions?.signal !== undefined ? { signal: uploadOptions.signal } : {}),
    });

    const body = await readJson(response);
    if (!response.ok) throw parseErrorEnvelope(response.status, body);
    if (!isExpectedStatus(putCapture, response.status)) {
      throw createApiError(`Unexpected HTTP ${response.status}`, {
        code: "UNKNOWN",
        status: response.status,
        requestId: null,
        details: undefined,
      });
    }

    const parsed = putCapture.response.safeParse(body);
    if (!parsed.success) {
      throw createApiError("Invalid capture response from server", {
        code: "UNKNOWN",
        status: response.status,
        requestId: null,
        details: { issues: parsed.error.issues },
      });
    }
    return parsed.data;
  };

  const uploadCover = async (file: UploadCoverFile): Promise<CoverAssetResponse> => {
    const url = `${baseUrl}${uploadCoverAsset.path}`;
    const filename =
      file.name !== undefined && file.name.trim() !== ""
        ? file.name.trim()
        : defaultCoverFilename(file.mimeType);
    const formData = new FormData();
    const part = await createMultipartFilePart({
      uri: file.uri,
      mimeType: file.mimeType,
      filename,
      blob: file.blob,
    });
    if (part instanceof Blob) {
      formData.append("file", part, filename);
    } else {
      formData.append("file", part);
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      ...authHeaders(false),
    };

    const response = await performFetch(url, {
      method: uploadCoverAsset.method,
      headers,
      body: formData,
    });

    const body = await readJson(response);
    if (!response.ok) throw parseErrorEnvelope(response.status, body);
    if (!isExpectedStatus(uploadCoverAsset, response.status)) {
      throw createApiError(`Unexpected HTTP ${response.status}`, {
        code: "UNKNOWN",
        status: response.status,
        requestId: null,
        details: undefined,
      });
    }

    const parsed = uploadCoverAsset.response.safeParse(body);
    if (!parsed.success) {
      throw createApiError("Invalid cover asset response from server", {
        code: "UNKNOWN",
        status: response.status,
        requestId: null,
        details: { issues: parsed.error.issues },
      });
    }
    return parsed.data;
  };

  const assetImageSource = (assetId: string, variant?: AssetVariant): AuthenticatedAssetSource => ({
    uri: `${baseUrl}/v1/assets/${encodeURIComponent(assetId)}${variant === undefined ? "" : `?variant=${variant}`}`,
    headers: authHeaders(false),
  });

  return { baseUrl, call, uploadCapture, uploadCover, assetImageSource };
};
