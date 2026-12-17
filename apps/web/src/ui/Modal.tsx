import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type JSX, type ReactNode } from "react";
import { motion, useReducedMotion, AnimatePresence } from "framer-motion";
import { X, Check, Copy } from "lucide-react";
import { api, type Role } from "../api";
import { springSnappy, ease, iconCrossfadeVariants, iconFadeVariants } from "./motion";
import "./modal.css";

function CopyInput({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const field = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();
  const variants = reduceMotion ? iconFadeVariants : iconCrossfadeVariants;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      field.current?.select();
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2000);
  };
  return (
    <div className="copy-field">
      <input ref={field} readOnly aria-label={label} value={value} onFocus={event => event.currentTarget.select()} />
      <button className="btn btn-secondary btn-sm" type="button" onClick={() => void copy()}>
        <AnimatePresence mode="wait" initial={false}>
          {state === "copied" ? (
            <motion.span key="check" {...variants} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Check size={14} strokeWidth={2} aria-hidden />
              Copied
            </motion.span>
          ) : state === "failed" ? (
            <motion.span key="failed" {...variants} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              Press Ctrl+C
            </motion.span>
          ) : (
            <motion.span key="copy" {...variants} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Copy size={14} strokeWidth={1.75} aria-hidden />
              Copy
            </motion.span>
          )}
        </AnimatePresence>
      </button>
      <span className="sr-only" role="status">{state === "copied" ? `${label} copied to clipboard` : state === "failed" ? `Copy failed. Press Ctrl+C to copy the selected ${label.toLowerCase()}.` : ""}</span>
    </div>
  );
}

const ModalCloseContext = createContext<() => void>(() => { });
const errText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong";

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  const reduceMotion = useReducedMotion();
  const requestClose = () => setClosing(true);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  const finishClose = () => {
    if (!closing) return;
    ref.current?.close();
    onClose();
  };

  return (
    <dialog
      ref={ref}
      className={closing ? "modal modal-closing" : "modal"}
      aria-labelledby="dialog-title"
      onCancel={event => { event.preventDefault(); requestClose(); }}
      onClick={event => { if (event.target === event.currentTarget) requestClose(); }}
    >
      <motion.div
        className="modal-card"
        initial={{ opacity: 0, y: reduceMotion ? 0 : 10, scale: reduceMotion ? 1 : 0.96 }}
        animate={closing ? { opacity: 0, y: reduceMotion ? 0 : 6, scale: reduceMotion ? 1 : 0.98 } : { opacity: 1, y: 0, scale: 1 }}
        transition={closing ? { duration: reduceMotion ? 0.08 : 0.12, ease: ease.exit } : (reduceMotion ? { duration: 0.1 } : springSnappy)}
        onAnimationComplete={finishClose}
      >
        <ModalCloseContext.Provider value={requestClose}>
          <button className="icon-btn modal-close" type="button" aria-label="Close dialog" onClick={requestClose}><X size={18} strokeWidth={1.75} /></button>
          <h2 id="dialog-title">{title}</h2>
          {children}
        </ModalCloseContext.Provider>
      </motion.div>
    </dialog>
  );
}

export function CreateDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => Promise<void> }): JSX.Element {
  return <Modal title="New project" onClose={onClose}><CreateContent onCreate={onCreate} /></Modal>;
}

function CreateContent({ onCreate }: { onCreate: (name: string) => Promise<void> }): JSX.Element {
  const closeModal = useContext(ModalCloseContext);
  const [name, setName] = useState("");
  return (
    <form onSubmit={event => { event.preventDefault(); if (name.trim()) void onCreate(name.trim()); }}>
      <label className="field">Project name<input autoFocus required value={name} onChange={event => setName(event.target.value)} placeholder="Summer campaign" /></label>
      <div className="modal-actions"><button className="btn btn-secondary" type="button" onClick={closeModal}>Cancel</button><button className="btn btn-primary" type="submit">Create project</button></div>
    </form>
  );
}

export function ShareDialog({ projectId, onClose }: { projectId: string; onClose: () => void }): JSX.Element {
  return <Modal title="Share project" onClose={onClose}><ShareContent projectId={projectId} /></Modal>;
}

