# Independent builder check — GPT 6.0 Luna

The questions below preceded owner clarification. Five material choices were presented and answered; their resolutions are recorded in `../../superpowers/specs/2026-11-08-design-vault-rewrite-design.md`. Remaining implementation defaults are explicitly labeled for owner review in that document.

1. **What is the authentication and account-provisioning model?**  
   The design names sessions, memberships, share tokens, and roles, but does not define login, lead bootstrap, invitations, client identity, or whether share links are anonymous bearer access. This changes auth tables, middleware, extension credentials, WebSocket authorization, and revocation behavior.

2. **Are “project” and “campaign” the same entity, and what does asset deletion mean when assets are reused?**  
   Assets may be reused across campaigns, but deletion requests and trash scope are unspecified. Is deletion a campaign board-item removal, a project-scoped asset removal, or global asset deletion? This changes foreign keys, CAS reference counting, approval flow, restore behavior, and physical purge safety.

3. **What exact capabilities belong to each role, especially Task-giver?**  
   Task-giver permissions are described as “brief and review actions,” but those actions are not enumerated. The design also does not state who may archive, clone, restore, create snapshots, edit metadata, or manage sharing. This changes the server authorization matrix and required mutation tests.

4. **What happens when URL retrieval fails or remains pending?**  
   Does the system create a durable source-only asset, retain a failed ingest record, or reject the save entirely? Can such an item appear on the board, be searched, retried, or copied to Figma? This changes ingest state transitions, schema, UI behavior, retry semantics, and acceptance tests.

5. **What is the offline extension’s durability contract?**  
   The extension must remain responsive while offline or while the laptop is unavailable, but the design does not define whether it queues URLs, captured files, or both; local queue size/retention; authentication expiry; project selection; or behavior after permanent failure. This changes extension storage, upload protocol, encryption/privacy handling, and what “must not silently lose uploads” means.

6. **What is authoritative for board placement, and how are SQLite and Yjs reconciled?**  
   `board_items` exists in SQLite while Yjs may hold shared placement. The design does not define the canonical write path, persistence frequency, reconnect conflict resolution, or concurrent placement semantics. This changes the collaboration model, transaction boundaries, recovery behavior, and deterministic no-overlap placement implementation.

7. **What are trash retention and checkpoint restore semantics?**  
   No retention duration or purge policy is specified. It is also unclear whether a named checkpoint captures only layout, deletion state, membership, or all campaign metadata, and whether restore creates a new state or rewinds the campaign. This changes schema, purge workers, audit records, backup requirements, and restore tests.

8. **What are the supported media formats, size limits, quotas, and exact `normal`/`optimize` outputs?**  
   The modes define high-level preservation behavior but not accepted formats, maximum file/request size, per-project or disk quotas, optimization format/quality/dimensions, or whether an optimize ingest can later recover its original. This changes validation, Sharp processing, disk planning, CAS keys, UI errors, and Figma compatibility.

9. **What browser/OS/Figma matrix must the clipboard path support?**  
   “Supported browsers” and “Figma Web/Desktop” are not enumerated. The required behavior for WebP/AVIF conversion, clipboard permission denial, unsupported formats, and fallback errors is therefore unknown. This changes clipboard implementation and the required smoke-test matrix.

10. **What recovery targets and operating limits apply to the old laptop deployment?**  
    Backup candidates are listed, but no media volume, expected concurrent users, disk budget, backup frequency, recovery-point objective, recovery-time objective, or encryption-key recovery process is defined. These values change worker bounds, quota behavior, backup architecture, and whether the proposed deployment can meet durability claims.

11. **Which activity is ephemeral presence versus durable audit/activity history?**  
    “Uploading, voting, or approving” must be visible in realtime, while audit logs are relational, but retention, visibility, and event coverage are unspecified. This changes event schemas, WebSocket payloads, privacy exposure, and restart/replay behavior.

12. **What does archive and clone mean operationally?**  
    Archive is read-only, but the design does not specify who may archive/unarchive, whether clients can access archived campaigns, or whether clone copies placements, asset references, metadata, reactions, and history. This changes permissions, relational copy transactions, and board initialization.
