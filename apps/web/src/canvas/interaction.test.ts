import { describe, expect, it } from 'vitest';
import { dragSelection, clickSelection, needsOverview, overviewAnchor, visibleSelection, pinchCamera } from './interaction';

describe('board gestures', () => {
  it('keeps the pressed member in a group drag but toggles on shift click', () => {
    expect(dragSelection(['a', 'b'], 'b', true)).toEqual(['a', 'b']);
    expect(clickSelection(['a', 'b'], 'b', true)).toEqual(['a']);
    expect(dragSelection(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(dragSelection(['a'], 'b', false)).toEqual(['b']);
  });
  it('excludes filtered items but not offscreen matches', () => {
    expect(visibleSelection(['a', 'b', 'c'], new Map([['a', 1], ['c', 1]]))).toEqual(['a', 'c']);
  });
  it('avoids switching layers repeatedly around the same boundary', () => {
    expect(needsOverview(false, 1000, 180)).toBe(true);
    expect(needsOverview(true, 90, 120)).toBe(true);
    expect(needsOverview(false, 90, 120)).toBe(false);
    expect(needsOverview(true, 15, 240)).toBe(false);
    expect(needsOverview(false, 12, 25)).toBe(true);
  });
  it('centers a reusable overview without clipping edge selection rings', () => {
    const bounds = { minX: -500, minY: 150, maxX: 500, maxY: 650 };
    const size = { width: 510, height: 260 };
    expect(overviewAnchor(bounds, size, 0.5)).toEqual({ x: -510, y: 140, zoom: 0.5 });
    expect(overviewAnchor(bounds, { ...size, width: 502 }, 0.5)).toBeNull();
    expect(overviewAnchor(bounds, { ...size, height: 250 }, 0.5)).toBeNull();
    expect(overviewAnchor(bounds, size, 2)).toBeNull();
  });
  it('keeps a world point at the moving pinch midpoint', () => {
    expect(pinchCamera({ x: 0, y: 0, zoom: 1 }, { x: 50, y: 40 }, { x: 80, y: 60 }, 2)).toEqual({ x: 10, y: 10, zoom: 2 });
  });
});