function ShareContent({ projectId }: { projectId: string }): JSX.Element {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pairing, setPairing] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"" | "share" | "revoke" | "pairing">("");
  const guard = async (kind: "share" | "revoke" | "pairing", task: () => Promise<void>) => {
    setBusy(kind);
    setError("");
    setNotice("");
    try { await task(); }
    catch (cause) { setError(errText(cause)); }
    finally { setBusy(""); }
  };
  const share = () => guard("share", async () => {
    const result = await api.share(projectId);
    setLink(`${window.location.origin}${window.location.pathname}#share=${result.token}`);
  });
  const revoke = () => guard("revoke", async () => {
    await api.revokeShares(projectId);
    setLink("");
    setConfirming(false);
    setNotice("All guest links for this project are revoked. Generate a new link to share again.");
  });
  const createPairing = () => guard("pairing", async () => {
    const response = await fetch("/api/extension/pairing-token", { method: "POST", headers: { "X-Vault-Request": "1" }, credentials: "include" });
    const body = await response.json().catch(() => null) as { token?: string; error?: string } | null;
    if (!response.ok || !body?.token) throw new Error(body?.error ?? "Could not create the extension pairing token.");
    setPairing(body.token);
  });
  return (
    <>
      <section className="modal-section" aria-labelledby="share-guest-title">
        <h3 id="share-guest-title">Guest link</h3>
        <p className="modal-copy">Anyone with this link can view and add references as a guest.</p>
        {link ? <CopyInput label="Guest link" value={link} /> : null}
        <button className="btn btn-primary" type="button" disabled={busy !== ""} onClick={() => void share()}>{busy === "share" ? "Generating..." : link ? "Generate another link" : "Generate guest link"}</button>
      </section>
      <hr />
      <section className="modal-section" aria-labelledby="share-revoke-title">
        <h3 id="share-revoke-title">Revoke access</h3>
        <p className="modal-copy">Revoking ends every guest link for this project, including links you generated earlier.</p>
        {confirming ? (
          <div className="modal-confirm" role="group" aria-labelledby="share-revoke-confirm">
            <strong id="share-revoke-confirm">Revoke all guest links?</strong>
            <p>Guests using any existing link lose access right away. This cannot be undone; you would need to generate a new link.</p>
            <div className="modal-actions">
              <button className="btn btn-secondary btn-sm" type="button" disabled={busy !== ""} onClick={() => setConfirming(false)}>Keep links</button>
              <button className="btn btn-danger btn-sm" type="button" disabled={busy !== ""} onClick={() => void revoke()}>{busy === "revoke" ? "Revoking..." : "Revoke all links"}</button>
            </div>
          </div>
        ) : (
          <button className="btn btn-danger btn-sm" type="button" disabled={busy !== ""} onClick={() => { setError(""); setNotice(""); setConfirming(true); }}>Revoke guest links</button>
        )}
        {notice ? <p className="modal-notice" role="status">{notice}</p> : null}
      </section>
      <hr />
      <section className="modal-section" aria-labelledby="share-pairing-title">
        <h3 id="share-pairing-title">Browser extension</h3>
        <button className="btn btn-secondary btn-sm" type="button" disabled={busy !== ""} onClick={() => void createPairing()}>{busy === "pairing" ? "Creating..." : "Create extension pairing token"}</button>
        {pairing ? <CopyInput label="Extension pairing token" value={pairing} /> : null}
      </section>
      {error ? <p className="modal-error" role="alert">{error}</p> : null}
    </>
  );
}

export function InviteDialog({ projectId, onClose }: { projectId: string; onClose: () => void }): JSX.Element {
  return <Modal title="Invite teammate" onClose={onClose}><InviteContent projectId={projectId} /></Modal>;
}

function InviteContent({ projectId }: { projectId: string }): JSX.Element {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("designer");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await api.invite(projectId, email.trim(), role);
      setLink(`${window.location.origin}${window.location.pathname}#invite=${result.token}`);
    } catch (cause) { setError(errText(cause)); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={event => { event.preventDefault(); if (!busy) void send(); }}>
      <label className="field">Email<input type="email" required autoComplete="off" value={email} onChange={event => { setEmail(event.target.value); setLink(""); }} placeholder="teammate@example.com" /></label>
      <label className="field">Role<select value={role} onChange={event => { setRole(event.target.value as Role); setLink(""); }}><option value="designer">Designer</option><option value="task-giver">Task giver</option></select></label>
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Creating invite..." : "Create invite link"}</button>
      {error ? <p className="modal-error" role="alert">{error}</p> : null}
      {link ? <CopyInput label="Invite link" value={link} /> : null}
    </form>
  );
}

export function BriefDialog({ brief, onClose, onSave }: { brief: string; onClose: () => void; onSave: (brief: string) => void }): JSX.Element {
  return <Modal title="Project brief" onClose={onClose}><BriefContent brief={brief} onSave={onSave} /></Modal>;
}

function BriefContent({ brief, onSave }: { brief: string; onSave: (brief: string) => void }): JSX.Element {
  const closeModal = useContext(ModalCloseContext);
  const [value, setValue] = useState(brief);
  return (
    <form onSubmit={(event: FormEvent) => { event.preventDefault(); onSave(value); }}>
      <label className="field">Brief<textarea rows={6} value={value} onChange={event => setValue(event.target.value)} placeholder="What are we collecting?" /></label>
      <div className="modal-actions"><button className="btn btn-secondary" type="button" onClick={closeModal}>Cancel</button><button className="btn btn-primary" type="submit">Save brief</button></div>
    </form>
  );
}

export function UrlDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (url: string) => Promise<void> }): JSX.Element {
  return <Modal title="Add image URL" onClose={onClose}><UrlContent onAdd={onAdd} /></Modal>;
}

function UrlContent({ onAdd }: { onAdd: (url: string) => Promise<void> }): JSX.Element {
  const closeModal = useContext(ModalCloseContext);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = url.trim();
    if (!value) { setError("Enter an image URL."); return; }
    setBusy(true);
    setError("");
    try { await onAdd(value); closeModal(); }
    catch (cause) { setError(errText(cause)); setBusy(false); }
  };
  return (
    <form onSubmit={submit}>
      <label className="field">Image URL<input autoFocus type="url" required value={url} onChange={event => setUrl(event.target.value)} placeholder="https://example.com/image.jpg" /></label>
      {error ? <p className="modal-error" role="alert">{error}</p> : null}
      <div className="modal-actions"><button className="btn btn-secondary" type="button" onClick={closeModal}>Cancel</button><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Adding…" : "Add image"}</button></div>
    </form>
  );
}
