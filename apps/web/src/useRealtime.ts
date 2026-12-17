import { useEffect, useRef, useState } from "react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { api, ApiError, type BoardItem } from "./api";

type Presence = { id: string; name: string; color: string };
function presence(value: unknown): Presence | null {
  if (!value || typeof value !== "object" || !("user" in value)) return null;
  const user = value.user;
  if (!user || typeof user !== "object" || !("id" in user) || !("name" in user) || !("color" in user)) return null;
  return typeof user.id === "string" && typeof user.name === "string" && typeof user.color === "string"
    ? { id: user.id, name: user.name, color: user.color } : null;
}

export function useRealtime(
  projectId: string | undefined,
  actor: { id: string; name: string } | undefined,
  onRevision: () => void,
  options: { revision: number | undefined; items: readonly BoardItem[]; onDenied: () => void; onSuspend: (suspended: boolean) => void },
) {
  const [status, setStatus] = useState("connecting");
  const [users, setUsers] = useState<Presence[]>([]);
  const suspendedState = useRef(false);
  const latest = useRef({ onRevision, ...options });
  latest.current = { onRevision, ...options };
  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    let denied = false;
    let suspended = suspendedState.current;
    let synced = false;
    let generation = 0;
    let lastRevision: number | undefined;
    let lastMedia: string | undefined;
    let retryDelay = 1_000;
    let retryTimer: number | undefined;
    let revisionTimer: number | undefined;
    let provider: HocuspocusProvider | undefined;
    let doc: Y.Doc | undefined;
    let revisionMap: Y.Map<unknown> | undefined;

    const setSuspended = (value: boolean) => {
      if (suspended === value) return;
      suspended = value;
      suspendedState.current = value;
      latest.current.onSuspend(value);
    };
    const clearRetry = () => {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
    };
    const cleanup = () => {
      window.clearTimeout(revisionTimer);
      revisionTimer = undefined;
      revisionMap?.unobserve(onChange);
      revisionMap = undefined;
      const oldProvider = provider;
      const oldDoc = doc;
      provider = undefined;
      doc = undefined;
      oldProvider?.destroy();
      oldDoc?.destroy();
      if (alive) setUsers([]);
    };
    const boardMedia = () => {
      const media = new Map<string, [string, string, string | null]>();
      for (const item of latest.current.items) {
        if (item.status !== "media_ready") media.set(item.assetId, [item.assetId, item.status, item.error]);
      }
      return JSON.stringify([...media.values()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    };
    const notifyIfChanged = (initial: boolean) => {
      const revision = revisionMap?.get("revision");
      const media = revisionMap?.get("media");
      if (typeof revision !== "number" || typeof media !== "string") return;
      const mediaTransition = !initial && revision === lastRevision && media !== lastMedia;
      const changed = initial || revision !== lastRevision || media !== lastMedia;
      lastRevision = revision;
      lastMedia = media;
      if (!changed || suspended) return;
      if (initial || mediaTransition) {
        window.clearTimeout(revisionTimer);
        revisionTimer = undefined;
        if (mediaTransition || revision !== latest.current.revision || media !== boardMedia()) latest.current.onRevision();
        return;
      }
      // The websocket often beats the response to our own command by one frame.
      // Use a fixed window, not a debounce that can starve a busy board.
      if (revisionTimer === undefined) revisionTimer = window.setTimeout(() => {
        revisionTimer = undefined;
        if (alive && !suspended && (lastRevision !== latest.current.revision || lastMedia !== boardMedia())) latest.current.onRevision();
      }, 32);
    };
    function onChange() {
      if (synced) notifyIfChanged(false);
    }
    const failAccess = () => {
      if (denied) return;
      denied = true;
      generation++;
      clearRetry();
      setSuspended(true);
      cleanup();
      setStatus("denied");
      latest.current.onDenied();
    };
    const isHidden = () => document.visibilityState === "hidden";
    let wasHidden = isHidden();
    const schedule = () => {
      if (!alive || denied || isHidden() || retryTimer !== undefined) return;
      const delay = retryDelay;
      retryDelay = Math.min(retryDelay * 2, 30_000);
      retryTimer = window.setTimeout(() => { retryTimer = undefined; void connect(); }, delay);
    };
    const invalidate = () => {
      generation++;
      synced = false;
      clearRetry();
      setSuspended(true);
      cleanup();
    };
    const reconnect = () => {
      if (!alive || denied) return;
      invalidate();
      setStatus("reconnecting");
      schedule();
    };
    const connect = async () => {
      if (!alive || denied || isHidden()) return;
      const attempt = ++generation;
      try {
        const { token, url, documentName } = await api.realtimeToken(projectId);
        if (!alive || denied || attempt !== generation || isHidden()) return;
        const currentDoc = new Y.Doc();
        doc = currentDoc;
        revisionMap = currentDoc.getMap("board");
        revisionMap.observe(onChange);
        const current = () => alive && !denied && attempt === generation;
        let pendingUsers: Presence[] = [];
        let authenticated = false;
        let syncReady = false;
        const ready = () => {
          if (!current() || synced || !authenticated || !syncReady) return;
          synced = true;
          retryDelay = 1_000;
          notifyIfChanged(true);
          setSuspended(false);
          setUsers(pendingUsers);
        };
        provider = new HocuspocusProvider({
          name: documentName, url, token, document: currentDoc,
          onStatus: ({ status: next }) => { if (current()) setStatus(next); },
          onClose: ({ event }) => {
            if (!current()) return;
            if (event.code === 4001 || event.reason === "Access revoked") failAccess();
            else reconnect();
          },
          onAuthenticationFailed: () => { if (current()) reconnect(); },
          onAuthenticated: () => { authenticated = true; ready(); },
          onSynced: ({ state }) => { if (state) { syncReady = true; ready(); } },
          onAwarenessChange: ({ states }) => {
            if (!current()) return;
            pendingUsers = states.map(state => presence(state)).filter((value): value is Presence => value !== null);
            if (!suspended) setUsers(pendingUsers);
          },
        });
        provider.awareness?.setLocalStateField("user", { id: actor?.id || "", name: actor?.name || "", color: "#e87845" });
      } catch (error) {
        if (!alive || denied || attempt !== generation) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) { failAccess(); return; }
        setSuspended(true);
        setStatus("error");
        schedule();
      }
    };
    const onVisibility = () => {
      const hidden = isHidden();
      if (hidden === wasHidden) return;
      wasHidden = hidden;
      if (hidden) {
        invalidate();
        setStatus("suspended");
      } else if (!denied) {
        invalidate();
        setStatus("reconnecting");
        void connect();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    setStatus("connecting");
    setUsers([]);
    if (wasHidden) setSuspended(true);
    else void connect();
    return () => {
      alive = false;
      generation++;
      clearRetry();
      document.removeEventListener("visibilitychange", onVisibility);
      cleanup();
    };
  }, [projectId, actor?.id, actor?.name]);
  return { status, users };
}
