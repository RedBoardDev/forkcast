import { describe, expect, it } from "vitest";
import {
  detectSourceKind,
  isInstagramUrl,
  isSocialHost,
  normalizeCaptureUrl,
} from "./url-identity";

describe("url-identity", () => {
  it("strips tracking parameters, fragments, and trailing slashes on web URLs", () => {
    expect(
      normalizeCaptureUrl(
        "https://Example.COM/recipes/tarte-aux-pommes/?utm_source=ig&fbclid=abc&page=2#steps",
      ),
    ).toBe("https://example.com/recipes/tarte-aux-pommes?page=2");
  });

  it("canonicalizes Instagram reels, posts, and user-scoped reel links to /p/{code}", () => {
    expect(
      normalizeCaptureUrl("https://www.instagram.com/reel/Cx12345AbCd/?igsh=xyz&utm_source=ig"),
    ).toBe("https://instagram.com/p/Cx12345AbCd");
    expect(normalizeCaptureUrl("https://m.instagram.com/chef_demo/reel/Cx12345AbCd/")).toBe(
      "https://instagram.com/p/Cx12345AbCd",
    );
    expect(normalizeCaptureUrl("https://instagram.com/p/Cx12345AbCd/?igshid=foo")).toBe(
      "https://instagram.com/p/Cx12345AbCd",
    );
  });

  it("canonicalizes YouTube watch, youtu.be, and shorts links identically", () => {
    expect(normalizeCaptureUrl("https://youtu.be/dQw4w9WgXcQ?si=tracker123")).toBe(
      "https://youtube.com/watch?v=dQw4w9WgXcQ",
    );
    expect(normalizeCaptureUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share")).toBe(
      "https://youtube.com/watch?v=dQw4w9WgXcQ",
    );
    expect(
      normalizeCaptureUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ&ab_channel=Chef&utm_medium=x"),
    ).toBe("https://youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("preserves TikTok video IDs and strips tracking query params", () => {
    expect(
      normalizeCaptureUrl(
        "https://www.tiktok.com/@ChefDemo/video/7345678901234567890?is_from_webapp=1&sender_device=pc",
      ),
    ).toBe("https://tiktok.com/@chefdemo/video/7345678901234567890");
  });

  it("rejects non-http schemes and classifies social vs web hosts", () => {
    expect(isInstagramUrl("https://m.instagr.am/reel/12345")).toBe(true);
    expect(isInstagramUrl("https://instagram.com.blog.test/reel/12345")).toBe(false);
    expect(isInstagramUrl("https://www.facebook.com/reel/12345")).toBe(false);
    expect(normalizeCaptureUrl("file:///etc/passwd")).toBeNull();
    expect(normalizeCaptureUrl("javascript:alert(1)")).toBeNull();
    expect(isSocialHost("https://www.instagram.com/p/Cx12345/")).toBe(true);
    expect(isSocialHost("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
    expect(isSocialHost("https://marmiton.org/recettes/tarte")).toBe(false);
    expect(detectSourceKind("https://www.tiktok.com/@a/video/12345")).toBe("social");
    expect(detectSourceKind("https://marmiton.org/recettes/tarte")).toBe("web");
  });
});

describe("social URL identity", () => {
  it.each([
    ["https://instagr.am/p/BluePie1/?igsh=share", "https://instagram.com/p/BluePie1"],
    ["https://music.youtube.com/watch?v=recipe01&si=share", "https://youtube.com/watch?v=recipe01"],
    ["https://twitter.com/demo/status/321?s=share", "https://twitter.com/demo/status/321"],
    [
      "https://food.youtube.com/watch?v=recipe01&si=share",
      "https://food.youtube.com/watch?v=recipe01",
    ],
    ["https://m.tiktok.com/recipes/?_t=share", "https://m.tiktok.com/recipes"],
  ])("keeps a stable key for %s", (source, key) => {
    expect(detectSourceKind(source)).toBe("social");
    expect(normalizeCaptureUrl(source)).toBe(key);
    expect(normalizeCaptureUrl(key)).toBe(key);
  });
});

describe("web recipe identity", () => {
  it("keeps recipe selectors that double as social tracking parameters", () => {
    expect(normalizeCaptureUrl("https://recipes.test/?s=pie&feature=plum&utm_source=ig")).toBe(
      "https://recipes.test/?feature=plum&s=pie",
    );
    expect(normalizeCaptureUrl("https://recipes.test/?id=2&id=1")).toBe(
      "https://recipes.test/?id=2&id=1",
    );
  });

  it("rejects malformed or credential-bearing URLs without throwing during encoding", () => {
    expect(normalizeCaptureUrl("https://chef@example.org/cake")).toBeNull();
    expect(normalizeCaptureUrl("https://example.org/cake?id=\ud800")).toBeNull();
    expect(normalizeCaptureUrl("https://example.org:90000/cake")).toBeNull();
  });
});
