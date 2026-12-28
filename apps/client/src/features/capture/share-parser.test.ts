import type { ShareIntent } from "expo-share-intent";
import {
  captureAddress,
  extractHttpUrl,
  nativeShareNonce,
  parseInlineShareUrl,
  parseSafariJsonLd,
  parseSharePayload,
} from "./share-parser";

describe("parseSafariJsonLd", () => {
  it("parses JSON-LD array strings emitted by preprocessorInjectJS", () => {
    const raw = JSON.stringify([
      '{"@type":"Recipe","name":"Quiche"}',
      '{"@type":"BreadcrumbList"}',
    ]);
    expect(parseSafariJsonLd(raw)).toEqual([
      '{"@type":"Recipe","name":"Quiche"}',
      '{"@type":"BreadcrumbList"}',
    ]);
  });

  it("handles empty or legacy non-array values safely", () => {
    expect(parseSafariJsonLd(undefined)).toEqual([]);
    expect(parseSafariJsonLd("   ")).toEqual([]);
    expect(parseSafariJsonLd('{"@type":"Recipe"}')).toEqual(['{"@type":"Recipe"}']);
  });
});

describe("parseSharePayload", () => {
  it("parses Safari weburl with __url, __selection and __jsonld into url capture", () => {
    const intent: ShareIntent = {
      type: "weburl",
      webUrl: "https://example.com/tarte",
      text: "https://example.com/tarte",
      files: null,
      meta: {
        title: "Tarte aux pommes",
        __url: "https://example.com/tarte",
        __selection: "3 pommes, 1 pâte brisée",
        __jsonld: JSON.stringify(['{"@type":"Recipe","name":"Tarte"}']),
      },
    };

    const parsed = parseSharePayload(intent);
    expect(parsed).not.toBeNull();
    expect(parsed?.meta).toMatchObject({
      v: 1,
      inputKind: "url",
      intent: "extract",
      url: "https://example.com/tarte",
      page: {
        title: "Tarte aux pommes",
        canonicalUrl: "https://example.com/tarte",
        jsonLd: ['{"@type":"Recipe","name":"Tarte"}'],
        mainText: "3 pommes, 1 pâte brisée",
      },
    });
    expect(parsed?.files).toEqual([]);
    expect(parsed?.handoffId).toMatch(/^share-[0-9a-f]{16}$/);
  });

  it("preserves exact media attachment order for shared images", () => {
    const intent: ShareIntent = {
      type: "media",
      webUrl: null,
      text: null,
      files: [
        {
          fileName: "page-1.jpg",
          mimeType: "image/jpeg",
          path: "/tmp/page-1.jpg",
          size: 100,
          width: 800,
          height: 600,
          duration: null,
        },
        {
          fileName: "page-2.png",
          mimeType: "image/png",
          path: "/tmp/page-2.png",
          size: 120,
          width: 800,
          height: 600,
          duration: null,
        },
      ],
    };

    const parsed = parseSharePayload(intent);
    expect(parsed?.meta.inputKind).toBe("image");
    expect(parsed?.files.map((f) => f.filename)).toEqual(["page-1.jpg", "page-2.png"]);
    expect(parsed?.meta.files?.map((f) => f.ordinal)).toEqual([0, 1]);
  });

  it("returns null for empty share payloads", () => {
    expect(parseSharePayload({ type: null, webUrl: null, text: "   ", files: null })).toBeNull();
  });

  it("maps Safari allow-listed __description / og:description and __author into meta.page (P0-06)", () => {
    const intent: ShareIntent = {
      type: "weburl",
      webUrl: "https://www.instagram.com/reel/ABC/",
      text: "https://www.instagram.com/reel/ABC/",
      files: null,
      meta: {
        __title: "Pâtes au citron",
        __url: "https://www.instagram.com/reel/ABC/",
        __description: "250 g pâtes, 2 citrons bio, 60 g parmesan, huile d'olive.",
        __author: "Chef Camille",
      },
    };

    const parsed = parseSharePayload(intent);
    expect(parsed?.meta.page).toMatchObject({
      title: "Pâtes au citron",
      description: "250 g pâtes, 2 citrons bio, 60 g parmesan, huile d'olive.",
      author: "Chef Camille",
      canonicalUrl: "https://www.instagram.com/reel/ABC/",
    });
  });

  it("strips trailing sentence punctuation from URLs and does not duplicate root URLs into meta.note", () => {
    expect(extractHttpUrl("Regarde https://example.com/recette.")).toBe(
      "https://example.com/recette",
    );
    expect(extractHttpUrl("Voir (https://example.com/recette?id=1), super!")).toBe(
      "https://example.com/recette?id=1",
    );
    expect(extractHttpUrl("https://en.wikipedia.org/wiki/Tarte_(pastry)")).toBe(
      "https://en.wikipedia.org/wiki/Tarte_(pastry)",
    );

    const bareRootShare = parseSharePayload({
      type: "weburl",
      webUrl: "https://example.com",
      text: "https://example.com/",
      files: null,
    });
    expect(bareRootShare?.meta.url).toBe("https://example.com/");
    expect(bareRootShare?.meta.note).toBeUndefined();
  });

  it("gives distinct share deliveries fresh handoffIds so repeating a share later is not swallowed (P0-07)", () => {
    const intent: ShareIntent = {
      type: "weburl",
      webUrl: "https://example.com/quiche",
      text: "https://example.com/quiche",
      files: null,
    };

    const first = parseSharePayload(intent, { deliveryNonce: "delivery-1" });
    const second = parseSharePayload(intent, { deliveryNonce: "delivery-2" });
    expect(first?.handoffId).not.toBe(second?.handoffId);

    const window1 = parseSharePayload(intent, { nowMs: 1_000 });
    const window2 = parseSharePayload(intent, { nowMs: 10_000 });
    expect(window1?.handoffId).not.toBe(window2?.handoffId);
  });
});

