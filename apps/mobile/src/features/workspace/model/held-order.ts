export function inHeldOrder<Item>(
  items: readonly Item[],
  heldIds: readonly string[],
  idOf: (item: Item) => string,
): Item[] {
  const ranks = new Map(heldIds.map((id, index) => [id, index]));
  const rankOf = (item: Item) => ranks.get(idOf(item)) ?? heldIds.length;
  return [...items].sort((a, b) => rankOf(a) - rankOf(b));
}
