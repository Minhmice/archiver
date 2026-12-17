import { useEffect, useState } from "react";
import type { AssistantEvent, AssistantPlan, OptionCard, SkillId, TaskStatus } from "@archiver/contracts";
import type { Actor, BoardItem, StudioAnswer, StudioEvent, StudioTask, StudioTaskDetail } from "../api";

const SKILLS: { id: SkillId; label: string; native: string; hint: string }[] = [
  { id: "y", label: "Brief & Plan", native: "Ý", hint: "Clarify the brief, offer choices and draft the plan." },
  { id: "soi", label: "Image Inspection", native: "Soi", hint: "Inspect images at pixel level and cite evidence." },
  { id: "noi", label: "Workflow & Graph", native: "Nối", hint: "Connect nodes, branches and workflow snapshots." },
  { id: "tao", label: "Image Generation", native: "Tạo", hint: "Prepare and run image generation requests." },
  { id: "so", label: "Compare & Next Steps", native: "So", hint: "Compare versions with the approved brief and suggest what to do next." },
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
  projectRole: Actor["role"];
  archived: boolean;
  items: BoardItem[];
  tasks: StudioTask[];
  activeId: string | null;
  detail: StudioTaskDetail | null;
  attached: string[];
  busy: boolean;
  error: string;
  notice: string;
  syncError: string;
  onAttachedChange: (ids: string[]) => void;
  onCreate: (input: CreateTaskInput) => Promise<boolean>;
  onAnswer: (answers: StudioAnswer[]) => Promise<boolean>;
  onApprove: () => void;
  onCancel: () => void;
  onStop: () => void;
  onResume: () => void;
  onBranch: (task: StudioTask) => void;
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
    case "preview_saved": return "Preview saved to Reference Board";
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
  const { actor, projectRole, archived, items, tasks, activeId, detail, attached, busy, error, notice, syncError, onAttachedChange, onCreate, onAnswer, onApprove, onCancel, onStop, onResume, onBranch, onNewTask, onSelectTask } = props;
  const [brief, setBrief] = useState("");
  const [kind, setKind] = useState<"personal" | "group">("group");
  const [skills, setSkills] = useState<SkillId[]>([]);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [freeText, setFreeText] = useState<Record<string, string>>({});

  const names = Object.fromEntries(items.map(item => [item.assetId, item.name]));
  const task = detail?.task ?? null;
  const plan = detail?.plan ?? null;
  const loading = !detail && !!activeId;
  const cards = detail ? pendingCards(detail.events) : [];
  const canControl = !!task && (projectRole === "lead" || task.requestedBy === actor.id);
  const approved = !!task && task.approvedPlanRevision !== null;
  const awaitingApproval = !!task && !!plan && plan.revision !== task.approvedPlanRevision && !RESUMABLE.includes(task.status) && task.status !== "completed";
  const unknownOutcome = !!detail?.runs.some(run => run.status === "unknown_outcome");
  const statusLine = task
    ? `${STATUS_LABEL[task.status]} · Iteration ${task.iteration} · ${task.providerCallCount} provider call${task.providerCallCount === 1 ? "" : "s"}`
    : loading ? "Loading task…" : "Ready. Describe what to create.";

  useEffect(() => { setAnswers({}); setFreeText({}); }, [task?.id]);

  const problems = cards.flatMap(card => {
    const chosen = answers[card.id] ?? [];
    if (chosen.length === 0) return [`Choose an answer for “${card.question}”.`];
    const needsText = card.choices.some(choice => choice.freeText && chosen.includes(choice.id));
    if (needsText && !(freeText[card.id] ?? "").trim()) return [`Describe your answer for “${card.question}”.`];
    return [];
  });

  const toggleChoice = (card: OptionCard, choiceId: string) => setAnswers(current => {
    const chosen = current[card.id] ?? [];
    const next = chosen.includes(choiceId) ? chosen.filter(id => id !== choiceId) : card.multiple ? [...chosen, choiceId] : [choiceId];
    return { ...current, [card.id]: next };
  });

  const answerLines = () => cards.flatMap(card => (answers[card.id] ?? []).map(id => {
    const choice = card.choices.find(value => value.id === id);
    return `${card.question} ${choice?.freeText ? freeText[card.id] ?? "" : choice?.label ?? id}`.trim();
  }));

  const apply = async () => {
    const payload: StudioAnswer[] = cards.map(card => {
      const choiceIds = answers[card.id] ?? [];
      const text = card.choices.some(choice => choice.freeText && choiceIds.includes(choice.id)) ? freeText[card.id] : undefined;
      return text === undefined ? { cardId: card.id, choiceIds } : { cardId: card.id, choiceIds, freeText: text };
    });
    if (!(await onAnswer(payload))) return;
    const answered = new Set(cards.map(card => card.id));
    setAnswers(current => Object.fromEntries(Object.entries(current).filter(([id]) => !answered.has(id))));
    setFreeText(current => Object.fromEntries(Object.entries(current).filter(([id]) => !answered.has(id))));
  };

  const editPlan = () => {
    if (!plan) return;
    setBrief([plan.goal, plan.intendedUse, ...answerLines()].filter(Boolean).join("\n"));
    onAttachedChange(plan.references.map(ref => String(ref.assetId)).filter(id => id in names));
    onNewTask();
  };

  const create = async () => {
    const picked = SKILLS.filter(skill => skills.includes(skill.id));
    const hint = picked.length ? `\n\n[Preferred skills: ${picked.map(skill => `${skill.native} (${skill.label})`).join(", ")}]` : "";
    if (await onCreate({ brief: brief.trim() + hint, attachedAssetIds: attached, conversationKind: kind })) { setBrief(""); setSkills([]); }
  };

  return (
    <section className="studio-assistant" aria-label="AI assistant">
      <header className="studio-assistant-head">
        <h2>Assistant</h2>
        {(detail || activeId) && <button className="btn btn-ghost btn-sm" type="button" onClick={onNewTask}>New task</button>}
      </header>

      {tasks.length > 0 && (
        <div className="field studio-task-select">
          <label htmlFor="studio-task-select">Task</label>
          <select id="studio-task-select" value={activeId ?? ""} onChange={event => onSelectTask(event.target.value)}>
            {!activeId && <option value="">New task</option>}
            {tasks.map(value => <option key={value.id} value={value.id}>{(value.plan?.goal ?? value.id).slice(0, 48)} · {STATUS_LABEL[value.status]}</option>)}
          </select>
        </div>
      )}

      <p className="studio-status" role="status" aria-live="polite">{statusLine}</p>
      {notice && <p className="studio-status" role="status">{notice}</p>}
      {syncError && <p className="studio-status" role="status">{syncError}</p>}
      {error && <p className="studio-error" role="alert">{error}</p>}
      {task?.status === "blocked" && <p className="studio-error" role="alert">Blocked: {task.error ?? "A provider, permission or system error stopped this task."}</p>}
      {task?.status === "failed" && <p className="studio-error" role="alert">Failed: {task.error ?? "The task failed."}</p>}
      {unknownOutcome && <p className="studio-error" role="alert">Unknown outcome: a provider request may have finished before the connection ended. It was not retried automatically; check the previews before resuming.</p>}
      {archived && <p className="studio-status">This campaign is archived. Tasks are read-only.</p>}

      {detail && (
        <ol className="studio-timeline" aria-label="Task timeline">
          {detail.events.map(entry => <li key={entry.id}>{describe(entry.event)}</li>)}
        </ol>
      )}

      {cards.length > 0 && (
        <div className="studio-questions" role="group" aria-label="Assistant questions">
          <p className="studio-hint">{canControl ? "Answer every question, then apply your answers to update the plan." : "Only the task owner or a Lead can answer these questions."}</p>
          {cards.map(card => (
            <fieldset className="studio-card studio-options" key={card.id} disabled={!canControl || archived || busy}>
              <legend>{card.question}</legend>
              <p className="studio-hint">{card.multiple ? "Choose one or more." : "Choose one."}</p>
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
          {canControl && problems.length > 0 && (
            <ul className="studio-hint studio-problems" id="studio-answer-problems" aria-label="Missing answers">
              {problems.map(problem => <li key={problem}>{problem}</li>)}
            </ul>
          )}
          {canControl && (
            <div className="studio-actions">
              <button className="btn btn-secondary" type="button" disabled={busy || archived || problems.length > 0} aria-describedby={problems.length > 0 ? "studio-answer-problems" : undefined} onClick={() => void apply()}>Apply answers</button>
            </div>
          )}
        </div>
      )}

      {plan && (
        <PlanCard plan={plan} names={names}>
          {awaitingApproval && canControl && (
            <>
              {cards.length > 0 && <p className="studio-hint" id="studio-approve-hint">Apply your answers before approving this plan.</p>}
              <div className="studio-actions">
                <button className="btn btn-primary" type="button" disabled={busy || archived || cards.length > 0} aria-describedby={cards.length > 0 ? "studio-approve-hint" : undefined} onClick={onApprove}>Approve plan & run</button>
                <button className="btn btn-secondary" type="button" disabled={busy} onClick={editPlan}>Edit plan</button>
                <button className="btn btn-ghost" type="button" disabled={busy || archived} onClick={onCancel}>Cancel</button>
              </div>
            </>
          )}
        </PlanCard>
      )}

      {task && canControl && approved && (
        <div className="studio-actions" role="group" aria-label="Task controls">
          {ACTIVE.includes(task.status) && <button className="btn btn-danger" type="button" disabled={busy || archived} onClick={onStop}>Stop task</button>}
          {RESUMABLE.includes(task.status) && <button className="btn btn-secondary" type="button" disabled={busy || archived || task.status === "blocked"} onClick={onResume}>Resume</button>}
          {task.status !== "completed" && <button className="btn btn-ghost" type="button" disabled={busy || archived} onClick={() => onBranch(task)}>Create branch</button>}
        </div>
      )}

      {!detail && !loading && (
        <div className="studio-composer" role="group" aria-label="New task">
          <div className="field">
            <label htmlFor="studio-brief">Brief</label>
            <textarea id="studio-brief" rows={4} value={brief} disabled={archived} placeholder="For example: a cat sitting on a chair, poster style" onChange={event => setBrief(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="studio-kind">Conversation</label>
            <select id="studio-kind" value={kind} onChange={event => setKind(event.target.value === "personal" ? "personal" : "group")}>
              <option value="group">Project group</option>
              <option value="personal">Personal</option>
            </select>
          </div>
          <div role="group" aria-label="Preferred skills (optional)">
            <p className="studio-hint">Preferred skills (optional)</p>
            <ul className="studio-skills">
              {SKILLS.map(skill => (
                <li key={skill.id} className="studio-skill">
                  <button
                    type="button" className="studio-chip" aria-pressed={skills.includes(skill.id)} aria-describedby={`studio-skill-hint-${skill.id}`}
                    onClick={() => setSkills(current => current.includes(skill.id) ? current.filter(id => id !== skill.id) : [...current, skill.id])}
                  >{skill.label} <span lang="vi">({skill.native})</span></button>
                  <p className="studio-skill-hint" id={`studio-skill-hint-${skill.id}`}>{skill.hint}</p>
                </li>
              ))}
            </ul>
          </div>
          <ul className="studio-tray" aria-label="Attached references">
            {attached.map(id => (
              <li key={id}>
                <span>{names[id] ?? id}</span>
                <button className="icon-btn" type="button" aria-label={`Remove image: ${names[id] ?? id}`} onClick={() => onAttachedChange(attached.filter(value => value !== id))}>×</button>
              </li>
            ))}
          </ul>
          <div className="studio-picker" role="group" aria-label="Reference Board images">
            {items.length === 0 && <p className="studio-empty">No images are ready on the Reference Board yet.</p>}
            {items.filter(item => !attached.includes(item.assetId)).map(item => (
              <button key={item.id} className="btn btn-ghost btn-sm" type="button" disabled={archived} aria-label={`Attach image: ${item.name}`} onClick={() => onAttachedChange([...attached, item.assetId])}>+ {item.name}</button>
            ))}
          </div>
          <button className="btn btn-primary" type="button" disabled={busy || archived || !brief.trim()} onClick={() => void create()}>Create plan</button>
        </div>
      )}
    </section>
  );
}
