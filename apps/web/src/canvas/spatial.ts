import RBush from "rbush";
import type { BoardItem, Bounds, SpatialIndex } from "./types";

type Entry = Bounds & { item: BoardItem };

export class RbushSpatialIndex implements SpatialIndex {
  private readonly tree = new RBush<Entry>();

  constructor(items: BoardItem[] = []) {
    this.tree.load(items.map((item) => ({
      minX: item.x,
      minY: item.y,
      maxX: item.x + item.width,
      maxY: item.y + item.height,
      item,
    })));
  }

  search(bounds: Bounds): BoardItem[] {
    return this.tree.search(bounds).map(({ item }) => item);
  }
}
