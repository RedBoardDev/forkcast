import {
  type CaptureSummary,
  type CoverAssetResponse,
  commitCapture,
  getMeta,
  getRecipe,
  listRecipes,
  postPairingClaim,
} from "@forkcast/core/contracts";
import { createApiClient, isApiError } from "./client";
import { createMultipartFilePart } from "./file-part";
import { createMultipartFilePart as createWebMultipartFilePart } from "./file-part.web";

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const recordingFetch = (response: Response) => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return response.clone();
  };
  return { calls, fetchFn: fetchFn as typeof fetch };
};

const headersOf = (init: RequestInit | undefined): Record<string, string> => {
  const headers = init?.headers;
  return headers !== undefined && !Array.isArray(headers) && !(headers instanceof Headers)
    ? headers
    : {};
};

const sampleCaptureSummary: CaptureSummary = {
  id: "0195f7a2-5b6c-7000-8000-000000000001",
  inputKind: "audio",
  intent: "extract",
  status: "queued",
  runNo: 1,
  sourceKind: null,
  sourceUrl: null,
  titleHint: null,
  reasonCode: null,
  errorMessage: null,
  draftVersion: 0,
  committedRecipeId: null,
  supersedesId: null,
  createdAt: "2026-12-21T00:00:00.000Z",
  updatedAt: "2026-12-21T00:00:00.000Z",
};

