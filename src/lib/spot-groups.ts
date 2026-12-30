/** A spot and where it lies on the screen. */
export interface PlacedSpot {
  id: string;
  x: number;
  y: number;
}

/** Spots too close to be told apart share the place of the first of them, so
 *  the order given decides which one shows. */
export function groupSpots(spots: PlacedSpot[], apart: number): string[][] {
  const groups: { x: number; y: number; ids: string[] }[] = [];
  for (const { id, x, y } of spots) {
    const near = groups.find(
      group => Math.hypot(group.x - x, group.y - y) < apart
    );
    if (near) near.ids.push(id);
    else groups.push({ x, y, ids: [id] });
  }
  return groups.map(group => group.ids);
}
