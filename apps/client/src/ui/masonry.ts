export interface MasonryItem {
  readonly title: string;
  readonly meta: string;
  readonly cuisine?: string | null;
}

/** Relative card height: the cover plus about one line per 16 title characters. */
const estimatedHeight = (item: MasonryItem): number =>
  1 +
  0.14 * Math.min(2, Math.max(1, Math.ceil(item.title.length / 16))) +
  (item.meta === "" ? 0 : 0.1) +
  (item.cuisine ? 0.1 : 0);

export const splitIntoColumns = <T extends MasonryItem>(
  items: readonly T[],
  wide = false,
): readonly [T[], T[], T[]?] => {
  const column = () => ({ items: [] as T[], height: 0 });
  const left = column(),
    right = column(),
    third = column();
  const columns = wide ? [left, right, third] : [left, right];
  for (const item of items) {
    const shortest = columns.reduce((best, candidate) =>
      candidate.height < best.height ? candidate : best,
    );
    shortest.items.push(item);
    shortest.height += estimatedHeight(item);
  }
  return wide ? [left.items, right.items, third.items] : [left.items, right.items];
};