describe("createApiClient", () => {
  it("sends the bearer token, path params and query", async () => {
    const { calls, fetchFn } = recordingFetch(jsonResponse(200, { items: [], nextCursor: null }));
    const api = createApiClient({
      baseUrl: "https://cook.test/",
      getToken: () => "fcd_abc",
      fetch: fetchFn,
    });

    await api.call(listRecipes, { query: { limit: 10, cursor: "c1", sort: "recent" } });
    await api.call(getRecipe, { params: { id: "a b" } });

    expect(calls[0]?.url).toBe("https://cook.test/v1/recipes?limit=10&cursor=c1&sort=recent");
    expect(headersOf(calls[0]?.init).Authorization).toBe("Bearer fcd_abc");
    expect(calls[1]?.url).toBe("https://cook.test/v1/recipes/a%20b");
  });

  it("omits the token on public routes and sends a JSON body", async () => {
    const { calls, fetchFn } = recordingFetch(jsonResponse(201, { deviceId: "d", token: "t" }));
    const api = createApiClient({
      baseUrl: "https://cook.test",
      getToken: () => "fcd_abc",
      fetch: fetchFn,
    });

    const result = await api.call(postPairingClaim, {
      body: { code: "ABCD", deviceName: "iPhone", platform: "ios" },
    });

    expect(result.token).toBe("t");
    expect(headersOf(calls[0]?.init).Authorization).toBeUndefined();
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({ code: "ABCD", deviceName: "iPhone", platform: "ios" }),
    );
  });

  it("accepts primary and alternate success statuses on multi-status routes", async () => {
    const payload = {
      recipeId: "0195f7a2-5b6c-7000-8000-000000000099",
      recipe: { id: "0195f7a2-5b6c-7000-8000-000000000099" },
    };
    const body = {
      draftVersion: 1,
      mode: "draft" as const,
      recipe: {
        title: "Tarte aux pommes",
        description: null,
        language: "fr",
        cuisine: null,
        servings: 4,
        servingsEstimated: false,
        yieldLabel: null,
        times: { prepMin: 15, cookMin: 35, totalMin: 50 },
        timesEstimated: false,
        groups: [],
        steps: [],
        source: { kind: null, url: null, author: null },
        origin: "captured" as const,
        imageAssetId: null,
      },
    };

    for (const status of [201, 200]) {
      const { fetchFn } = recordingFetch(jsonResponse(status, payload));
      const api = createApiClient({
        baseUrl: "https://cook.test",
        getToken: () => "fcd_abc",
        fetch: fetchFn,
      });

      const res = await api.call(commitCapture, {
        params: { id: sampleCaptureSummary.id },
        body,
      });
      expect(res.recipeId).toBe(payload.recipeId);
    }

    const { fetchFn: unexpectedFetch } = recordingFetch(jsonResponse(202, payload));
    const apiUnexpected = createApiClient({
      baseUrl: "https://cook.test",
      getToken: () => "fcd_abc",
      fetch: unexpectedFetch,
    });
    await expect(
      apiUnexpected.call(commitCapture, {
        params: { id: sampleCaptureSummary.id },
        body,
      }),
    ).rejects.toMatchObject({ code: "UNKNOWN", status: 202 });
  });

  it("uploads multipart captures with meta first, ordered file parts, and validates 202/200", async () => {
    for (const status of [202, 200]) {
      const { calls, fetchFn } = recordingFetch(jsonResponse(status, sampleCaptureSummary));
      const api = createApiClient({
        baseUrl: "https://cook.test",
        getToken: () => "fcd_token",
        fetch: fetchFn,
      });

      const result = await api.uploadCapture(
        sampleCaptureSummary.id,
        {
          v: 1,
          inputKind: "audio",
          intent: "extract",
          files: [{ ordinal: 0, role: "audio", mimeType: "audio/mp4", filename: "voice.m4a" }],
        },
        [
          {
            uri: "file:///doc/voice.m4a",
            mimeType: "audio/mp4",
            filename: "voice.m4a",
            role: "audio",
          },
        ],
      );

      expect(result).toEqual(sampleCaptureSummary);
      expect(calls[0]?.url).toBe(`https://cook.test/v1/captures/${sampleCaptureSummary.id}`);
      expect(calls[0]?.init?.method).toBe("PUT");
      expect(headersOf(calls[0]?.init).Authorization).toBe("Bearer fcd_token");
      expect(headersOf(calls[0]?.init)["Content-Type"]).toBeUndefined();
      const sentBody = calls[0]?.init?.body;
      expect(sentBody).toBeInstanceOf(FormData);
      if (sentBody instanceof FormData) {
        const keys = Array.from(sentBody.keys());
        expect(keys).toEqual(["meta", "file"]);
      }
    }

    const { fetchFn: errFetch } = recordingFetch(
      jsonResponse(413, {
        code: "CAPTURE_TOO_LARGE",
        message: "Too large",
        requestId: "req-413",
      }),
    );
    const apiErr = createApiClient({
      baseUrl: "https://cook.test",
      getToken: () => "fcd_token",
      fetch: errFetch,
    });
    await expect(
      apiErr.uploadCapture(sampleCaptureSummary.id, {
        v: 1,
        inputKind: "text",
        text: "Hello",
      }),
    ).rejects.toMatchObject({ code: "CAPTURE_TOO_LARGE", status: 413, requestId: "req-413" });
  });

  it("uploads multipart cover assets with bearer token and validates CoverAssetResponse", async () => {
    const sampleCover: CoverAssetResponse = {
      id: "0195f7a2-5b6c-7000-8000-000000000111",
      width: 1200,
      height: 900,
      thumbhash: "1QcSHQRnh493V4dIh4eXh1h4kJUI",
      mimeType: "image/webp",
      bytes: 124_500,
    };
    const { calls, fetchFn } = recordingFetch(jsonResponse(201, sampleCover));
    const api = createApiClient({
      baseUrl: "https://cook.test/",
      getToken: () => "fcd_cover",
      fetch: fetchFn,
    });

    const result = await api.uploadCover({
      uri: "file:///tmp/dish.jpg",
      mimeType: "image/jpeg",
      name: "dish.jpg",
    });

    expect(result).toEqual(sampleCover);
    expect(calls[0]?.url).toBe("https://cook.test/v1/assets/cover");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(headersOf(calls[0]?.init).Authorization).toBe("Bearer fcd_cover");
    expect(headersOf(calls[0]?.init)["Content-Type"]).toBeUndefined();
    const sentBody = calls[0]?.init?.body;
    expect(sentBody).toBeInstanceOf(FormData);
    if (sentBody instanceof FormData) {
      expect(Array.from(sentBody.keys())).toEqual(["file"]);
    }

    const { fetchFn: badPayloadFetch } = recordingFetch(jsonResponse(201, { id: "not-a-uuid" }));
    const apiBad = createApiClient({
      baseUrl: "https://cook.test",
      getToken: () => "fcd_cover",
      fetch: badPayloadFetch,
    });
    await expect(
      apiBad.uploadCover({ uri: "file:///tmp/dish.png", mimeType: "image/png" }),
    ).rejects.toMatchObject({ code: "UNKNOWN", status: 201 });

    const { fetchFn: errFetch } = recordingFetch(
      jsonResponse(422, {
        code: "UNSUPPORTED_FILE",
        message: "Unsupported cover image",
        requestId: "req-422",
      }),
    );
    const apiErr = createApiClient({
      baseUrl: "https://cook.test",
      getToken: () => "fcd_cover",
      fetch: errFetch,
    });
    await expect(
      apiErr.uploadCover({ uri: "file:///tmp/dish.bmp", mimeType: "image/bmp" }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_FILE", status: 422, requestId: "req-422" });
  });

  it("builds authenticated assetImageSource objects for expo-image", () => {
    const api = createApiClient({
      baseUrl: "https://cook.test/",
      getToken: () => "fcd_xyz",
    });

    expect(api.assetImageSource("asset-1")).toEqual({
      uri: "https://cook.test/v1/assets/asset-1",
      headers: { Authorization: "Bearer fcd_xyz" },
    });
    expect(api.assetImageSource("asset-1", "thumb")).toEqual({
      uri: "https://cook.test/v1/assets/asset-1?variant=thumb",
      headers: { Authorization: "Bearer fcd_xyz" },
    });
    expect(api.assetImageSource("asset 2", "card")).toEqual({
      uri: "https://cook.test/v1/assets/asset%202?variant=card",
      headers: { Authorization: "Bearer fcd_xyz" },
    });

    const anonApi = createApiClient({
      baseUrl: "https://cook.test",
      getToken: () => null,
    });
    expect(anonApi.assetImageSource("asset-1", "card")).toEqual({
      uri: "https://cook.test/v1/assets/asset-1?variant=card",
      headers: {},
    });
  });

  it("parses the error envelope into a typed error", async () => {
    const { fetchFn } = recordingFetch(
      jsonResponse(422, {
        code: "PAIRING_CODE_INVALID",
        message: "Invalid code",
        requestId: "req-1",
      }),
    );
    const api = createApiClient({ baseUrl: "https://cook.test", fetch: fetchFn });

    const error = await api.call(getMeta).catch((e: unknown) => e);

    expect(isApiError(error)).toBe(true);
    expect(error).toMatchObject({
      code: "PAIRING_CODE_INVALID",
      status: 422,
      requestId: "req-1",
      message: "Invalid code",
    });
  });

  it("maps an unknown error code to UNKNOWN and a network failure to NETWORK", async () => {
    const unknown = createApiClient({
      baseUrl: "https://cook.test",
      fetch: recordingFetch(jsonResponse(500, { code: "NEW_CODE", message: "x", requestId: "r" }))
        .fetchFn,
    });
    await expect(unknown.call(getMeta)).rejects.toMatchObject({ code: "UNKNOWN", status: 500 });

    const offline = createApiClient({
      baseUrl: "https://cook.test",
      fetch: (async () => {
        throw new TypeError("Network request failed");
      }) as typeof fetch,
    });
    await expect(offline.call(getMeta)).rejects.toMatchObject({ code: "NETWORK", status: 0 });
  });

  it("builds Expo 58 { name, type, bytes } FormData parts (NOT { uri }) in createMultipartFilePart, uploadCapture, and uploadCover", async () => {
    // Direct unit check for native file descriptors
    const nativePart = await createMultipartFilePart({
      uri: "file:///doc/voice.m4a",
      mimeType: "audio/mp4",
      filename: "voice.m4a",
    });
    expect(nativePart instanceof Blob).toBe(false);
    expect(nativePart).toMatchObject({ name: "voice.m4a", type: "audio/mp4" });
    expect("bytes" in nativePart && typeof nativePart.bytes === "function").toBe(true);
    expect("uri" in nativePart).toBe(false);

    // Bare POSIX paths without file:// scheme also produce { name, type, bytes } without uri
    const barePathPart = await createMultipartFilePart({
      uri: "/var/mobile/photo.jpg",
      mimeType: "image/jpeg",
      filename: "photo.jpg",
    });
    expect(barePathPart instanceof Blob).toBe(false);
    expect(barePathPart).toMatchObject({ name: "photo.jpg", type: "image/jpeg" });
    expect("bytes" in barePathPart && typeof barePathPart.bytes === "function").toBe(true);
    expect("uri" in barePathPart).toBe(false);

    // Explicit Blob passthrough for web memory files
    const webBlob = new Blob(["hello"], { type: "image/png" });
    expect(
      await createMultipartFilePart({
        uri: "blob:http://localhost/1",
        mimeType: "image/png",
        filename: "dish.png",
        blob: webBlob,
      }),
    ).toBe(webBlob);

    // Spy on FormData.prototype.append to inspect the exact part appended by uploadCapture and uploadCover
    const appended: { readonly name: string; readonly value: unknown }[] = [];
    const appendSpy = jest.spyOn(FormData.prototype, "append").mockImplementation(function (
      this: FormData,
      name: string,
      value: unknown,
    ) {
      appended.push({ name, value });
    });

    try {
      const { fetchFn: captureFetch } = recordingFetch(jsonResponse(202, sampleCaptureSummary));
      const captureApi = createApiClient({
        baseUrl: "https://cook.test",
        getToken: () => "fcd_token",
        fetch: captureFetch,
      });

      await captureApi.uploadCapture(
        sampleCaptureSummary.id,
        {
          v: 1,
          inputKind: "image",
          intent: "extract",
          files: [{ ordinal: 0, role: "image", mimeType: "image/jpeg", filename: "page-1.jpg" }],
        },
        [
          {
            uri: "file:///doc/page-1.jpg",
            mimeType: "image/jpeg",
            filename: "page-1.jpg",
            role: "image",
          },
        ],
      );

      expect(appended[0]?.name).toBe("meta");
      expect(appended[1]?.name).toBe("file");
      const captureFilePart = appended[1]?.value;
      expect(typeof captureFilePart).toBe("object");
      expect(captureFilePart).toMatchObject({ name: "page-1.jpg", type: "image/jpeg" });
      expect(
        captureFilePart !== null &&
          typeof captureFilePart === "object" &&
          "bytes" in captureFilePart &&
          typeof captureFilePart.bytes === "function",
      ).toBe(true);
      expect(
        captureFilePart !== null && typeof captureFilePart === "object" && "uri" in captureFilePart,
      ).toBe(false);

      appended.length = 0;

      const sampleCover: CoverAssetResponse = {
        id: "0195f7a2-5b6c-7000-8000-000000000112",
        width: 1200,
        height: 900,
        thumbhash: "1QcSHQRnh493V4dIh4eXh1h4kJUI",
        mimeType: "image/webp",
        bytes: 80_000,
      };
      const { fetchFn: coverFetch } = recordingFetch(jsonResponse(201, sampleCover));
      const coverApi = createApiClient({
        baseUrl: "https://cook.test",
        getToken: () => "fcd_token",
        fetch: coverFetch,
      });

      await coverApi.uploadCover({
        uri: "file:///tmp/cover.heic",
        mimeType: "image/heic",
        name: "cover.heic",
      });

      expect(appended).toHaveLength(1);
      expect(appended[0]?.name).toBe("file");
      const coverFilePart = appended[0]?.value;
      expect(coverFilePart).toMatchObject({ name: "cover.heic", type: "image/heic" });
      expect(
        coverFilePart !== null &&
          typeof coverFilePart === "object" &&
          "bytes" in coverFilePart &&
          typeof coverFilePart.bytes === "function",
      ).toBe(true);
      expect(
        coverFilePart !== null && typeof coverFilePart === "object" && "uri" in coverFilePart,
      ).toBe(false);
    } finally {
      appendSpy.mockRestore();
    }
  });

  it("resolves browser URIs into real Blobs in file-part.web so FormData never sends [object Object]", async () => {
    const fakeFetch = (async () =>
      new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      })) as typeof fetch;

    const resolved = await createWebMultipartFilePart(
      {
        uri: "blob:https://cook.test/photo-1",
        mimeType: "image/jpeg",
        filename: "photo-1.jpg",
      },
      fakeFetch,
    );

    expect(resolved instanceof Blob).toBe(true);
    if (resolved instanceof Blob) {
      expect(resolved.type).toBe("image/jpeg");
      expect(resolved.size).toBe(4);
    }

    const existingBlob = new Blob(["abc"], { type: "audio/mp4" });
    const passthrough = await createWebMultipartFilePart(
      {
        uri: "blob:https://cook.test/voice-1",
        mimeType: "audio/mp4",
        filename: "voice.m4a",
        blob: existingBlob,
      },
      fakeFetch,
    );
    expect(passthrough).toBe(existingBlob);
  });
});