describe("parseInlineShareUrl", () => {
  it("parses an Instagram Reel inline-share deep link with nonce and feeds parseSharePayload", () => {
    const deepLink =
      "forkcast://inline-share?type=weburl&nonce=n-123&url=" +
      encodeURIComponent("https://www.instagram.com/reel/Cxyz123/?igsh=abc");
    const parsed = parseInlineShareUrl(deepLink);
    expect(parsed).not.toBeNull();
    expect(parsed?.nonce).toBe("n-123");
    expect(parsed?.intent.webUrl).toBe("https://www.instagram.com/reel/Cxyz123/?igsh=abc");

    const payload = parsed
      ? parseSharePayload(parsed.intent, { deliveryNonce: parsed.nonce })
      : null;
    expect(payload?.meta).toMatchObject({
      v: 1,
      inputKind: "url",
      url: "https://www.instagram.com/reel/Cxyz123/?igsh=abc",
    });
  });

  it("parses inline-share weburl with JSON metadata and text shares", () => {
    const meta = JSON.stringify({
      __title: "Gnocchis maison",
      __description: "500g pommes de terre, 150g farine",
    });
    const webLink =
      `forkcast://inline-share?type=weburl&nonce=m-1&url=${encodeURIComponent("https://example.com/gnocchi")}` +
      `&meta=${encodeURIComponent(meta)}`;
    const parsedWeb = parseInlineShareUrl(webLink);
    expect(parsedWeb?.intent.meta).toMatchObject({
      __title: "Gnocchis maison",
      __description: "500g pommes de terre, 150g farine",
    });

    const textLink =
      "forkcast://inline-share?type=text&nonce=t-1&text=" +
      encodeURIComponent("200g pâtes, 2 oeufs, parmesan");
    const parsedText = parseInlineShareUrl(textLink);
    expect(parsedText?.intent).toMatchObject({
      type: "text",
      webUrl: null,
      text: "200g pâtes, 2 oeufs, parmesan",
    });
  });

  it("rejects non-forkcast schemes, unsupported types, and invalid URLs", () => {
    expect(
      parseInlineShareUrl("https://example.com/inline-share?type=weburl&url=https://a.com"),
    ).toBeNull();
    expect(parseInlineShareUrl("forkcast://pair?server=http://1.2.3.4&code=ABC")).toBeNull();
    expect(
      parseInlineShareUrl("forkcast://inline-share?type=weburl&url=javascript:alert(1)"),
    ).toBeNull();
    expect(parseInlineShareUrl("forkcast://inline-share?type=text&text=%20%20")).toBeNull();
  });
});

it("preserves literal plus signs from Swift URLComponents and encoded spaces", () => {
  const parsed = parseInlineShareUrl(
    "forkcast://inline-share?type=text&text=2+2%20citrons%20%2B%20ail",
  );
  expect(parsed?.intent.text).toBe("2+2 citrons + ail");
  const shared = parseInlineShareUrl(
    "forkcast://inline-share?type=weburl&url=https%3A%2F%2Fexample.com%2Frecipe%3Fq%3Da+b",
  );
  expect(shared?.intent.webUrl).toBe("https://example.com/recipe?q=a+b");
});

it("distinguishes fresh extension deliveries from foreground replays", () => {
  const link = "forkcast://dataUrl=forkcastShareKey?nonce=abc#weburl";
  expect(nativeShareNonce(link, 1)).toBe(nativeShareNonce(link, 12000));
  expect(nativeShareNonce(link, 1)).not.toBe(nativeShareNonce(link.replace("abc", "def"), 1));
  expect(nativeShareNonce(null, 1)).toBe(nativeShareNonce(null, 100));
  expect(nativeShareNonce(null, 1)).not.toBe(nativeShareNonce(null, 8200));
});

it("keeps recipe objects from Safari and strips surrounding French quotation marks", () => {
  expect(parseSafariJsonLd('[{"@type":"Recipe"}]')).toEqual(['{"@type":"Recipe"}']);
  expect(extractHttpUrl("«https://example.com/r»")).toBe("https://example.com/r");
});

it("validates a pasted recipe link before capture without accepting partial or overlong addresses", () => {
  expect(captureAddress("https:example.com")).toBeNull();
  expect(captureAddress(`https://example.com/${"x".repeat(2050)}`)).toBeNull();
  expect(captureAddress("https://user:pass@example.com/")).toBeNull();
  expect(captureAddress("À voir https://example.com/tarte.")).toBe("https://example.com/tarte");
});
