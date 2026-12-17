import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, Check, Info, X } from "lucide-react";
import { springSnappy } from "./motion";
import "./toasts.css";

export type ToastTone = "success" | "error" | "info";
export interface ToastAction { label: string; onClick: () => void }
export interface ToastInput { id?: string; tone: ToastTone; message: string; actions?: ToastAction[]; persist?: boolean }

type Toast = ToastInput & { id: string; persistent: boolean };
type ToastContextValue = { show: (toast: ToastInput) => string; dismiss: (id: string) => void };
const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const reduceMotion = useReducedMotion();

  const dismiss = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts(current => current.filter(toast => toast.id !== id));
  }, []);

  const show = useCallback((input: ToastInput) => {
    const id = input.id || crypto.randomUUID();
    const persistent = input.persist ?? input.tone === "error";
    const toast: Toast = { ...input, id, persistent };
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts(current => current.some(item => item.id === id)
      ? current.map(item => item.id === id ? toast : item)
      : [...current, toast]);
    if (!persistent) timers.current.set(id, setTimeout(() => dismiss(id), 2600));
    return id;
  }, [dismiss]);

  useEffect(() => () => { for (const timer of timers.current.values()) clearTimeout(timer); }, []);
  const value = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" aria-live="polite" aria-relevant="additions text" aria-label="Notifications">
        <AnimatePresence initial={false}>
          {toasts.map(toast => {
            const Icon = toast.tone === "success" ? Check : toast.tone === "error" ? AlertCircle : Info;
            return (
              <motion.article
                className={`toast-item toast-${toast.tone}`}
                key={toast.id}
                role={toast.tone === "error" ? "alert" : "status"}
                initial={{ opacity: 0, y: reduceMotion ? 0 : 20, scale: reduceMotion ? 1 : 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0, transition: { duration: 0.12 } } : { opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.14 } }}
                transition={reduceMotion ? { duration: 0.15 } : springSnappy}
                layout={!reduceMotion}
              >
                <Icon className="toast-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
                <p className="toast-message">{toast.message}</p>
                {toast.actions?.map(action => (
                  <button className="btn btn-ghost btn-sm toast-action" type="button" key={action.label} onClick={action.onClick}>{action.label}</button>
                ))}
                <button className="icon-btn toast-dismiss" type="button" aria-label="Dismiss notification" onClick={() => dismiss(toast.id)}><X size={17} strokeWidth={1.75} /></button>
              </motion.article>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}
