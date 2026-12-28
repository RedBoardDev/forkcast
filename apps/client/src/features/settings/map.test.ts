import { mapTiles, tileSize } from "./map";

it("requests only the store viewport and centers the correct Mercator point", () => {
  const point = { latitude: 61.49427, longitude: 23.812955 };
  const tiles = mapTiles(point, 15, 366, 242);
  expect(tiles.length).toBeGreaterThan(0);
  expect(tiles.length).toBeLessThanOrEqual(6);
  expect(
    tiles.every(
      (t) => t.top < 242 && t.left < 366 && t.top + tileSize > 0 && t.left + tileSize > 0,
    ),
  ).toBe(true);
  const center = tiles.find(
    (t) => t.top <= 121 && t.left <= 183 && t.top + tileSize > 121 && t.left + tileSize > 183,
  );
  expect(center?.uri).toBe("https://tile.openstreetmap.org/15/18551/9237.png");
});
it("delays tile requests until layout and wraps longitude", () => {
  expect(mapTiles({ latitude: 0, longitude: 0 }, 15, 0, 240)).toEqual([]);
  const tiles = mapTiles({ latitude: 0, longitude: 180 }, 3, 256, 256);
  expect(tiles).toHaveLength(4);
  expect(tiles.every((t) => /\/3\/(7|0)\/(3|4)\.png$/.test(t.uri))).toBe(true);
});
