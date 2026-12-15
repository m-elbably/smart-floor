# Assistant design decisions

These decisions explain the boundaries in the [architecture](architecture.md). Revisit them when the underlying constraint changes.

| Decision | Rationale and trade-off |
| --- | --- |
| Share editor actions and derive walls from room polygons | Manual and approved rooms have the same representation and undo path. A new domain operation needs a validated editor action before it can become a tool. |
| Separate project creation from each room approval | One preview has one effect. Users can inspect the active project and floor between steps. Creating a project has no undo step. |
| Read current state and revalidate after approval | The canvas stays editable during a turn. A change can cost another request, but a stale preview should never be applied to a different design. |
| Store explicit room facts separately from recent messages | Bounded history can lose earlier answers. A scoped, revision-bound brief survives clarification and can be reconstructed after restart. Any change of design may require a fresh brief. |
| Keep conversation data local and cloud consent temporary | Remembering a checked model reduces setup work. A remembered selection grants no authority to send data. Local backups must be protected like the design. |
| Isolate provider transport | LM Studio uses native loopback in Neutralino. Cloud adapters use fixed HTTPS endpoints and scoped credentials. See [contracts](provider-contracts.md). |
| Choose forms deterministically and render a small catalog | Missing fields already identify the appropriate form. A local choice costs no inference, works offline and avoids executing generated markup. Supporting another form requires an explicit catalog and validation change. |
| Score provider behavior separately from application safety | A rejected invalid model call may demonstrate a successful guard and a failed task. [Evaluation](evaluation.md) records both outcomes. |
| Track product scope with stable feature IDs | The [master register](feature-register.md) retains moved, proposed and deferred work. The [roadmap](roadmap.md) orders it. Manual support and assistant access have independent evidence. |
| Cover existing editor operations in Phase 0 | A specified action belongs beside its manual equivalent. Computing a new arrangement comes later. The [acceptance criteria](acceptance.md) cover command reuse, transactional integrity and permissions. |
| Keep authorization independent of tool selection | A smaller offered set can reduce cost. It cannot grant authority. The [selection experiment](acceptance.md#tool-selection-and-authorization) requires separate dispatch checks. See the [comparison](evaluation.md#local-comparison-and-application-evidence). |
| Keep editor controls deterministic | [Local descriptors](../../src/ai/features/native/tasks.ts) bind real IDs and validated fields to a scoped draft. A matching command generates no extra inference. Only a fresh, approved preview executes. |
| Share commands and transactions | [Editor commands](../../src/editor/commands.ts) stage batches and floor stack changes before publishing. Approval rechecks current state. Settings, clipboard, history and native dialogs have separate effects. Close-time durability is tracked separately. |
| Keep provider state private | [Native wire adapters](provider-contracts.md) share consent, discovery limits, cancellation and normalized activity. Explicit selection never triggers a secret fallback. Offline HTTP checks qualify implementation. Live cloud acceptance remains pending. |
| Defer Antigravity activation | Its separate harness and callback authority require verified containment and a future permission boundary. See the [assessment](provider-contracts.md#antigravity-assessment). |
| Keep routing in the owning feature | The [task lifecycle](architecture.md#task-lifecycle) shares draft validation, corrections and typed transitions. Rectangle semantics, bounded provider continuation and direct user handoffs retain their own contracts. |
| Separate references from authority | Scoped entity IDs can survive an intervening edit through application-generated message details. Revalidate them against the current floor. A new review requires a fresh, single-use decision even if its text is identical. |
