import { expect, test } from "vitest";
import { parseHTML } from "linkedom";
import type { Project } from "../api";

const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window, document, Element: window.Element, SVGElement: window.SVGElement, HTMLElement: window.HTMLElement, Node: window.Node, Event: window.Event, IS_REACT_ACT_ENVIRONMENT: true });
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ProjectSwitcher } = await import("./ProjectSwitcher");

test("project menu selects the chosen project and exposes the project brief", async () => {
  const projects: Project[] = [
    { id: "one", name: "Summer campaign with a long project name", status: "active", brief: "", role: "lead", revision: 1 },
    { id: "two", name: "Winter campaign", status: "archived", brief: "", role: "lead", revision: 1 },
  ];
  const selected: string[] = [];
  let briefs = 0;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container as unknown as HTMLElement);
  try {
    await act(async () => root.render(createElement(ProjectSwitcher, { projects, active: projects[0], onSelect: id => selected.push(id), onCreate: () => {}, onBrief: () => { briefs++; } })));
    const trigger = container.querySelector("button")!;
    expect(trigger.textContent).toContain(projects[0].name);
    await act(async () => trigger.click());
    await act(async () => (container.querySelectorAll('[role="menuitem"]')[1] as unknown as HTMLElement).click());
    expect(selected).toEqual(["two"]);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await act(async () => trigger.click());
    await act(async () => container.querySelector<HTMLElement>(".mobile-project-brief")!.click());
    expect(briefs).toBe(1);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
