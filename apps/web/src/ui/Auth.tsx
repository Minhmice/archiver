import { useState, type JSX } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Heart, LoaderCircle } from "lucide-react";
import "./auth.css";

export type AuthMode = "login" | "bootstrap" | "invite" | "share";

type AuthScreenProps = {
  mode: AuthMode;
  error: string;
  onSubmit: (mode: AuthMode, data: Record<string, string>) => Promise<void>;
  onMode: (mode: "login" | "bootstrap") => void;
};

const submitLabels: Record<AuthMode, { idle: string; busy: string }> = {
  login: { idle: "Sign in", busy: "Signing in..." },
  bootstrap: { idle: "Create workspace", busy: "Creating workspace..." },
  invite: { idle: "Join team", busy: "Joining team..." },
  share: { idle: "Continue as guest", busy: "Joining project..." },
};

export function AuthScreen({ mode, error, onSubmit, onMode }: AuthScreenProps): JSX.Element {
  const [values, setValues] = useState<Record<string, string>>({ email: "", password: "", name: "" });
  const [submitting, setSubmitting] = useState(false);
  const reduceMotion = useReducedMotion();
  const isEntry = mode === "invite" || mode === "share";
  const variants = {
    hidden: { opacity: 0, y: reduceMotion ? 0 : 18 },
    visible: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0.18 : 0.42, ease: [0.16, 1, 0.3, 1] as const, staggerChildren: reduceMotion ? 0 : 0.11, delayChildren: reduceMotion ? 0 : 0.12 } },
  };

  return (
    <main className="auth-shell">
      <section className="auth-panel" aria-labelledby="auth-hero-title">
        <div className="auth-copy">
          <h1 id="auth-hero-title">Make room for<br /><em>good references.</em></h1>
          <p className="auth-lead">A calm, shared space for visual work, source files, and decisions that stay searchable.</p>
          <div className="auth-note"><span className="auth-status-dot" aria-hidden="true" />Protected workspace · Cookie sessions · Local-first ingest</div>
        </div>
        <motion.div
          className="auth-mood-stage"
          aria-hidden="true"
          initial="hidden"
          animate="visible"
          variants={variants}
        >
          <motion.div className="auth-mood-wrap auth-mood-wrap-back" variants={variants}>
            <article className="auth-mood-card auth-mood-card-back">
              <div className="auth-mood-chrome"><span>FIELD NOTES</span><span>04 / 12</span></div>
              <div className="auth-mood-art auth-mood-art-back"><span /><span /><span /></div>
              <div className="auth-mood-caption"><span>Soft geometry</span><span>01</span></div>
            </article>
          </motion.div>
          <motion.div className="auth-mood-wrap auth-mood-wrap-mid" variants={variants}>
            <article className="auth-mood-card auth-mood-card-mid">
              <div className="auth-mood-chrome"><span>SUMMER / STUDY</span><span>08</span></div>
              <div className="auth-mood-art auth-mood-art-mid"><span /><span /></div>
              <div className="auth-mood-caption"><span>Material language</span><span>02</span></div>
            </article>
          </motion.div>
          <motion.div className="auth-mood-wrap auth-mood-wrap-front" variants={variants}>
            <article className="auth-mood-card auth-mood-card-front">
              <div className="auth-mood-chrome"><span>REFERENCE BOARD</span><span>LIVE</span></div>
              <div className="auth-mood-art auth-mood-art-front"><span /><span /><span /><span /></div>
              <div className="auth-mood-footer"><span>Campaign references</span><span className="auth-mood-reaction"><Heart size={13} strokeWidth={1.75} /> 24</span></div>
              <span className="auth-mood-copy">Copy PNG</span>
            </article>
          </motion.div>
        </motion.div>
      </section>

      <form
        className="auth-form"
        onSubmit={async event => {
          event.preventDefault();
          setSubmitting(true);
          try { await onSubmit(mode, values); }
          finally { setSubmitting(false); }
        }}
        aria-labelledby="auth-form-title"
      >
        <div className="auth-form-content">
          <h2 id="auth-form-title">{mode === "bootstrap" ? "Create lead account" : mode === "invite" ? "Accept invitation" : mode === "share" ? "Join shared project" : "Sign in"}</h2>
          {mode === "bootstrap" || isEntry ? (
            <label className="field">Name<input required autoComplete="name" value={values.name || ""} onChange={event => setValues({ ...values, name: event.target.value })} /></label>
          ) : null}
          {mode !== "share" && !isEntry ? (
            <label className="field">Email<input required type="email" autoComplete="email" value={values.email || ""} onChange={event => setValues({ ...values, email: event.target.value })} /></label>
          ) : null}
          {mode !== "share" ? (
            <label className="field">Password<input required type="password" minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} value={values.password || ""} onChange={event => setValues({ ...values, password: event.target.value })} /></label>
          ) : null}
          {error ? <p className="auth-error" role="alert">{error}</p> : null}
          <button className="btn btn-primary auth-submit" type="submit" disabled={submitting}>
            {submitting ? <LoaderCircle className="spin" size={16} strokeWidth={2} aria-hidden style={{ marginRight: 6 }} /> : null}
            {submitting ? submitLabels[mode].busy : submitLabels[mode].idle}
          </button>
          {!isEntry ? (
            <button className="btn btn-ghost auth-switch" type="button" onClick={() => onMode(mode === "login" ? "bootstrap" : "login")}>
              {mode === "login" ? "First time here? Create a workspace" : "Already have an account? Sign in"}
            </button>
          ) : null}
        </div>
      </form>
    </main>
  );
}

export function Splash(): JSX.Element {
  const reduceMotion = useReducedMotion();
  return (
    <motion.main
      className="splash-screen"
      role="status"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.32 }}
    >
      <motion.span
        className="splash-mark"
        aria-hidden="true"
        animate={reduceMotion ? { opacity: 1 } : { scale: [1, 1.045, 1], opacity: [0.82, 1, 0.82] }}
        transition={reduceMotion ? undefined : { duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
      >AV</motion.span>
      <p>Opening your vault...</p>
    </motion.main>
  );
}
