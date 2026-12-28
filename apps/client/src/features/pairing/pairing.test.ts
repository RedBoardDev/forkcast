import { deleteDeviceSelf } from "@forkcast/core/contracts";
import { createApiClient, createApiError } from "../../lib/api/client";
import { strings } from "../../lib/strings";
import {
  hostOf,
  manualPairingTarget,
  pairingErrorMessage,
  parsePairingUrl,
  resolvePairingTarget,
  toPlatform,
  unpairDevice,
} from "./pairing";

describe("unpairDevice", () => {
  const baseUrl = "https://cook.test";
  const unpairWith = (response: Response) => {
    const fetch = jest.fn(async () => response);
    const api = createApiClient({ baseUrl, fetch: fetch as typeof globalThis.fetch });
    const signOut = jest.fn(async () => undefined);
    return { result: unpairDevice({ api, signOut }), fetch, signOut };
  };

  it("revokes only this device before clearing its session", async () => {
    const { result, fetch, signOut } = unpairWith(new Response(null, { status: 204 }));
    expect(signOut).not.toHaveBeenCalled();
    await result;
    expect(fetch).toHaveBeenCalledWith(
      baseUrl + deleteDeviceSelf.path,
      expect.objectContaining({ method: deleteDeviceSelf.method }),
    );
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("allows an already revoked device to return to pairing", async () => {
    const response = new Response(JSON.stringify({ code: "UNAUTHENTICATED" }), { status: 401 });
    const { result, signOut } = unpairWith(response);
    await result;
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 503])("retains the session on an unexpected HTTP %i", async (status) => {
    const { result, signOut } = unpairWith(new Response(null, { status }));
    await expect(result).rejects.toMatchObject({ status });
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("resolvePairingTarget", () => {
  const link = "forkcast://pair?server=http%3A%2F%2F192.168.1.2%3A8090&code=TEST2345";
  const expected = { server: "http://192.168.1.2:8090", code: "TEST2345" };

  it("accepts the link pasted into the code or server field", () => {
    expect(resolvePairingTarget({ link: "", server: "", code: link })).toEqual(expected);
    expect(resolvePairingTarget({ link: "", server: link, code: "" })).toEqual(expected);
  });

  it("falls back to the manual fields, and rejects a bad link", () => {
    expect(resolvePairingTarget({ link: "", server: "cook.example.org", code: "AB12" })).toEqual({
      server: "https://cook.example.org",
      code: "AB12",
    });
    expect(resolvePairingTarget({ link: "nope", server: "", code: "" })).toBeNull();
  });
});

describe("parsePairingUrl", () => {
  it("reads server and code", () => {
    expect(
      parsePairingUrl(" forkcast://pair?server=https%3A%2F%2Fcook.example.org%2F&code=ABCD2345 "),
    ).toEqual({
      server: "https://cook.example.org",
      code: "ABCD2345",
    });
    expect(parsePairingUrl("forkcast://pair?server=http://10.0.0.2:3000&code=X")).toEqual({
      server: "http://10.0.0.2:3000",
      code: "X",
    });
  });

  it("rejects other links, a missing code or a non-HTTP server", () => {
    expect(parsePairingUrl("https://cook.example.org/pair?code=A")).toBeNull();
    expect(parsePairingUrl("forkcast://pair?server=https://cook.example.org")).toBeNull();
    expect(parsePairingUrl("forkcast://pair?server=ftp://x&code=A")).toBeNull();
    expect(parsePairingUrl("forkcast://recipe?server=https://x.org&code=A")).toBeNull();
  });
});

describe("manualPairingTarget", () => {
  it("adds https to a bare host and trims", () => {
    expect(manualPairingTarget(" cook.example.org/ ", " AB12 ")).toEqual({
      server: "https://cook.example.org",
      code: "AB12",
    });
  });

  it("needs both fields", () => {
    expect(manualPairingTarget("", "A")).toBeNull();
    expect(manualPairingTarget("cook.example.org", " ")).toBeNull();
  });
});

describe("pairing helpers", () => {
  it("shows the host and maps the platform", () => {
    expect(hostOf("https://cook.example.org:8443")).toBe("cook.example.org:8443");
    expect(toPlatform("ios")).toBe("ios");
    expect(toPlatform("windows")).toBe("other");
  });

  it("maps error codes to French messages", () => {
    const error = (code: "PAIRING_CODE_INVALID" | "NETWORK" | "UNKNOWN") =>
      createApiError("x", { code, status: 422, requestId: null, details: undefined });
    expect(pairingErrorMessage(error("PAIRING_CODE_INVALID"))).toBe(
      strings.errors.PAIRING_CODE_INVALID,
    );
    expect(pairingErrorMessage(error("NETWORK"))).toBe(strings.errors.NETWORK);
    expect(pairingErrorMessage(error("UNKNOWN"))).toBe(strings.errors.generic);
    expect(pairingErrorMessage(new Error("boom"))).toBe(strings.errors.generic);
  });
});
