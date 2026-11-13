# AI Studio + 9Router Image Assistant — Design

## 1. Status and scope

**Status:** Consolidated design after user review. Implementation has not started.

This design adds an AI Studio to `archiver`, an existing project-scoped visual reference vault. AI Studio is a separate tab from Moodboard. It lets project members build image-generation workflows, run them through 9Router, inspect previews, create follow-up branches, and save selected results to Moodboard.

This scope is **cloud-only**:

- Image generation/editing: `ag/gemini-3.1-flash-image` through `POST /v1/images/generations`.
- Assistant chat, vision, planning, skill routing and tool calls: `ag/gemini-3.8-flash-high` through `POST /v1/chat/completions`.
- Gateway: `https://9router.minhmice.com/v1`.
- Persistence: existing SQLite database plus disk/CAS media storage.
- No local GPU, Python ComfyUI engine, ComfyUI bridge, local checkpoint loading, LoRA, ControlNet or sampler runtime in this scope.

The design borrows ComfyUI's useful concepts—typed graph inputs/outputs, separate visual workflow and execution representation, snapshots, branches, preview events and lineage—but does not clone or embed ComfyUI.

## 2. Decisions already approved

### Product surface

- AI Studio is a separate tab alongside Moodboard.
- Each project has shared workflows, runs and previews.
- Lead, Designer and Task-giver can use AI Studio. Client cannot run the assistant or create AI output.
- Task-giver can run AI but cannot change Moodboard layout or delete assets, preserving existing project role boundaries.
- Individual and group assistant conversations both exist:
  - personal conversation: task owner controls it; Lead can stop it;
  - project group conversation: internal members can see it; task owner and Lead control its tasks.
- Closing the browser, losing connection or logging out does not stop server-side tasks.
- The assistant may run indefinitely and stops only when the task owner or Lead requests stop, or when a blocking provider/permission/system error prevents progress.
- There is no product-level iteration limit.
- Stopping prevents new requests. A request already sent to 9Router may still finish and may still incur provider cost.

### Preview and Moodboard

- Workflow and run history are durable.
- Generated images are previews first.
- Preview does not automatically become a Moodboard asset.
- User selects output and presses **Save to Moodboard**.
- Saved output keeps lineage to task, run, workflow snapshot and generating node.
- Old outputs and branches are not overwritten or silently deleted.

### Human approval

Human approves the **plan once**, not every API call:

1. Assistant asks only missing questions through contextual option cards.
2. Assistant creates a plan card.
3. User presses **Approve plan & run**.
4. Worker runs automatically in the background, reviews outputs and creates follow-up branches.
5. User can stop at any time and later choose outputs to save.

A task may be edited before approval. A material change after approval creates a new plan revision and requires approval again. Routine prompt refinement and follow-up generation inside the approved plan do not require another approval.

## 3. Verified 9Router capabilities

The following were tested against the supplied gateway and credentials during design research. These observations are not implementation tests.

| Claim | Evidence | Verdict | Remaining gap |
|---|---|---|---|
| `ag/gemini-3.8-flash-high` is a chat model | `GET /v1/models/info?id=ag%2Fgemini-3.8-flash-high` returned `{kind:"llm", endpoint:"/v1/chat/completions"}` | supports | Gateway returned `model: ag/gemini-3.8-flash` in a response; preserve requested and returned IDs separately. |
| Chat completion works | `POST /v1/chat/completions` returned HTTP 200 and `READY` | supports | Production timeout/retry/idempotency behavior remains to implement. |
| Function calling works | Vision request returned `finish_reason: "tool_calls"` and `record_analysis` JSON arguments | supports | Tool allowlist and argument validation are application responsibilities. |
| Vision works | Chat request with `data:image/png;base64,...` returned structured analysis of the generated cat/chair image | supports | Production image size/encoding limits need bounded implementation. |
| `ag/gemini-3.1-flash-image` generates | `GET /v1/models/info?id=ag%2Fgemini-3.1-flash-image` returned `{kind:"image", endpoint:"/v1/images/generations", capabilities:["textToImage"]}`; generation returned base64 image | supports | Exact production support for `n`, `size`, and formats is provider-dependent. |
| Image reference editing works | Second generation request with `image: data:image/png;base64,...` returned a 1024x1024 JPEG that preserved cat/chair and changed background | supports for observed request | Capability metadata only advertised `textToImage`; keep edit support behind runtime validation and report provider errors clearly. |
| API key can be used safely | Probe used Authorization header only | operational requirement | Rotate exposed key before production; new key must exist only in server environment/secret store. |

The worker should prefer `response_format=b64_json` or the documented binary query for controlled ingestion. It must normalize returned URL, base64 or binary responses to a validated image file before creating a preview record.

## 4. Product flow

