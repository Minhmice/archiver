import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { BoardItem } from "../api";
import { fitCamera } from "./camera";
import { pinchCamera } from "./interaction";
import type { Point, Size } from "./types";
import { useAirCamera } from "./useAirCamera";
import "./Focus.css";

type Props = { item: BoardItem; inertia: boolean; blur: boolean; onClose: () => void; onDenied: () => void };
type ImageData = { itemId: string; source: string; url: string; width: number; height: number };

export function Focus({ item, inertia, blur, onClose, onDenied }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const deniedRef = useRef(onDenied);
  closeRef.current = onClose;
  deniedRef.current = onDenied;
  const titleId = useId();
  const [image, setImage] = useState<ImageData | null>(null);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ center: Point; distance: number } | null>(null);
  const camera = useAirCamera({ x: 0, y: 0, zoom: 1 }, { inertia: inertia && !reduced, blur: blur && !reduced });
  const source = item.mediaUrl;

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    return () => {
      if (element.open) element.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setImage(null);
    setFailed(false);
    if (!source) { setFailed(true); return; }
    const controller = new AbortController();
    let objectUrl: string | null = null;
    let active = true;
    const load = async () => {
      const original = source.replace(/([?&]variant=)display\b/, "$1original");
      for (const url of original === source ? [source] : [original, source]) {
        try {
          const response = await fetch(url, { credentials: "include", headers: { "X-Vault-Request": "1" }, signal: controller.signal });
          if (response.status === 401 || response.status === 403) {
            if (active) deniedRef.current();
            return;
          }
          if (!response.ok) continue;
          const blob = await response.blob();
          if (!active) return;
          const candidate = URL.createObjectURL(blob);
          try {
            const probe = new Image();
            probe.src = candidate;
            await probe.decode();
            if (!active) { URL.revokeObjectURL(candidate); return; }
            objectUrl = candidate;
            setImage({ itemId: item.id, source, url: candidate, width: probe.naturalWidth, height: probe.naturalHeight });
            return;
          } catch {
            URL.revokeObjectURL(candidate);
          }
        } catch {
          if (!active || controller.signal.aborted) return;
        }
      }
      if (active) setFailed(true);
    };
    void load();
    return () => { active = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source, item.id]);

  const visibleImage = image?.itemId === item.id && image.source === source ? image : null;
  const fit = () => {
    if (visibleImage && size.width > 0 && size.height > 0) {
      camera.jump(fitCamera({ minX: 0, minY: 0, maxX: visibleImage.width, maxY: visibleImage.height }, size, 32));
    }
  };
  useEffect(() => { fit(); }, [visibleImage, size.width, size.height]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const rect = element.getBoundingClientRect();
      camera.zoom({ x: event.clientX - rect.left, y: event.clientY - rect.top }, Math.exp(-event.deltaY * 0.002));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [camera.zoom, camera.jump, camera.stop, camera.current]);

  const localPoint = (event: PointerEvent<HTMLDivElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const pair = () => {
    const [a, b] = [...pointers.current.values()];
    return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = localPoint(event);
    pointers.current.set(event.pointerId, point);
    camera.stop();
    if (pointers.current.size === 1) camera.begin(point, event.timeStamp);
    else if (pointers.current.size === 2) { camera.release(event.timeStamp, 0); pinch.current = pair(); }
  };
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    event.stopPropagation();
    const point = localPoint(event);
    pointers.current.set(event.pointerId, point);
    if (pointers.current.size === 1) camera.pan(point, event.timeStamp);
    else if (pointers.current.size === 2) {
      const next = pair();
      const previous = pinch.current;
      if (previous) {
        const current = camera.current.current;
        if (previous.distance > 0 && next.distance > 0) camera.jump(pinchCamera(current, previous.center, next.center, next.distance / previous.distance));
      }
      pinch.current = next;
    }
  };
  const pointerEnd = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!pointers.current.has(event.pointerId)) return;
    event.stopPropagation();
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(event.pointerId);
    pinch.current = null;
    if (cancelled) { camera.stop(); camera.release(event.timeStamp, 0); }
    else if (wasSingle) camera.release(event.timeStamp, Math.min(size.width, size.height));
    if (pointers.current.size === 1) camera.begin([...pointers.current.values()][0], event.timeStamp);
    else if (pointers.current.size === 2) pinch.current = pair();
  };
  const keyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); closeRef.current(); return; }
    const center = { x: size.width / 2, y: size.height / 2 };
    if (event.key === "+" || event.key === "=") camera.zoom(center, 1.2);
    else if (event.key === "-") camera.zoom(center, 1 / 1.2);
    else if (event.key === "0" || event.key === "1") fit();
    else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      camera.stop();
      const current = camera.current.current;
      const step = 80 / current.zoom;
      camera.jump({ ...current, x: current.x + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0), y: current.y + (event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0) });
    } else return;
    event.preventDefault();
  };

  return (
    <dialog ref={dialog} className="focus-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); closeRef.current(); }} onKeyDown={keyDown} onKeyUp={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      <header className="focus-header">
        <h2 id={titleId}>{item.name}</h2>
        <button type="button" onClick={onClose} autoFocus aria-label="Close focus">×</button>
      </header>
      <div ref={viewport} className="focus-viewport" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event => pointerEnd(event, false)} onPointerCancel={event => pointerEnd(event, true)} onLostPointerCapture={event => pointerEnd(event, true)} onDoubleClick={event => { event.stopPropagation(); onClose(); }}>
        {visibleImage ? <img className="focus-image" src={visibleImage.url} alt={item.name} draggable={false} style={{ width: visibleImage.width, height: visibleImage.height, transform: `translate(${-camera.camera.x * camera.camera.zoom}px, ${-camera.camera.y * camera.camera.zoom}px) scale(${camera.camera.zoom})`, filter: camera.blurPx > 0 ? `blur(${camera.blurPx}px)` : undefined }} /> : <p className="focus-status" role="status">{failed ? "Không thể tải ảnh." : "Đang tải ảnh…"}</p>}
      </div>
    </dialog>
  );
}
