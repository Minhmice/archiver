import { describe, expect, it } from "vitest";
import { RbushSpatialIndex } from "./spatial";

describe("spatial index reuse", () => {
  it("returns current item data after non-geometric updates", () => {
    const old = { id: "a", x: 0, y: 0, width: 10, height: 10, hearts: 0 };
    const updated = { ...old, hearts: 1 };
    const first = new RbushSpatialIndex([old]);
    const next = first.withItems([updated]);
    expect(first.search({ minX: 0, minY: 0, maxX: 10, maxY: 10 })[0].hearts).toBe(0);
    expect(next.search({ minX: 0, minY: 0, maxX: 10, maxY: 10 })[0].hearts).toBe(1);
  });

  it("reindexes changed geometry and removed items", () => {
    const old = { id: "a", x: 0, y: 0, width: 10, height: 10 };
    const first = new RbushSpatialIndex([old, { ...old, id: "b" }]);
    const next = first.withItems([{ ...old, x: 100 }]);
    expect(next.search({ minX: 0, minY: 0, maxX: 10, maxY: 10 })).toEqual([]);
    expect(next.search({ minX: 100, minY: 0, maxX: 110, maxY: 10 }).map(item => item.id)).toEqual(["a"]);
  });
});
