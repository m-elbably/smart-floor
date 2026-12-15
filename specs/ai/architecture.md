# Assistant architecture

The assistant works on the same editable project as the manual tools. The canvas remains available during inference. A model can request an operation from a small registry. The application owns geometry, review and execution.

## Module boundaries

| Module | Responsibility |
| --- | --- |
| [Workspace](../../src/ui/workspace/) and [assistant](../../src/ui/assistant/) | Compose the editor, navigation, inspector, transcript and review controls. Delegate persistence and provider requests to the session. |
| [Conversation](../../src/ai/conversation/) | Own project and thread scope, drafts, connection state, disclosure, cancellation, interactive form lifetime and pending approval. |
| [Context](../../src/ai/context/context.ts) | Build a detached summary or an allowlisted inspection from the current project. Geometry is expressed in metres. |
| [Floor planning](../../src/ai/features/floor-planning/) | Define tools, parse requirements, select forms, validate arguments and prepare proposals. Keep feature policy here. |
| [Native features](../../src/ai/features/native/) | Own local intents, field descriptors, lookups, validations and adapters to editor commands. [Task routing](../../src/ai/features/native/tasks.ts) composes the families in explicit precedence order. |
| [Orchestration](../../src/ai/orchestration/orchestrator.ts) | Run the bounded tool loop, check freshness and duplicates, obtain approval, revalidate and dispatch. Receive policy from the feature without importing it. |
| [Providers](../../src/ai/providers/provider.ts) | Discover models, check tool support and normalize provider-specific requests and responses. Keep provider-specific endpoints, credentials and transport here. |
| [A2UI core](../../src/ai/a2ui/) and [Vue renderer](../../src/ui/a2ui/) | Validate envelopes and render registered layouts. Keep room rules, networking, SQL and command execution outside the renderer. |
| [Editor](../../src/editor/) and [database](../../src/db/) | Own commands, geometry, selection, SQLite transactions, conversation records and autosave. The editor works independently of AI. |

## From message to edit

