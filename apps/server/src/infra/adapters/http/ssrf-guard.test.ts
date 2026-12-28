import { describe, expect, it } from "vitest";
import { isBlockedIp, resolveSafeTargetUrl } from "./ssrf-guard";

describe("ssrf-guard", () => {
  it("blocks loopback, private, metadata, link-local, and multicast IPs", () => {
    for (const ip of [
      "127.0.0.1",
      "127.255.255.1",
      "169.254.169.254",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.5",
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it("allows public IPv4 and IPv6 addresses", () => {
    for (const ip of ["93.184.216.34", "1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"]) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it("rejects forbidden schemes, direct private IPs, and DNS records resolving to private IPs", async () => {
    const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const privateLookup = async () => [{ address: "10.0.0.1", family: 4 }];
    const mixedLookup = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];

    await expect(resolveSafeTargetUrl("file:///etc/passwd", publicLookup)).rejects.toThrow(
      /Unsupported URL scheme/,
    );
    await expect(resolveSafeTargetUrl("http://127.0.0.1/admin", publicLookup)).rejects.toThrow(
      /not publicly routable/,
    );
    await expect(
      resolveSafeTargetUrl("http://169.254.169.254/latest/meta-data/", publicLookup),
    ).rejects.toThrow(/not publicly routable/);
    await expect(resolveSafeTargetUrl("http://10.0.0.1/", publicLookup)).rejects.toThrow(
      /not publicly routable/,
    );
    await expect(resolveSafeTargetUrl("http://[::1]:8080/", publicLookup)).rejects.toThrow(
      /not publicly routable/,
    );
    await expect(
      resolveSafeTargetUrl("https://evil.example.com/recipe", privateLookup),
    ).rejects.toThrow(/non-public IP/);
    await expect(
      resolveSafeTargetUrl("https://dual.example.com/recipe", mixedLookup),
    ).rejects.toThrow(/non-public IP/);

    const safe = await resolveSafeTargetUrl("https://recipes.example.com/tarte", publicLookup);
    expect(safe.url.href).toBe("https://recipes.example.com/tarte");
  });
});
