# Phase 0 acceptance criteria

Use the [feature register](feature-register.md) for product scope and the [native coverage matrix](native-coverage.md) for the status of each operation. These criteria describe what to verify. The [evaluation guide](evaluation.md) lists reproducible checks and their results.

## Acceptance gates

A design operation needs a working assistant path that produces the same editable result as the manual operation. Reserve direct user control for actions such as file selection, recovery and navigation. Record untested combinations separately.

| Gate | Scope | Evidence to collect |
| --- | --- | --- |
| 1 | Tool scope · A09–A10 | Exercise unknown, unoffered and stale operations. Compare selection cost with identical authorization checks. |
| 2 | Inspection · A11 | Check project, floor and entity identity, pagination, scope and returned units. |
| 3 | Garden · N11, N16 | Try Garden → 20m * 8m → It is garden! → Grass. Retain 160 m², require an explicit origin and create a zone with no room or walls. |
| 4 | Outdoor edits · N16–N17 | Verify polygon entry, layer order, pool depth, reshape, removal and site replacement. |
| 5 | Room properties · N10–N11, N14 | Exercise every room kind, name, finish, wall color and ceiling rule. Keep outdoor rooms distinct from zones. |
| 6 | Furniture · N23–N26 | Use the [operation criteria](native-coverage.md#furniture-acceptance-by-operation) and [sofa walkthrough](#sofa-acceptance-walkthrough). Verify each catalog definition, variant and mount, local recents and favorites. |
| 7 | Construction · N12–N13, N15, N18–N21, N32 | Verify wall, opening and shape changes, host refits, dependency disclosure, rejection and inverse edits. Exercise [room-scoped openings](../../src/ai/features/native/openingPlacement.check.ts), plan picking, highlight cleanup and blocked midpoint handling. |
| 8 | Templates and selection · N27–N31 | Verify empty and furnished stamps, batch edits, transforms, clipboard and ID mapping. |
| 9 | Floors and stairs · N06–N09, N22 | Check the stack, stairs and active floor after success, undo, redo and injected failures. |
| 10 | Workspace and files · N02–N05, N26, N28, N33–N34, N36–N42 | Exercise navigation, measurement, settings, history, handoffs, cancellation, persistence and recovery. |
| 11 | Provider contract | Isolated credentials, bounded discovery, cancellation, usage and typed capability states pass shared tests. |
| 12 | OpenAI | Responses and Chat Completions pass native call, association and continuation checks. |
| 13 | Claude | Messages, version headers, ordered tool results and signed blocks pass. |
| 14 | Gemini | Native tools, safety stops, usage and signatures pass. |
| 15 | Antigravity | Record official evidence of isolation or keep disabled with the blocker. |
| 16 | Configuration | Explicit composer switching, reasoning options and refreshed consent preserve tasks and expire old grants. |
| 17 | Acceptance | Compare deterministic and live evidence, run security, fault, restart and offline regressions. |
| 18 | Release preparation | Verify tracking, public docs, links, packages and manual evidence. Independent review and user acceptance remain separate. |

## Sofa acceptance walkthrough

Use two synthetic projects. In the first, create an empty 6 × 5 m Reception with corners at (0, 0) and (6, 5). Put a second room with the same label on another floor. Keep another instance of the chosen model in the second project.

1. Send **“I need to add a sofa”**. The passing outcome is a set of selectable local cards identical to the editor’s `search('sofa')` results. Examples include the two-seat, three-seat and sectional sofas. Do not hardcode the result count. No room form, recommendation, design change or selection by the model.
2. Select the two-seat card, choose Reception on the active floor, then type “center at X = 3 m, Y = 2 m, rotated 90 degrees”. Repeat with details supplied before the card choice and with keyboard-only entry. Confirm that selection, dimensions and angle survive follow-ups and reopening an unfinished task. A historical card cannot submit.
3. Review the selected definition, room, point, angle and rotated footprint. At unit scale the current 1.60 × 0.90 m sofa spans 0.90 × 1.60 m in plan after rotation. Verify no change to entities, selection, history, settings or recents on preview, cancellation or rejection. Move the target room manually before approval and require a new review.
4. On a fresh valid review, approve once and repeat the callback. Expect one editable instance, one command and one receipt. Undo and redo in the same session. Save and reopen to verify the transform and ID. Verify the other floor and project remain unchanged. Restoring a transcript must never restore approval.
5. Add a second identical sofa on the same floor. Request a move without identifying which one. Require a choice, then move, rotate, resize within the definition limits and remove the chosen instance in separate reviews. Undo and redo each edit. Switch projects, floors and threads during pending reviews and reject each stale action. Inject write failures and verify unchanged data and history.

## Native coverage gate

For every [matrix row](native-coverage.md), record the ID, concrete subtype or source ID, verb, manual fixture, assistant outcome, evidence and any gap. Compare operations available through toolbars, canvas gestures, shortcuts, Inspector, selection and 3D controls. Reconcile against the live editor lists on every coverage run. A newly introduced subtype or verb without a case keeps the affected row open.

| Scope | Required evidence for completion |
| --- | --- |
| N01–N09 | Isolated project and floor lifecycle, including stack order, duplication, rollback and changes of active scope. Keep project creation’s documented undo limitation visible. |
| N10–N17 | Each room kind, supported shape and property, every zone kind including Pool depth, site edits, derived walls and outdoor distinctions. A Garden conversation must retain its measurements through a surface choice. |
| N18–N22 | Both free segment kinds, supported door and window presets and custom settings, each valid host, refits, deletion effects and every stair kind. |
| N23–N28 | Compare the union of catalog pages to the runtime manifest by ID. Verify category, metadata, thumbnail or fallback, all supported variants, placement and instance edits on appropriate fixtures. Test built-in and user templates, including child identity and undo. |
| N29–N35 | Single and mixed selections, transforms, copy and removal for each supported entity table, history, display units, measurements and summary parity. |
| N36–N42 | Views, navigation, settings, each export format and scope, project transfer, save and recovery. Document the exact user-only step and exercise cancellation for every necessary handoff. |

Count passing, failing and untested cases separately for each verb. A single sofa, room or Grass example cannot close its family. Every design mutation must also pass the [common verification](#verification) below. Record genuine editor limitations explicitly and keep unresolved design operations open.

## Tool selection and authorization

The [turn policy](../../src/ai/features/floor-planning/turn.ts) filters registered model functions and independently checks eligibility at dispatch. Recognized shortcuts and form submissions use local descriptors without inference. For unresolved input the provider can select one eligible workflow. Reject unknown choices, model-supplied field values, extra arguments, mixed calls and stale selections. A selection never grants approval.

1. Keep definitions beside each feature. Each descriptor declares a unique operation name, read or mutation effect, eligible scopes, input schema, required facts, validation, preview and result shape. Compose the local registry from these descriptors. Reject collisions at startup. Discovery can return safe names and explanations without returning app state.
2. First determine eligible operations from trusted state, user intent, explicit target, scope, connection capability, recovery status and active task. A known task constrains routing. Ambiguous requests get a local question. A read cannot enable a write. A model suggestion cannot widen this set.
3. Offer the smallest relevant subset. On Home, offer inspection and project creation together from the start. The model interprets the request and asks for a missing name or unclear intent. Creation requires a separate review and is unavailable inside an open project. A room brief can expose room inspection and one eligible action. A sofa query can expose catalog search. Expose placement only after the ID and required facts are resolved. Use bounded pages instead of embedding the manifest. Missing details invoke local forms without a tool-selection inference call.
4. Check membership again **at dispatch**, even if a provider returns valid JSON for a registered but unoffered tool. Bind the request to the offered set, then independently verify the current allowlist, schema, feature, permissions, IDs, project, thread, floor, revision and settings. Refuse on mismatch. The application alone decides whether a review is available. Never expose an approval or direct execution tool.
5. Rebuild consent before sending a newly expanded scope. Keep history opt-in and local-only routing strict. Honor existing request, byte and retry budgets. After a successful edit, stop inference and display the application receipt. Never retry an uncertain mutation.

**Evaluation.** Compare the current full list against deterministic feature filtering with identical eligibility and dispatch guards in both arms. Use clean projects, the same model, settings and prompts, and five or more repetitions per core scenario. Include mixed-domain, ambiguous, unsupported, read-only, wrong-floor, stale-ID, injected unoffered-call and manual-drift cases. Count correct inclusion, wrong omissions, leaked definitions, request bytes, tokens where available, inference calls, clarification repeats, semantic matches, final state, median and P95 latency. Report mock and live results separately. Filtering can become the default only with zero authorization escapes or unintended changes, no loss of required operations or scenario success and a measured payload or latency benefit. Otherwise keep the validated baseline and investigate missed intents. Never fall back to an unrestricted tool list.

## Task, preview and approval

Check the [session](../../src/ai/conversation/session.ts) and versioned task across turns. Preserve explicit facts, unit, identity and revision across form and language turns. Never reinterpret a confirmed asset or surface after provider switching. Restore only compatible requirements with a fresh handle. Unavailable options need clarification. An old brief cannot gain a new meaning on upgrade.

Use the [restricted renderer](a2ui.md). New features need registered, allowlisted layouts and actions. Reuse fields and validation, keeping entity logic out of Vue. Text is an alternative. Submitting details may request review but cannot approve. Represent zones with real kinds and polygons. A garden label belongs to the conversation unless a stored field exists.

Prepare an immutable, detached preview using editor computations. Include all targets, indirect changes, warnings, units and the undo boundary. Do not use drag previews that write to the live store. Revalidate after explicit approval and compare the full normalized effect, including hidden dependencies. If it changed, discard approval. Execute once via the existing command or transaction path. Publish state and history only on success. Keep the application receipt authoritative. If a summary fails, offer inspection without replaying the command.

## Verification

For each operation, add adjacent deterministic checks and run the [evaluation guide](evaluation.md). Each change must pass its [matrix cases](native-coverage.md) plus the following.

- Compare the manual and approved results on identical synthetic data. Check detached preview, zero mutations on rejection, cancellation or form submission, duplicate suppression, scope changes, manual intervention and stale approvals.
- Verify command failure, undo and redo failure, rollback uncertainty, Home and editor recovery, save, native restart and design-only transfer. Keep existing history and project isolation rules. Failed transactions must never publish a partial design.
- Exercise malformed measurements and unsupported units, geometry precision, text and date validation, privacy and credential storage, consent scope, request limits and misleading model summaries. Retain all existing checks.
- Run type checking, deterministic conversations, form and wire checks, packaging and focused offline manual regression. Inspect both themes at 1400 × 900 and 1024 × 640. Keep live provider results separate from mock checks. No paid testing without explicit authorization.
- Record actual evidence against the stable ID. Keep open risks visible, including close-time save behavior. Packaging alone does not establish a platform pass.
