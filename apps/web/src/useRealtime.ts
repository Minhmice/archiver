import { useEffect, useState } from "react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { api } from "./api";

type Presence = { id: string; name: string; color: string };
function presence(value: unknown): Presence | null {
  if (!value || typeof value !== "object" || !("user" in value)) return null;
  const user = value.user;
  if (!user || typeof user !== "object" || !("id" in user) || !("name" in user) || !("color" in user)) return null;
  return typeof user.id === "string" && typeof user.name === "string" && typeof user.color === "string"
    ? { id: user.id, name: user.name, color: user.color } : null;
}

export function useRealtime(projectId: string | undefined, actor: { id: string; name: string } | undefined, onRevision: () => void) {
  const [status, setStatus] = useState("connecting");
  const [users, setUsers] = useState<Presence[]>([]);
  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    let provider: HocuspocusProvider | undefined;
    let doc: Y.Doc | undefined;
    let revisionMap: Y.Map<unknown> | undefined;
    let lastRevision: unknown;
    let retrying = false;
    const onChange = () => {
      const revision = revisionMap?.get("revision");
      if (revision !== undefined && revision !== lastRevision) { lastRevision = revision; onRevision(); }
    };
    const connect = async () => {
      try {
        const { token, url, documentName } = await api.realtimeToken(projectId);
        if (!alive) return;
        doc = new Y.Doc();
        revisionMap = doc.getMap("board");
        revisionMap.observe(onChange);
        provider = new HocuspocusProvider({
          name: documentName, url, token, document: doc,
          onStatus: ({ status: next }) => { if (alive) setStatus(next); },
          onAuthenticationFailed: () => {
            if (!alive || retrying) return;
            retrying = true; provider?.destroy(); doc?.destroy(); setStatus("reconnecting");
            void connect().finally(() => { retrying = false; });
          },
          onAwarenessChange: ({ states }) => { if (alive) setUsers(states.map(state => presence(state)).filter((value): value is Presence => value !== null)); },
        });
        provider.awareness?.setLocalStateField("user", { id: actor?.id || "", name: actor?.name || "", color: "#e87845" });
      } catch { if (alive) setStatus("error"); }
    };
    void connect();
    return () => { alive = false; revisionMap?.unobserve(onChange); provider?.destroy(); doc?.destroy(); };
  }, [projectId, actor?.id, actor?.name, onRevision]);
  return { status, users };
}
