import { AnimatePresence, motion, type Variants } from "framer-motion";
import { ChevronDown, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Project } from "../api";
import { dur, ease } from "./motion";
import { cx } from "./util";

const menuVariants: Variants = {
  closed: { opacity: 0, scale: 0.96 },
  open: { opacity: 1, scale: 1, transition: { duration: dur.state, ease: ease.out, staggerChildren: 0.03, delayChildren: 0.04 } },
  exit: { opacity: 0, scale: 0.97, transition: { duration: dur.exit, ease: ease.exit } },
};

const itemVariants: Variants = {
  closed: { opacity: 0, y: -4 },
  open: { opacity: 1, y: 0, transition: { duration: dur.state, ease: ease.out } },
};

interface ProjectSwitcherProps {
  projects: Project[];
  active: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

/** Brand trigger + project menu. Scales from top-left, items stagger; closes on outside pointer, Escape, or choice. */
export function ProjectSwitcher({ projects, active, onSelect, onCreate }: ProjectSwitcherProps) {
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
    // capture: canvas cards stopPropagation on pointerdown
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
    const buttons = [...menu.current.querySelectorAll<HTMLElement>("button")];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (at + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <div className="brand-wrap" ref={wrap}>
      <button ref={trigger} type="button" className="brand" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-haspopup="menu">
        <span className="brand-mark">A</span>
        <span className="brand-name">Archiver</span>
        <ChevronDown className="chevron" size={16} strokeWidth={1.75} aria-hidden />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div ref={menu} className="project-menu" role="menu" aria-label="Projects" variants={menuVariants} initial="closed" animate="open" exit="exit" onKeyDown={arrowNav}>
            {projects.map(project => (
              <motion.button
                key={project.id}
                type="button"
                role="menuitem"
                variants={itemVariants}
                className={cx("project-menu-item", project.id === active && "current")}
                onClick={() => {
                  setOpen(false);
                  if (project.id !== active) onSelect(project.id);
                }}
              >
                <span>{project.name}</span>
                <small>{project.status}</small>
              </motion.button>
            ))}
            <motion.div variants={itemVariants} className="project-menu-sep" aria-hidden />
            <motion.button
              type="button"
              role="menuitem"
              variants={itemVariants}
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
