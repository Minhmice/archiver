import RBush from "rbush";
import type { BoardItem, Bounds, SpatialIndex } from "./types";

type Entry = Bounds & { id: string };

export class RbushSpatialIndex<T extends BoardItem = BoardItem> implements SpatialIndex {
  private readonly tree: RBush<Entry>;
  private readonly items: Map<string, T>;

  constructor(items: T[] = [], tree?: RBush<Entry>) {
    this.items = new Map(items.map(item => [item.id, item]));
    this.tree = tree ?? new RBush<Entry>();
    if (!tree) this.tree.load(items.map(item => ({
      minX: item.x,
      minY: item.y,
      maxX: item.x + item.width,
      maxY: item.y + item.height,
      id: item.id,
    })));
  }

  withItems(items: T[]): RbushSpatialIndex<T> {
    const sameGeometry = items.length === this.items.size && items.every(item => {
      const previous = this.items.get(item.id);
      return previous && previous.x === item.x && previous.y === item.y && previous.width === item.width && previous.height === item.height;
    });
    return new RbushSpatialIndex(items, sameGeometry ? this.tree : undefined);
  }

  search(bounds: Bounds): T[] {
    return this.tree.search(bounds).map(({ id }) => this.items.get(id)!);
  }
}
