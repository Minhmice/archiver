type Rectangle = { x: number; y: number; width: number; height: number };
export const placementGap = 24;

export function findPlacement(items: readonly Rectangle[], width: number, height: number, origin: { x: number; y: number }): { x: number; y: number } {
  const gap = placementGap;
  if (!items.some(item =>
    origin.x < item.x + item.width + gap && origin.x + width + gap > item.x &&
    origin.y < item.y + item.height + gap && origin.y + height + gap > item.y
  )) return { ...origin };

  // Sweep both axes so repeated drops fill nearby space instead of one long strip.
  const row = items.filter(item => origin.y < item.y + item.height + gap && origin.y + height + gap > item.y);
  const column = items.filter(item => origin.x < item.x + item.width + gap && origin.x + width + gap > item.x);
  const advance = (line: Rectangle[], axis: 'x' | 'y', size: 'width' | 'height', extent: number) => {
    line.sort((a, b) => a[axis] - b[axis]);
    let start = origin[axis];
    for (const item of line) {
      if (start + extent + gap <= item[axis]) break;
      start = Math.max(start, item[axis] + item[size] + gap);
    }
    return start;
  };
  const x = advance(row, 'x', 'width', width);
  const y = advance(column, 'y', 'height', height);
  return x - origin.x <= y - origin.y ? { x, y: origin.y } : { x: origin.x, y };
}
