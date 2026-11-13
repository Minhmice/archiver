import { useState } from "react";
import type { AssistantEvent, AssistantPlan, OptionCard, SkillId, TaskStatus } from "@archiver/contracts";
import type { Actor, BoardItem, StudioEvent, StudioTask, StudioTaskDetail } from "../api";

const SKILLS: { id: SkillId; label: string; hint: string }[] = [
  { id: "y", label: "Ý", hint: "Làm rõ brief, đưa ra lựa chọn và lập plan" },
  { id: "soi", label: "Soi", hint: "Phân tích ảnh ở mức pixel, có bằng chứng" },
  { id: "noi", label: "Nối", hint: "Nối node, nhánh và snapshot workflow" },
  { id: "tao", label: "Tạo", hint: "Chuẩn bị và chạy yêu cầu tạo ảnh" },
  { id: "so", label: "So", hint: "So sánh phiên bản với brief đã duyệt" },
];

const STATUS_LABEL: Record<TaskStatus, string> = {
  queued: "Queued", planning: "Planning", awaiting_approval: "Awaiting approval", running: "Running", reviewing: "Reviewing",
  stopped: "Stopped", blocked: "Blocked", failed: "Failed", completed: "Completed",
};

const ACTIVE: TaskStatus[] = ["queued", "running", "reviewing"];
const RESUMABLE: TaskStatus[] = ["stopped", "blocked", "failed"];

export interface CreateTaskInput { brief: string; attachedAssetIds: string[]; conversationKind: "personal" | "group" }

export interface AssistantPanelProps {
  actor: Actor;
  archived: boolean;
  items: BoardItem[];
  tasks: StudioTask[];
  detail: StudioTaskDetail | null;
  busy: boolean;
  error: string;
  onCreate: (input: CreateTaskInput) => Promise<boolean>;
  onApprove: () => void;
  onCancel: () => void;
  onStop: () => void;
  onResume: () => void;
  onBranch?: (task: StudioTask) => void;
  onNewTask: () => void;
  onSelectTask: (id: string) => void;
}

function describe(event: AssistantEvent): string {
  switch (event.kind) {
    case "message": return `${event.role === "user" ? "You" : "Assistant"}: ${event.text}`;
    case "options_requested": return `Assistant asked ${event.cards.length} question${event.cards.length === 1 ? "" : "s"}`;
    case "options_answered": return "Options answered";
    case "plan_created": return `Plan revision ${event.plan.revision} drafted`;
    case "plan_approved": return `Plan revision ${event.approval.planRevision} approved`;
    case "tool_call": return `${event.tool}${event.ok ? "" : " (failed)"}: ${event.summary}`;
    case "provider_request": return `Provider request ${event.request.state.replace("_", " ")}`;
    case "preview_created": return "Preview created";
    case "review_created": return `Review created (${event.review.findings.length} findings)`;
    case "status_changed": return `Status changed from ${event.from} to ${event.to}`;
    case "stop_requested": return "Stop requested";
    case "resumed": return "Resumed";
    case "error": return `Error (${event.error.kind}): ${event.error.message}`;
    case "preview_saved": return "Preview saved to Moodboard";
  }
}

function pendingCards(events: StudioEvent[]): OptionCard[] {
  let cards: OptionCard[] = [];
  for (const { event } of events) {
    if (event.kind === "options_requested") cards = event.cards;
    else if (event.kind === "options_answered") cards = [];
  }
  return cards;
}

function PlanList({ title, values }: { title: string; values: string[] }) {
  if (values.length === 0) return null;
  return (<><dt>{title}</dt><dd><ul>{values.map(value => <li key={value}>{value}</li>)}</ul></dd></>);
}

