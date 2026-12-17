import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { ChevronDown, ChevronUp, FileText, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Project } from "../api";
import { dur, ease, springSnappy } from "./motion";
import { cx } from "./util";

const menuVariants: Variants = {
  closed: { opacity: 0, scale: 0.95, y: -4 },
  open: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.18, ease: ease.out, staggerChildren: 0.025, delayChildren: 0.02 } },
  exit: { opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.12, ease: ease.exit } },
};

const menuFadeVariants: Variants = {
  closed: { opacity: 0 },
  open: { opacity: 1, transition: { duration: dur.state, ease: ease.out } },
  exit: { opacity: 0, transition: { duration: dur.exit, ease: ease.exit } },
};

const itemVariants: Variants = {
  closed: { opacity: 0, y: -4 },
  open: { opacity: 1, y: 0, transition: { duration: dur.state, ease: ease.out } },
};

const itemFadeVariants: Variants = {
  closed: { opacity: 0 },
  open: { opacity: 1, transition: { duration: dur.state, ease: ease.out } },
};

interface ProjectSwitcherProps {
  projects: Project[];
  active: Project;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onBrief: () => void;
}

export function ProjectSwitcher({ projects, active, onSelect, onCreate, onBrief }: ProjectSwitcherProps) {
  const reduced = useReducedMotion();
  const menuMotion = reduced ? menuFadeVariants : menuVariants;
  const itemMotion = reduced ? itemFadeVariants : itemVariants;
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    menu.current?.querySelector<HTMLElement>(".current, button")?.focus();
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const arrowNav = (event: React.KeyboardEvent) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key) || !menu.current) return;
    event.preventDefault();
    const buttons = [...menu.current.querySelectorAll<HTMLElement>("button")].filter(button => getComputedStyle(button).display !== "none");
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (at + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <div className="project-switcher" ref={wrap}>
      <button ref={trigger} type="button" className="project-trigger" title={active.name} aria-label={`Switch project: ${active.name}`} onClick={() => setOpen(value => !value)} aria-expanded={open} aria-haspopup="menu">
        <span className="project-name">{active.name}</span>
        {active.status === "archived" ? <span className="badge">Archived</span> : null}
        {reduced
          ? (open ? <ChevronUp className="chevron" size={16} strokeWidth={1.75} aria-hidden /> : <ChevronDown className="chevron" size={16} strokeWidth={1.75} aria-hidden />)
          : <motion.span animate={{ rotate: open ? 180 : 0 }} transition={springSnappy} style={{ display: "inline-flex" }}>
            <ChevronDown className="chevron" size={16} strokeWidth={1.75} aria-hidden />
          </motion.span>}
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div ref={menu} className="project-menu" role="menu" aria-label="Projects" variants={menuMotion} initial="closed" animate="open" exit="exit" onKeyDown={arrowNav}>
            {projects.map(project => (
              <motion.button
                key={project.id}
                type="button"
                role="menuitem"
                variants={itemMotion}
                className={cx("project-menu-item", project.id === active.id && "current")}
                onClick={() => {
                  setOpen(false);
                  if (project.id !== active.id) onSelect(project.id);
                }}
              >
                <span>{project.name}</span>
                <small>{project.status}</small>
              </motion.button>
            ))}
            <motion.button type="button" role="menuitem" className="project-menu-item mobile-project-brief" variants={itemMotion} onClick={() => { setOpen(false); onBrief(); }}><FileText size={16} strokeWidth={1.75} aria-hidden />Project brief</motion.button>
            <motion.div variants={itemMotion} className="project-menu-sep" aria-hidden />
            <motion.button
              type="button"
              role="menuitem"
              variants={itemMotion}
              className="project-menu-item new-project"
              onClick={() => {
                setOpen(false);
                onCreate();
              }}
            >
              <Plus size={16} strokeWidth={1.75} aria-hidden />
              New project
            </motion.button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
