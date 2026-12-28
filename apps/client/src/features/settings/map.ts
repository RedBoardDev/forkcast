type Coordinate = { latitude: number; longitude: number };
export const tileSize = 256;
export const mapTiles = (
  { latitude, longitude }: Coordinate,
  zoom: number,
  width: number,
  height: number,
) => {
  if (width <= 0 || height <= 0) return [];
  const count = 2 ** zoom;
  const x = ((longitude + 180) / 360) * count * tileSize - width / 2;
  const y =
    ((1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2) * count * tileSize -
    height / 2;
  const tiles = [];
  for (let col = Math.floor(x / tileSize); col < Math.ceil((x + width) / tileSize); col++) {
    for (
      let row = Math.max(0, Math.floor(y / tileSize));
      row < Math.min(count, Math.ceil((y + height) / tileSize));
      row++
    ) {
      const wrapped = ((col % count) + count) % count;
      tiles.push({
        left: Math.round(col * tileSize - x),
        top: Math.round(row * tileSize - y),
        uri: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${row}.png`,
      });
    }
  }
  return tiles;
};
