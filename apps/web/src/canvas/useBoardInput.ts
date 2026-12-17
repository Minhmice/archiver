import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import type { BoardItem } from '../api';
import { useToast } from '../ui/Toasts';
import { cameraToWorld, fitCamera } from './camera';
import { clickSelection, dragSelection, pinchCamera } from './interaction';
import type { RbushSpatialIndex } from './spatial';
import type { Camera, Point, Size } from './types';
import type { AirCamera } from './useAirCamera';

export type Move = Point & { id: string; revision: number };
export interface BoardInput {
  selected: string[];
  byId: Map<string, BoardItem>;
  index: RbushSpatialIndex<BoardItem>;
  editable: boolean;
  busy: boolean;
  onSelect: (ids: string[]) => void;
  onMove: (moves: Move[]) => Promise<void>;
}
type Press = {
  item?: BoardItem; start: Point; shift: boolean; moved: boolean; brake: boolean;
  initial?: BoardItem[]; blocked?: boolean; pan: boolean;
};
const noOffsets = new Map<string, Point>();
function pair(points: Map<number, Point>) {
  const [a, b] = points.values();
  return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}
export function useBoardInput(props: BoardInput, air: AirCamera,
  surface: RefObject<HTMLElement | null>, size: Size, order: Map<string, number>, overview: boolean) {
  const { selected, byId, index, onSelect, editable, busy, onMove } = props;
  const toast = useToast();
  const pointers = useRef(new Map<number, Point>()).current;
  const press = useRef<Press | null>(null);
  const pending = useRef<{ id: string; timer: number; before: Camera } | null>(null);
  const [offsets, setOffsets] = useState(noOffsets);
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  const cancelClick = () => { clearTimeout(pending.current?.timer); pending.current = null; };
  const hit = (point: Point) => {
    const { x, y } = cameraToWorld(point, air.current.current);
    const matches = index.search({ minX: x, minY: y, maxX: x, maxY: y });
    return matches.reduce<BoardItem | undefined>((top, item) => !top || order.get(item.id)! > order.get(top.id)! ? item : top, undefined);
  };
  const open = (item: BoardItem) => {
    cancelClick(); air.stop(); onSelect([item.id]);
    if (item.mediaUrl) setFocus(item.id);
  };
  const activate = (item: BoardItem, shift: boolean) => {
    if (!shift && pending.current?.id === item.id) {
      air.jump(pending.current.before); open(item); return;
    }
    cancelClick(); onSelect(clickSelection(selected, item.id, shift));
    if (shift) return;
    const { x, y, width, height } = item;
    pending.current = {
      id: item.id, before: air.current.current, timer: window.setTimeout(() => {
        pending.current = null;
        air.flyTo(fitCamera({ minX: x, minY: y, maxX: x + width, maxY: y + height }, size, Math.min(size.width, size.height) * .09));
      }, 280)
    };
  };
  useEffect(() => {
    const node = surface.current!;
    const wheel = (event: WheelEvent) => {
      if ((event.target as Element).closest('.canvas-hud')) return;
      event.preventDefault();
      if (pointers.size) return;
      cancelClick(); setHover(null);
      const rect = node.getBoundingClientRect();
      air.zoom({ x: event.clientX - rect.left, y: event.clientY - rect.top }, Math.exp(-event.deltaY * (event.deltaMode ? .04 : event.ctrlKey ? .009 : .0024)));
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => { node.removeEventListener('wheel', wheel); cancelClick() };
  }, [air.zoom, pointers, surface]);
  useEffect(() => {
    if (focus && !byId.get(focus)?.mediaUrl) setFocus(null);
    if (pending.current && !byId.has(pending.current.id)) cancelClick();
  }, [byId, focus]);
  const local = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  function cancel() {
    pointers.clear(); press.current = null; setOffsets(noOffsets); setGrabbing(false); cancelClick();
    air.stop(); air.release(performance.now(), 0);
  }
  function down(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || (event.target as Element).closest('.canvas-hud')) return;
    const point = local(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point);
    const brake = air.stop(); setHover(null);
    if (pointers.size > 1) {
      cancelClick(); air.release(event.timeStamp, 0); press.current = null; setOffsets(noOffsets); setGrabbing(true); return;
    }
    const item = hit(point);
    if (pending.current?.id !== item?.id || event.shiftKey) cancelClick();
    else clearTimeout(pending.current?.timer);
    const pan = brake || !item || !editable || (event.pointerType === 'touch' && !selected.includes(item.id));
    if (pan) air.begin(point, event.timeStamp);
    press.current = { item, start: point, shift: event.shiftKey, moved: false, brake, pan };
    event.currentTarget.focus({ preventScroll: true });
  }
  function move(event: PointerEvent<HTMLElement>) {
    const point = local(event);
    if (!pointers.has(event.pointerId)) {
      if (overview && !pointers.size && event.pointerType !== 'touch') setHover(hit(point)?.id ?? null);
      return;
    }
    if (pointers.size === 2) {
      const previous = pair(pointers); pointers.set(event.pointerId, point); const next = pair(pointers);
      if (previous.distance && next.distance) air.jump(pinchCamera(air.current.current, previous.center, next.center, next.distance / previous.distance));
      return;
    }
    pointers.set(event.pointerId, point);
    const p = press.current;
    if (!p || pointers.size !== 1) return;
    const dx = point.x - p.start.x, dy = point.y - p.start.y;
    if (!p.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      p.moved = true; cancelClick(); setGrabbing(true);
      if (p.item && !p.pan) {
        const ids = dragSelection(selected, p.item.id, p.shift);
        if (ids.length > 200 || busy || !editable) {
          p.blocked = true;
          if (ids.length > 200) toast.show({ tone: 'info', message: 'Move up to 200 images at a time.' });
          return;
        }
        p.initial = ids.flatMap(id => byId.get(id) ?? []);
        onSelect(ids);
      }
    }
    if (p.pan) { air.pan(point, event.timeStamp); return }
    if (!p.initial || p.blocked) return;
    const z = air.current.current.zoom;
    setOffsets(new Map(p.initial.map(item => [item.id, { x: item.x + dx / z, y: item.y + dy / z }])));
  }
  function up(event: PointerEvent<HTMLElement>) {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) return;
    const p = press.current; press.current = null; setGrabbing(false);
    if (!p) return;
    if (p.pan) air.release(event.timeStamp, p.moved ? Math.min(size.width, size.height) : 0);
    if (!p.moved) {
      if (p.brake) return;
      if (p.item && byId.has(p.item.id)) activate(p.item, p.shift);
      else onSelect([]);
      return;
    }
    if (!p.initial || !editable || busy || p.initial.some(i => byId.get(i.id)?.revision !== i.revision)) {
      setOffsets(noOffsets); return;
    }
    const point = local(event), z = air.current.current.zoom;
    const dx = (point.x - p.start.x) / z, dy = (point.y - p.start.y) / z;
    if (!dx && !dy) { setOffsets(noOffsets); return }
    const moves = p.initial.map(i => ({ id: i.id, x: i.x + dx, y: i.y + dy, revision: i.revision }));
    void onMove(moves).finally(() => setOffsets(noOffsets));
  }
  const cancelPointer = (event: PointerEvent<HTMLElement>) => { if (pointers.has(event.pointerId)) cancel() };
  return {
    focus, close: () => setFocus(null), open, activate, hover, offsets, grabbing, cancel,
    events: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: cancelPointer, onLostPointerCapture: cancelPointer, onPointerLeave: () => setHover(null) }
  };
}
