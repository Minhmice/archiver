import type { BoardItem } from './types';

type ImagePlacement = Pick<BoardItem, 'id' | 'x' | 'y' | 'width' | 'height'> & { revision: number };

export function arrangeImages(selected: readonly ImagePlacement[], items: readonly BoardItem[]) {
  const gap = 24;
  const limit = 1e7;
  if (selected.length < 2 || selected.length > 200) return [];
  const ordered = [...selected].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const columns = Math.ceil(Math.sqrt(ordered.length));
  let width = 0, rowHeight = 0, x = 0, y = 0;
  const positions = ordered.map((item, i) => {
    if (i % columns === 0 && i > 0) {
      y += rowHeight + gap;
      x = rowHeight = 0;
    }
    const position = { item, x, y };
    width = Math.max(width, x + item.width);
    rowHeight = Math.max(rowHeight, item.height);
    x += item.width + gap;
    return position;
  });
  const height = y + rowHeight;
  const left = Math.min(...ordered.map(item => item.x), limit - width);
  const top = Math.min(ordered[0].y, limit - height);
  const selectedIds = new Set(ordered.map(item => item.id));
  const obstacles = items.filter(item => !item.deletedAt && !selectedIds.has(item.id) &&
    left < item.x + item.width + gap && left + width + gap > item.x);
  const seek = (down: boolean) => {
    let candidate = top;
    while (candidate >= -limit && candidate <= limit - height) {
      let next = candidate;
      for (const item of obstacles) {
        if (candidate >= item.y + item.height + gap || candidate + height + gap <= item.y) continue;
        next = down ? Math.max(next, item.y + item.height + gap) : Math.min(next, item.y - height - gap);
      }
      if (next === candidate) return candidate;
      candidate = next;
    }
    return undefined;
  };
  const target = seek(true) ?? seek(false);
  if (target === undefined || left < -limit) return null;
  return positions.flatMap(({ item, x, y }) => {
    const nextX = left + x, nextY = target + y;
    return nextX === item.x && nextY === item.y ? [] : [{ id: item.id, revision: item.revision, x: nextX, y: nextY }];
  });
}