1. The [session](../../src/ai/conversation/session.ts) checks the current scope and latest message. The [room task](../../src/ai/features/floor-planning/roomTask.ts) merges explicit facts for a single rectangle. Missing values can produce a local question and an [interactive form](a2ui.md). A complete brief can continue to provider review.
2. The session builds fresh state and selects bounded [history](../../src/ai/conversation/history.ts). It checks [cloud consent](../../docs/privacy.md#cloud-requests) before a cloud turn. The [turn policy](../../src/ai/features/floor-planning/turn.ts) supplies instructions, tools and semantic checks.
3. The [registry](../../src/ai/features/floor-planning/registry.ts) supports read-only `get_current_project`, `create_project` on Home and `add_rectangular_room` in an open project. Invalid or extra fields fail validation. A mismatched room call can receive one correction before review. The orchestrator allows at most four tool calls across five provider requests with a cumulative 160 KiB outbound payload budget.
4. A valid change produces a temporary preview. Switching projects or floors, editing the design or changing relevant settings can invalidate it. Approval triggers fresh validation. Rejection and cancellation before dispatch leave the design unchanged.
5. Project creation writes the project and its ground floor together. Room creation uses the shared [room action](../../src/editor/rooms.ts). The [command layer](../../src/editor/commands.ts) stages entity edits and writes the revision in the same transaction. Successful execution advances history and schedules a save. The receipt records the application result. The application ends inference at the receipt. Reads and corrections retain their matching call definitions and ordered results until the turn ends.

## Capability routing

[Feature selection](acceptance.md#tool-selection-and-authorization) offers a subset of three model functions. [Native tasks](../../src/ai/features/native/tasks.ts) compose feature-owned descriptors. A local match resolves user facts, scoped IDs and missing fields before any inference. [Readers](../../src/ai/features/native/readers.ts) page through eight rows at a time. [Local review](../../src/ai/orchestration/local.ts) prepares the change twice, checks for intervening edits and applies only the fresh command after approval. SQL history commands include reversible floor changes. Settings, clipboard and user handoffs are separate. [Provider contracts](provider-contracts.md) cover native wire encoding, per-turn state and limits.

[Room labels and manual guidance](capabilities.md) share editor definitions. Resolve the subject separately from explicit names and placement references. A garden brief stays in the same scoped room task. The optional `outdoorOnly` constraint restricts form and text choices to an explicit outdoor room. Choosing a zone transfers measurements into a separate local task. The provider receives only the confirmed room fields for room proposals. A manual-only reply can mark the conversation tail so a subsequent size alone cannot start a room request. This marker carries no geometry or approval.

## Task lifecycle

1. **Resolve the turn.** The [connection registry](../../src/ai/conversation/connections.ts) owns checked combinations and session-only credentials. Only model-bound work requires readiness. The session checks the latest stored message before appending a turn. Local inspection can carry a current draft forward. A handoff, explicit cancellation or replacement ends that continuation. [Native routing](../../src/ai/features/native/tasks.ts) checks scoped references and offered choices before interpreting a bare noun as a new operation. A room named Pool can be selected during a finish edit. “Add pool” starts a zone.
2. **Collect facts.** Eight feature groups return typed start, reply or message intents. The [descriptor contract](../../src/ai/features/native/domain.ts) defines active fields, dependencies and a read or preparation function. Text replies and submitted form data pass through a common merge and validation step. A correction removes obsolete stored facts such as pool depth or an old asset variant. New hidden or unrecognized fields fail validation. The local plan either collects more facts, answers without a mutation or requests review. Only the current editable surface owns [form feedback](../../src/ai/a2ui/feedback.ts).
3. **Resolve references.** [Focus](../../src/ai/features/native/references.ts) stores at most one ID per floor entity family plus the latest family in existing v1 message details. It comes from successful application results. The session reads only the current thread tail and checks project, floor, revision and live membership. Short pronouns need compatible focus. A qualified reference such as “the previous sofa” can cross intervening edits when the tracked item still matches. Ambiguous choices require clarification. Display text never supplies authority.
4. **Review and dispatch.** [Approval](../../src/ai/conversation/approval.ts) gives each preview one pair of single-use callbacks. A late click cannot resolve a later preview with the same description. The local runner compares a fresh preparation with the original description and geometry before dispatch. Room proposals keep their own semantic checks and model continuation. Both paths record successful execution separately from the assistant reply. Rejection, expiry and failed execution cannot be retried by replaying historical controls.

To add a native operation, define its grammar, fields and adapter in the owning family. Register a new family only if the operation has no existing home. Add domain tests and a [lifecycle case](../../src/ai/conversation/lifecycle.check.ts). A local descriptor grants no additional model functions. The [mixed workflow](../../src/ai/evaluation/mixed-conversation.ts) demonstrates transitions between the two paths.

## Geometry

The [measurement parser](../../src/ai/features/floor-planning/measurements.ts) supports bare metres, metre spellings, attached signs, leading decimals, dimension pairs, individual labels and explicit X/Y coordinates. See the [user guide](../../docs/ai-user-guide.md#measurements-and-review) for examples. The parser consumes the full turn, including prefixes and labelled corrections. It recognizes supported phrasing, explicitly delimited names, room references and measurement clauses. Unknown tokens require clarification. An unsupported unit requests clarification without replacing a valid pending brief. Text interpretation is limited. The preview is the final opportunity to check the interpreted measurements.

[Rectangle validation](../../src/ai/features/floor-planning/geometry.ts) checks finite coordinates, side lengths, representability and overlap with active-floor room interiors. Open-rectangle clipping allows corner and edge contact. For explicit adjacency, the named room must be unambiguous and share more than 1 mm of boundary on the requested side.

Each axis uses four times machine epsilon times the largest absolute coordinate of either shape on that axis, with a scale floor of one metre. Including both endpoints accounts for cancellation near zero. Comparisons fail closed when the bound reaches 0.1 nm. Coordinates remain unchanged. Walls are derived from polygons. These tests do not cover clearance from every editor object.

[Shared editor geometry](../../src/editor/geometry.ts) owns axis tolerances, segment tests, simplicity and positive-area overlap. Projected intersection error scales with edge slope. Rigid transforms retain unrounded coordinates. The editor's minimum drawable feature size stays separate from numerical contact tests.

## Persistence

[Schema migrations](../../src/db/migrations.ts) add scoped conversations and versioned message details in SQLite v2. A Home conversation can become associated with its newly created project. A compatible unfinished task at the thread tail can reconstruct a new form after restart. Saved messages cannot restore an executable proposal, cloud consent or a verified connection. See [choices and trade-offs](decisions.md).

When [a transaction](../../src/db/repo.ts) cannot confirm rollback, it blocks reads, writes and export on that connection and notifies its owner. Only the [active application database](../../src/db/sqlite.ts) can pause the workspace. The [store](../../src/editor/store.ts) records Home or the open project as the recovery destination, detaches selection and clears undo history. The session cancels pending work and discards stale approval and conversation state.

Explicit recovery retries rollback. If SQLite already ended the transaction, a new empty transaction must succeed before data can be read. Recovery reloads committed projects and conversations, reopens the previous project when applicable and reschedules saving. Separate import and test databases cannot trigger this workspace transition.

The editor preserves rollback and workspace restoration errors across dispatch. A failed project reload after successful database recovery returns to Home. [Transfer validation](../../src/export/validateProject.ts) reads supported project schemas without executing migrations on the uploaded file. Validate the complete set first, then insert remapped design rows in a single destination transaction. Settings and messages remain outside transfer.

The serialized saver records dirty generations. If a change arrives during a write, flush the newer generation before reporting success. Close waits for the save promise. A failure leaves the window open for retry. A forced exit, hung filesystem or failed storage device can still interrupt durability.