```text
Project Moodboard
  → user attaches permitted reference assets to a task
  → AI Studio assistant reads project context and attached images
  → assistant asks contextual options when brief is underspecified
  → PlanCard shows goal, constraints, references, options and run mode
  → user clicks Approve plan & run
  → SQLite queue
  → background worker calls chat/image 9Router endpoints
  → preview saved to disk/CAS and run event persisted
  → assistant vision review
  → optional follow-up branch and next generation
  → user clicks Stop when finished
  → user selects preview
  → Save to Moodboard creates asset + placement + lineage
```

The assistant may inspect all readable project assets for context and search metadata/thumbnails. It may read pixels of project assets for analysis. It may use for generation only:

- assets explicitly attached to the task; and
- outputs created by that same task.

Backend validates this allowlist on every generation request. Prompt instructions alone do not grant reference-image access.

## 5. Assistant router and skill structure

The assistant is one persistent task-aware chat worker, not a new autonomous agent per skill. `ag/gemini-3.8-flash-high` chooses an allowlisted tool/skill and receives validated results.

The skill folder follows the useful structure of Impeccable (`SKILL.md` router plus on-demand `reference/` docs), without copying its UI-specific content, CLI, browser tools or build system:

```text
skills/anh/
├── SKILL.md
└── reference/
    ├── dinh-tuyen.md
    ├── y.md
    ├── soi.md
    ├── noi.md
    ├── tao.md
    ├── so.md
    ├── chat-luong.md
    └── loi-va-dung.md
```

Names are short Vietnamese IDs without accents for loader compatibility:

| ID | Display name | Responsibility |
|---|---|---|
| `anh` | Ảnh | Main router, task context and skill selection |
| `y` | Ý | Brief clarification, contextual options, must-keep vs flexible constraints, plan drafting |
| `soi` | Soi | Pixel-level image analysis with evidence, observations vs inference |
| `noi` | Nối | Workflow nodes, typed links, branches and snapshots |
| `tao` | Tạo | Image request preparation, 9Router job execution and preview recording |
| `so` | So | Version comparison against approved brief and next-step recommendations |

Search, asset lookup, image viewing/cropping, plan approval, task stop/resume, preview selection and Moodboard save are backend-controlled tools. A skill describes method; it does not grant permissions.

Skill quality rules:

- `y` asks only questions that can change output; it uses contextual options rather than a fixed long form.
- `soi` distinguishes visible observations, inference and recommendation; it names asset IDs/evidence.
- `noi` never overwrites another active branch; each material change snapshots the workflow.
- `tao` sends only backend-approved attached assets or same-task outputs.
- `so` compares against the approved plan, does not claim subjective quality as fact and explains why the next iteration changes.
- Router never runs shell, reads arbitrary files or changes project permissions/configuration.

Example option card:

```text
Bạn muốn con mèo mang tính cách nào?
[Ngáo ngơ] [Khôn lỏi] [Thông thái] [Tự mô tả]
```

Options are generated from the brief and current uncertainty; the example is not a fixed global menu.

## 6. Roles, conversations and task control

Existing server authorization remains authoritative:

- Lead: full AI Studio access, may stop any project task and save outputs.
- Designer: may create/edit/run tasks and save selected previews.
- Task-giver: may create/run tasks and save selected outputs, but cannot rearrange Moodboard or delete assets.
- Client: cannot use AI Studio; sees only assets permitted by existing project sharing rules.

Task records include:

- `task_id`, `project_id`, `conversation_id`, `requested_by`;
- personal/group conversation type;
- attached asset IDs;
- approved plan revision;
- workflow snapshot and current branch;
- run IDs and iteration number;
- `stop_requested`, status and timestamps;
- request IDs, returned model IDs, provider errors;
- preview IDs and analysis records.

Only task owner and Lead may change task direction or stop it. Internal project members can observe shared group tasks and previews. Different tasks never mutate each other's workflow snapshots.

Task statuses:

```text
queued → planning → awaiting_approval → running ↔ reviewing
running → stopped
running → blocked
running → failed
```

`completed` is reserved for an explicit user-ended task, not an assistant quality judgment. `blocked` covers auth/model/provider/permission failures and does not loop. Timeout with unknown provider outcome is recorded as `unknown_outcome`; worker does not blindly duplicate the request.

## 7. Human-in-the-loop UI

AI Studio contains:

- separate Studio tab beside Moodboard;
- node canvas with typed sockets and branches;
- assistant panel;
- project/group conversation switcher;
- skill option controls (`Ý`, `Soi`, `Nối`, `Tạo`, `So`);
- attached-reference tray;
- PlanCard;
- run timeline and preview gallery;
- task controls;
- Save to Moodboard action.

PlanCard fields:

- goal and intended use;
- must-keep constraints;
- flexible dimensions to explore;
- attached images and each image's role;
- proposed workflow/branches;
- requested output variants;
- evaluation criteria;
- models and run mode;
- warnings about unsupported or uncertain provider behavior.

