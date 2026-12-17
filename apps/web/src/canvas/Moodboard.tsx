import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Crosshair, LoaderCircle, Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import type { BoardItem } from '../api';
import { AssetCard } from '../ui/AssetCard';
import { fitCamera, isValidCamera } from './camera';
import { Focus } from './Focus';
import { needsOverview, overviewAnchor } from './interaction';
import { Overview } from './Overview';
import type { Camera } from './types';
import { useAirCamera } from './useAirCamera';
import { useBoardInput, type BoardInput } from './useBoardInput';

const origin: Camera = { x: 0, y: 0, zoom: 1 };
export function storedCamera(id?: string) {
  try {
    const saved: Camera | null = id ? JSON.parse(localStorage.getItem(`archiver-camera:${id}`) ?? 'null') : null;
    if (saved && isValidCamera(saved)) return saved;
  } catch { /* Invalid or unavailable local preferences. */ }
  return origin;
}
interface Props extends BoardInput {
  projectId: string;
  items: BoardItem[];
  cameraRef: RefObject<Camera>;
  settings: { inertia: boolean; blur: boolean };
  status: string;
  pressedId: string | null;
  sweep: { id: string; n: number } | null;
  onDenied: () => void;
  onLayout: () => Promise<void>;
  children: ReactNode;
}

