import { describe, expect, it } from 'vitest';
import { arrangeImages } from './layout';

const wide = { id: 'wide', x: 10, y: 20, width: 240, height: 100, revision: 3 };
const tall = { id: 'tall', x: 60, y: 25, width: 90, height: 210, revision: 4 };
const square = { id: 'square', x: 80, y: 30, width: 100, height: 100, revision: 5 };

describe('arrangeImages', () => {
  it('fits mixed image sizes into rows without overlap and keeps reading order', () => {
    expect(arrangeImages([square, tall, wide], [])).toEqual([
      { id: 'tall', x: 274, y: 20, revision: 4 },
      { id: 'square', x: 10, y: 254, revision: 5 },
    ]);
  });

  it('skips an occupied area without moving unselected assets', () => {
    const obstacle = { ...wide, id: 'hidden', x: 20, y: 15 };
    expect(arrangeImages([wide, tall], [obstacle])?.map(({ id, y }) => [id, y])).toEqual([
      ['wide', 139], ['tall', 139],
    ]);
  });

  it('stays within valid coordinates near the lower-right board limit', () => {
    const moves = arrangeImages([
      { ...wide, x: 1e7, y: 1e7 }, { ...tall, x: 1e7, y: 1e7 },
    ], [{ ...square, x: 1e7, y: 1e7 }]);
    expect(moves).toHaveLength(2);
    expect(moves?.every(({ x, y }) => Math.abs(x) <= 1e7 && y < 1e7)).toBe(true);
  });
});