Actions:

```text
[Approve plan & run] [Edit plan] [Cancel]
```

After approval, the panel shows current iteration, node/action, preview, evidence-based review, errors, and:

```text
[Stop task] [Resume] [Create branch] [Attach image] [Remove image]
[Save selected to Moodboard]
```

There is no per-image approval gate in automatic mode. Save to Moodboard remains an explicit human action.

## 8. Data model and queue

SQLite is the canonical source for workflow, task, run, approval, queue and lineage metadata. Image bytes remain on disk/CAS, not SQLite.

New/extended entities:

- `workflows`: project-scoped visual graph, revision and current branch metadata;
- `workflow_runs`: immutable graph/prompt snapshot, status, provider request metadata and logs;
- `assistant_conversations`: personal/group project conversation metadata;
- `assistant_tasks`: owner, mode, approved plan revision, attached asset allowlist, status and stop flag;
- `assistant_events`: append-only plan, approval, tool, provider, preview, error and control events;
- `generation_jobs`: durable queue item, run/task reference, payload hash, provider request state, retry/unknown-outcome state;
- `preview_outputs`: CAS reference, MIME/dimensions, task/run/node lineage, visibility and selected/saved status;
- `asset_lineage`: saved Moodboard asset → task/run/workflow/node/generation parameters.

Existing `assets`, `asset_variants`, `board_items`, project membership and CAS tables remain authoritative for Moodboard. A preview becomes a normal asset only through the existing authorized save/placement path.

Queue invariants:

- enqueue and task event are transactional;
- worker claims one job with a lease/heartbeat;
- restart reclaims expired leases;
- idempotency key prevents duplicate ingestion of the same known output;
- unknown provider outcome is not retried blindly;
- stop flag is checked before each new provider call and before follow-up branch creation;
- provider secret is read only from server environment/secret storage;
- prompts, workflow snapshots and logs contain no API key.

## 9. Workflow and node scope

The first node catalog is deliberately small:

- `PromptText`: positive/negative or structured brief text;
- `ReferenceImage`: attached asset or same-task output only;
- `OptionValue`: selected UI choice/number/string;
- `PromptCompose`: deterministic prompt assembly from connected inputs;
- `NineRouterImage`: calls the selected image model;
- `ImageReview`: sends permitted preview to chat vision tool for structured analysis;
- `Branch`: immutable follow-up source;
- `Preview`: stores a preview record;
- `SaveToMoodboard`: explicit human-triggered output action.

Optional local image processing nodes such as crop/resize/composite may be added only when required by an approved implementation slice. No ComfyUI-specific `MODEL`, `CLIP`, `LATENT`, sampler or checkpoint nodes are included in this cloud-only first scope.

The UI graph stores node positions, widgets, typed ports and edges. The execution representation stores resolved node inputs and task/run snapshot. The graph validator rejects missing nodes, incompatible ports and cycles before queueing.

## 10. Error, safety and cost behavior

- API key is never sent to browser or model context and must be rotated after the research key exposure.
- Project and role authorization is checked on chat context, asset reads, generation inputs, task control and Moodboard save.
- Attached-image allowlist is enforced server-side.
- Provider model IDs and returned model IDs are stored separately.
- The gateway's documented `response_format` forms (`url`, `b64_json`, binary query) are normalized and size-checked.
- Unsupported edit/reference behavior becomes a visible `blocked` error; the system does not silently drop the image.
- HTTP 401/403, invalid model, malformed tool args and provider 5xx errors are shown with actionable state. No infinite retry loop.
- A worker crash does not lose the durable task or preview already committed.
- A task can run indefinitely by user choice; the UI visibly shows iteration count and provider calls. This is an operational warning, not a hidden cap.
- User can stop; in-flight provider requests may still finish.

## 11. Delivery boundaries

1. **Foundation:** shared contracts, 9Router server adapter, secret handling, model discovery and capability validation.
2. **Durable queue:** SQLite task/run/job/preview records, worker lease/recovery, unknown-outcome handling and events.
3. **Assistant router:** `anh` skill structure, allowlisted tools, contextual options, plan generation and one-time approval.
4. **Studio UI:** separate tab, node graph, assistant panel, option cards, PlanCard, task timeline and preview gallery.
5. **Workflow execution:** small node catalog, attached-image enforcement, iterative branch execution and chat vision review.
6. **Moodboard integration:** explicit preview selection, authorized save, CAS media variants and lineage.
7. **Hardening:** role tests, queue restart tests, provider failure tests, image-reference tests, concurrency tests, UI/runtime smoke checks.

No code implementation starts until this consolidated spec is reviewed and approved. After approval, the next process step is `writing-plans`, and only then implementation.