export function Moodboard(props: Props) {
  const { projectId, items, index, byId, selected, cameraRef, settings, onDenied } = props;
  const surface = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const node = surface.current!;
    const measure = () => {
      const width = node.clientWidth, height = node.clientHeight;
      setSize(prev => prev.width === width && prev.height === height ? prev : { width, height });
    };
    measure(); const observer = new ResizeObserver(measure); observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const save = useCallback((next: Camera) => {
    try { localStorage.setItem(`archiver-camera:${projectId}`, JSON.stringify(next)) } catch {/* Private storage may be disabled. */ }
  }, [projectId]);
  const air = useAirCamera(cameraRef.current, { ...settings, onRest: save });
  const { camera, blurPx, flyTo, flight } = air;
  const { x, y, zoom } = camera;
  useLayoutEffect(() => { cameraRef.current = camera }, [cameraRef, camera]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const seen = useRef<Set<string> | null>(null);
  if (!seen.current) seen.current = new Set(byId.keys());
  useEffect(() => { for (const id of byId.keys()) seen.current!.add(id) }, [byId]);
  const order = useMemo(() => new Map(items.map((item, i) => [item.id, i])), [items]);
  const bounds = useMemo(() => items.reduce((box, i) => ({ minX: Math.min(box.minX, i.x), minY: Math.min(box.minY, i.y), maxX: Math.max(box.maxX, i.x + i.width), maxY: Math.max(box.maxY, i.y + i.height) }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }), [items]);
  const inView = useCallback(({ x, y, zoom }: Camera) => {
    if (!size.width || !size.height) return [];
    const margin = 90 / zoom;
    const region = { minX: x - margin, minY: y - margin, maxX: x + size.width / zoom + margin, maxY: y + size.height / zoom + margin };
    if (region.minX <= bounds.minX && region.minY <= bounds.minY && region.maxX >= bounds.maxX && region.maxY >= bounds.maxY) return items;
    return index.search(region).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  }, [items, bounds, index, order, size]);
  const anchor = useMemo(() => items.length > 112 && items.length <= 1024 ? overviewAnchor(bounds, size, zoom) : null, [items, bounds, size, zoom]);
  const visible = useMemo(() => {
    // Panning a fitted board only moves its viewport clip. Keep the same atlas until it leaves view.
    if (anchor && camera.x < bounds.maxX && camera.y < bounds.maxY &&
      camera.x + size.width / camera.zoom > bounds.minX && camera.y + size.height / camera.zoom > bounds.minY) return items;
    return inView(camera);
  }, [anchor, bounds, camera, inView, items, size]);
  const [overview, setOverview] = useState(false);
  const [atlasReady, setAtlasReady] = useState(false);
  const [keepAtlas, setKeepAtlas] = useState(false);
  const [mountedAtlas, setMountedAtlas] = useState(false);
  useEffect(() => {
    if (!mountedAtlas || overview || keepAtlas) return;
    // Keep quick zoom round trips instant, but don't pin thumbnails throughout close editing.
    const timer = window.setTimeout(() => {
      setMountedAtlas(false);
      setAtlasReady(false);
    }, 30_000);
    return () => clearTimeout(timer);
  }, [mountedAtlas, overview, keepAtlas]);
  const ready = useCallback(() => setAtlasReady(true), []);
  const typicalWidth = useMemo(() => items.length ? items.reduce((sum, item) => sum + item.width, 0) / items.length : 0, [items]);
  // Keep the starting cards during a flight to the atlas, not each passing image size.
  const shrinking = flight && flight.to.zoom < flight.from.zoom ? flight : undefined;
  const destination = useMemo(() => shrinking ? inView(shrinking.to) : null, [inView, shrinking]);
  const preview = useMemo(() => {
    if (!shrinking || !destination || !needsOverview(false, destination.length, typicalWidth * shrinking.to.zoom)) return null;
    return inView(shrinking.from);
  }, [inView, shrinking, destination, typicalWidth]);
  // Start the complete fit batch during the flight. Keep current viewport priority and DOM handoff.
  const atlasItems = preview && destination === items && items.length <= 1024 ? items : visible;
  // Delay the DOM handoff until close to the destination so transient cards don't start downloads.
  const approaching = overview && flight && flight.to.zoom > zoom * 1.03;
  const next = !!preview || approaching || needsOverview(overview, visible.length, typicalWidth * zoom);
  useLayoutEffect(() => {
    if (next === overview) return;
    setOverview(next);
    if (next) { setMountedAtlas(true); setKeepAtlas(true); }
  }, [overview, next]);
  const dom = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (overview || !keepAtlas) return;
    const node = dom.current;
    let done = false;
    const finish = () => { if (!done) setKeepAtlas(false) };
    const viewport = surface.current!.getBoundingClientRect();
    const images = Array.from(node?.querySelectorAll('img') ?? []).filter(img => {
      const rect = img.getBoundingClientRect();
      return rect.left < viewport.right && rect.right > viewport.left && rect.top < viewport.bottom && rect.bottom > viewport.top;
    });
    const timer = setTimeout(finish, 1500);
    void Promise.allSettled(images.map(img => img.decode())).then(finish);
    return () => { done = true; clearTimeout(timer) };
  }, [overview, keepAtlas]);
  const input = useBoardInput(props, air, surface, size, order, overview);
  const focused = input.focus ? byId.get(input.focus) : null;
  const [cursor, setCursor] = useState(0);
  const active = items[Math.min(cursor, items.length - 1)];
  const fit = useCallback(() => flyTo(fitCamera(bounds, size, 24)), [flyTo, bounds, size]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open],[role="dialog"]') ||
        e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,textarea,select'))) return;
      if (e.key === '1') flyTo(origin);
      if (e.key === '0') fit();
    };
    window.addEventListener('keydown', keys); return () => window.removeEventListener('keydown', keys);
  }, [fit, flyTo]);
  const dot = 24 * zoom * 2 ** (-Math.floor(Math.log2(zoom)));
  const keepPreview = preview && !needsOverview(false, visible.length, typicalWidth * zoom);
  const showDOM = (preview ?? visible).length <= 112 && (!overview || !atlasReady || keepPreview);
  const scale = (preview && shrinking ? shrinking.from.zoom : zoom) * window.devicePixelRatio;
  const layer = overview || keepAtlas;
  const fixed = layer && visible === items && !input.offsets.size ? anchor : null;
  const right = x + size.width / zoom, bottom = y + size.height / zoom;
  return <>
    <section className="canvas" ref={surface} {...input.events} tabIndex={0} aria-label="Moodboard. Arrows browse images. Enter opens focus. 0 fits all, 1 resets zoom."
      style={{ cursor: input.grabbing ? 'grabbing' : 'grab' }}
      onKeyDown={e => {
        if (e.key === 'Escape') { input.cancel(); return }
        if ((e.target as HTMLElement).closest('.canvas-hud')) return;
        if (e.key === '+' || e.key === '=' || e.key === '-') { e.preventDefault(); air.zoom({ x: size.width / 2, y: size.height / 2 }, e.key === '-' ? 1 / 1.4 : 1.4); return }
        if (!items.length) return;
        if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
          if (e.shiftKey && selected.length) {
            if (!props.editable || props.busy || selected.length > 200) return;
            const dx = e.key === 'ArrowRight' || e.key === 'ArrowLeft' ? delta * 16 : 0;
            const dy = dx ? 0 : delta * 16;
            const moves = selected.flatMap(id => {
              const item = byId.get(id);
              return item ? [{ id, x: item.x + dx, y: item.y + dy, revision: item.revision }] : [];
            });
            if (moves.length) void props.onMove(moves);
            return;
          }
          const n = (cursor + delta + items.length) % items.length; setCursor(n); props.onSelect([items[n].id]);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault(); const id = (e.target as HTMLElement).closest<HTMLElement>('[data-item-id]')?.dataset.itemId ?? selected[0];
          const item = (id && byId.get(id)) || active;
          if (e.key === 'Enter') input.open(item); else input.activate(item, e.shiftKey);
        }
      }}>
      <div className="canvas-grid" aria-hidden style={{
        backgroundSize: `${dot}px ${dot}px`,
        transform: `translate3d(${(-x * zoom) % dot - dot}px,${(-y * zoom) % dot - dot}px,0)`,
      }} />
      <div className="board-layers" style={{ filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined }}>
        {mountedAtlas && <div hidden={!layer} style={fixed ? {
          position: 'absolute', inset: 0, pointerEvents: 'none', transform: `translate(${(fixed.x - x) * zoom}px,${(fixed.y - y) * zoom}px)`,
        } : undefined}>
          <Overview projectId={projectId} items={atlasItems} camera={fixed ?? camera} targetZoom={shrinking?.to.zoom}
            width={layer ? size.width : 0} height={size.height} selected={selectedSet} offsets={input.offsets}
            hoverId={input.hover} onReady={ready} onDenied={onDenied} />
        </div>}
        {showDOM && <div className="canvas-world" ref={dom} style={{ transform: `translate(${-x * zoom}px,${-y * zoom}px) scale(${zoom})`, opacity: !overview && keepAtlas ? 0 : 1 }}>
          {(preview ?? visible).map(item => {
            const offset = input.offsets.get(item.id);
            const point = offset ?? item;
            const edge = Math.max(item.width, item.height) * scale;
            const eager = point.x < right && point.y < bottom && point.x + item.width > x && point.y + item.height > y;
            return <AssetCard key={item.id} item={offset ? { ...item, ...offset } : item} eager={eager}
              selected={selectedSet.has(item.id)} enter={!seen.current?.has(item.id)} pressed={props.pressedId === item.id}
              sweep={props.sweep?.id === item.id ? props.sweep.n : 0}
              variant={edge > 560 || selectedSet.has(item.id) ? 'display' : edge <= 128 ? 128 : edge <= 320 ? 320 : 'thumbnail'} />;
          })}
        </div>}
      </div>
      <span className="board-announcer" aria-live="polite">{selected.length === 1 ? byId.get(selected[0])?.name : `${selected.length} selected`}</span>
      <div className="canvas-controls">
        {props.editable && selected.length >= 2 && <div className="canvas-hud canvas-selection-tools" role="group" aria-label="Selection actions">
          <span><span className="num">{selected.length}</span> selected</span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={props.busy || selected.length > 200}
            title={selected.length > 200 ? 'Select up to 200 assets to arrange' : undefined}
            onClick={() => void props.onLayout()}>Arrange images</button>
        </div>}
        <div className="canvas-hud">
          <span className="hud-stat"><span className="num">{items.length}</span> assets · {props.status}</span>
          <span className="num hud-zoom">{Number((zoom * 100).toPrecision(4))}%</span>
          <button type="button" className="btn btn-secondary btn-sm" aria-label="Zoom out" onClick={() => air.zoom({ x: size.width / 2, y: size.height / 2 }, 1 / 1.4)}><ZoomOut size={16} aria-hidden /></button>
          <button type="button" className="btn btn-secondary btn-sm" aria-label="Zoom in" onClick={() => air.zoom({ x: size.width / 2, y: size.height / 2 }, 1.4)}><ZoomIn size={16} aria-hidden /></button>
          <button className="btn btn-secondary btn-sm" onClick={fit} title="Fit all (0)" aria-label="Fit all"><Maximize size={16} aria-hidden /></button>
          <button className="btn btn-secondary btn-sm" onClick={() => flyTo(origin)} title="Reset view (1)"><Crosshair size={16} strokeWidth={1.75} aria-hidden />Reset view</button>
        </div>
      </div>
      {props.busy && <div className="canvas-saving" role="status"><LoaderCircle className="spin" size={16} aria-hidden />Saving...</div>}
      {props.children}
    </section>
    {focused?.mediaUrl && <Focus item={focused} {...settings} onClose={input.close} onDenied={onDenied} />}
  </>;
}