function PlanCard({ plan, names, children }: { plan: AssistantPlan; names: Record<string, string>; children?: React.ReactNode }) {
  return (
    <article className="studio-card studio-plan" aria-label={`Plan revision ${plan.revision}`}>
      <h3>Plan · revision {plan.revision}</h3>
      <dl>
        <dt>Goal</dt><dd>{plan.goal}</dd>
        <dt>Intended use</dt><dd>{plan.intendedUse}</dd>
        <PlanList title="Must keep" values={plan.mustKeep} />
        <PlanList title="Flexible" values={plan.flexible} />
        <PlanList title="References" values={plan.references.map(ref => `${names[ref.assetId] ?? ref.assetId} (${ref.role})`)} />
        <PlanList title="Branches" values={plan.branches.map(branch => branch.summary)} />
        <PlanList title="Variants" values={plan.variants.map(variant => `${variant.label} × ${variant.count}`)} />
        <PlanList title="Evaluation criteria" values={plan.evaluationCriteria} />
        <dt>Models</dt><dd>{plan.chatModel} · {plan.imageModel} · {plan.runMode}</dd>
      </dl>
      {plan.warnings.length > 0 && <ul className="studio-warnings" aria-label="Plan warnings">{plan.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
      {children}
    </article>
  );
}

export function AssistantPanel(props: AssistantPanelProps) {
  const { actor, archived, items, tasks, detail, busy, error, onCreate, onApprove, onCancel, onStop, onResume, onBranch, onNewTask, onSelectTask } = props;
  const [brief, setBrief] = useState("");
  const [kind, setKind] = useState<"personal" | "group">("group");
  const [skills, setSkills] = useState<SkillId[]>([]);
  const [attached, setAttached] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [freeText, setFreeText] = useState<Record<string, string>>({});

  const names = Object.fromEntries(items.map(item => [item.assetId, item.name]));
  const task = detail?.task ?? null;
  const plan = detail?.plan ?? null;
  const cards = detail ? pendingCards(detail.events) : [];
  const canControl = !!task && (actor.role === "lead" || task.requestedBy === actor.id);
  const approved = !!task && task.approvedPlanRevision !== null;
  const awaitingApproval = !!task && !!plan && plan.revision !== task.approvedPlanRevision && !RESUMABLE.includes(task.status) && task.status !== "completed";
  const unknownOutcome = !!detail?.runs.some(run => run.status === "unknown_outcome");
  const statusLine = task
    ? `${STATUS_LABEL[task.status]} · Iteration ${task.iteration} · ${task.providerCallCount} provider call${task.providerCallCount === 1 ? "" : "s"}`
    : "Ready. Describe what to create.";

  const toggleChoice = (card: OptionCard, choiceId: string) => setAnswers(current => {
    const chosen = current[card.id] ?? [];
    const next = chosen.includes(choiceId) ? chosen.filter(id => id !== choiceId) : card.multiple ? [...chosen, choiceId] : [choiceId];
    return { ...current, [card.id]: next };
  });

  const answerLines = () => cards.flatMap(card => (answers[card.id] ?? []).map(id => {
    const choice = card.choices.find(value => value.id === id);
    return `${card.question} ${choice?.freeText ? freeText[card.id] ?? "" : choice?.label ?? id}`.trim();
  }));

  const editPlan = () => {
    if (!plan) return;
    setBrief([plan.goal, plan.intendedUse, ...answerLines()].filter(Boolean).join("\n"));
    setAttached(plan.references.map(ref => String(ref.assetId)).filter(id => id in names));
    onNewTask();
  };

  const create = async () => {
    const hint = skills.length ? `\n\n[Ưu tiên kỹ năng: ${SKILLS.filter(skill => skills.includes(skill.id)).map(skill => skill.label).join(", ")}]` : "";
    if (await onCreate({ brief: brief.trim() + hint, attachedAssetIds: attached, conversationKind: kind })) { setBrief(""); setAttached([]); }
  };

  return (
    <section className="studio-assistant" aria-label="AI assistant">
      <header className="studio-assistant-head">
        <h2>Trợ lý ảnh</h2>
        {tasks.length > 1 && (
          <div className="field studio-task-select">
            <label htmlFor="studio-task-select">Task</label>
            <select id="studio-task-select" value={task?.id ?? ""} onChange={event => onSelectTask(event.target.value)}>
              {!task && <option value="">New task</option>}
              {tasks.map(value => <option key={value.id} value={value.id}>{(value.plan?.goal ?? value.id).slice(0, 48)} · {STATUS_LABEL[value.status]}</option>)}
            </select>
          </div>
        )}
        {detail && <button className="btn btn-ghost btn-sm" type="button" onClick={onNewTask}>New task</button>}
      </header>

      <p className="studio-status" role="status" aria-live="polite">{statusLine}</p>
      {error && <p className="studio-error" role="alert">{error}</p>}
      {task?.status === "blocked" && <p className="studio-error" role="alert">Blocked: {task.error ?? "A provider, permission or system error stopped this task."}</p>}
      {task?.status === "failed" && <p className="studio-error" role="alert">Failed: {task.error ?? "The task failed."}</p>}
      {unknownOutcome && <p className="studio-error" role="alert">Unknown outcome: a provider request may have finished before the connection ended. It was not retried automatically; check the previews before resuming.</p>}

      {detail && (
        <ol className="studio-timeline" aria-label="Task timeline">
          {detail.events.map(entry => <li key={entry.id}>{describe(entry.event)}</li>)}
        </ol>
      )}

      {cards.map(card => (
        <fieldset className="studio-card studio-options" key={card.id}>
          <legend>{card.question}</legend>
          <div className="studio-chips">
            {card.choices.map(choice => (
              <button
                key={choice.id} type="button" className="studio-chip"
                aria-pressed={(answers[card.id] ?? []).includes(choice.id)}
                onClick={() => toggleChoice(card, choice.id)}
              >{choice.label}</button>
            ))}
          </div>
          {card.choices.some(choice => choice.freeText && (answers[card.id] ?? []).includes(choice.id)) && (
            <div className="field">
              <label htmlFor={`free-${card.id}`}>Your answer</label>
              <input id={`free-${card.id}`} type="text" value={freeText[card.id] ?? ""} onChange={event => setFreeText(current => ({ ...current, [card.id]: event.target.value }))} />
            </div>
          )}
        </fieldset>
      ))}

      {plan && (
        <PlanCard plan={plan} names={names}>
          {awaitingApproval && canControl && (
            <div className="studio-actions">
              <button className="btn btn-primary" type="button" disabled={busy || archived} onClick={onApprove}>Approve plan & run</button>
              <button className="btn btn-secondary" type="button" disabled={busy} onClick={editPlan}>Edit plan</button>
              <button className="btn btn-ghost" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
            </div>
          )}
        </PlanCard>
      )}

      {task && canControl && approved && (
        <div className="studio-actions" role="group" aria-label="Task controls">
          {ACTIVE.includes(task.status) && <button className="btn btn-danger" type="button" disabled={busy} onClick={onStop}>Stop task</button>}
          {RESUMABLE.includes(task.status) && <button className="btn btn-secondary" type="button" disabled={busy || task.status === "blocked"} onClick={onResume}>Resume</button>}
          {task.status !== "completed" && <button className="btn btn-ghost" type="button" disabled={busy || !onBranch} onClick={() => onBranch?.(task)}>Create branch</button>}
        </div>
      )}

      {!detail && (
        <div className="studio-composer" role="group" aria-label="New task">
          <div className="field">
            <label htmlFor="studio-brief">Brief</label>
            <textarea id="studio-brief" rows={4} value={brief} disabled={archived} placeholder="Ví dụ: một con mèo ngồi trên ghế, phong cách poster" onChange={event => setBrief(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="studio-kind">Conversation</label>
            <select id="studio-kind" value={kind} onChange={event => setKind(event.target.value === "personal" ? "personal" : "group")}>
              <option value="group">Project group</option>
              <option value="personal">Personal</option>
            </select>
          </div>
          <div role="group" aria-label="Skills" className="studio-chips">
            {SKILLS.map(skill => (
              <button
                key={skill.id} type="button" className="studio-chip" title={skill.hint}
                aria-pressed={skills.includes(skill.id)}
                onClick={() => setSkills(current => current.includes(skill.id) ? current.filter(id => id !== skill.id) : [...current, skill.id])}
              >{skill.label}</button>
            ))}
          </div>
          <ul className="studio-tray" aria-label="Attached references">
            {attached.map(id => (
              <li key={id}>
                <span>{names[id] ?? id}</span>
                <button className="icon-btn" type="button" aria-label={`Remove image: ${names[id] ?? id}`} onClick={() => setAttached(current => current.filter(value => value !== id))}>×</button>
              </li>
            ))}
          </ul>
          <div className="studio-picker" role="group" aria-label="Moodboard images">
            {items.filter(item => !attached.includes(item.assetId)).map(item => (
              <button key={item.id} className="btn btn-ghost btn-sm" type="button" aria-label={`Attach image: ${item.name}`} onClick={() => setAttached(current => [...current, item.assetId])}>+ {item.name}</button>
            ))}
          </div>
          <button className="btn btn-primary" type="button" disabled={busy || archived || !brief.trim()} onClick={() => void create()}>Create plan</button>
        </div>
      )}
    </section>
  );
}
