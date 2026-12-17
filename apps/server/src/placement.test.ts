import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPlacement } from './placement.js';

const gap = 24;
function assertFree(items: readonly { x: number; y: number; width: number; height: number }[], width: number, height: number, position: { x: number; y: number }) {
  for (const item of items) {
    assert.ok(position.x >= item.x + item.width + gap || position.x + width + gap <= item.x || position.y >= item.y + item.height + gap || position.y + height + gap <= item.y);
  }
}

test('retains a free origin including exact gap boundaries', () => {
  const items = [{ x: 0, y: 0, width: 100, height: 100 }];
  assert.deepEqual(findPlacement(items, 20, 20, { x: 124, y: 0 }), { x: 124, y: 0 });
  assert.deepEqual(findPlacement(items, 20, 20, { x: 0, y: 124 }), { x: 0, y: 124 });
  assert.deepEqual(findPlacement([], 20, 20, { x: -99, y: 42 }), { x: -99, y: 42 });
});

test('finds a free position across chained overlapping intervals regardless of input order', () => {
  const items = [{ x: 150, y: 0, width: 100, height: 100 }, { x: 0, y: 0, width: 100, height: 100 }, { x: 300, y: 0, width: 100, height: 100 }];
  const position = findPlacement(items, 50, 50, { x: 0, y: 0 });
  assertFree(items, 50, 50, position);
  assert.deepEqual(position, findPlacement([...items].reverse(), 50, 50, { x: 0, y: 0 }));
});

test('places without overlap in dense thousand-item boards', () => {
  const items = Array.from({ length: 1000 }, (_, i) => ({ x: (i % 40) * 124, y: Math.floor(i / 40) * 124, width: 100, height: 100 }));
  assertFree(items, 100, 100, findPlacement(items, 100, 100, { x: 0, y: 0 }));
});

test('handles huge and sparse items without grid-sized allocations', () => {
  const items = [{ x: -1e12, y: -1e12, width: 2e12, height: 2e12 }, { x: 1e15, y: 0, width: 1e9, height: 1e9 }];
  assertFree(items, 1e10, 1e10, findPlacement(items, 1e10, 1e10, { x: 0, y: 0 }));
  assert.deepEqual(findPlacement(items, 10, 10, { x: -1e15, y: 0 }), { x: -1e15, y: 0 });
});
