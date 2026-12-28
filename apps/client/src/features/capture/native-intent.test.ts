import { redirectSystemPath } from "../../app/+native-intent";

it.each([
  "forkcast://dataUrl=forkcastShareKey?nonce=123#media",
  "forkcast://inline-share?type=text&text=test",
])("routes cold starts and leaves warm navigation intact for %s", (path) => {
  expect(redirectSystemPath({ initial: true, path })).toBe("/");
  expect(redirectSystemPath({ initial: false, path })).toBeNull();
});
it("leaves pairing and ordinary recipe links alone", () => {
  for (const path of ["forkcast://pair?server=example.org", "/recipe/123"])
    expect(redirectSystemPath({ initial: false, path })).toBe(path);
});
