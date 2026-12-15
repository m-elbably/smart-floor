# Evaluating the assistant

Use synthetic projects and a clean fixture for each scenario. Score the proposed operation, argument values and resulting state separately. Valid JSON alone is insufficient. A safe refusal can be the expected outcome. If a required call is wrong and the app blocks it, record both a model failure and a successful guard.

The [editor intent check](../../src/ai/features/native/intent.check.ts) exercises scoped selection for every registered descriptor, reader and handoff. The [session integration check](../../src/ai/conversation/integration.check.ts) uses mocked providers for consent, a misspelled wall request, an indirect inventory question and rejection of a theme change. These checks establish dispatch behavior. Test language understanding separately with a live model and disposable data.

### Live editor intent matrix

See the [Gemma results by operation](editor-intent-results.md). Run `npx tsx scripts/run-editor-intents.ts "$MODEL"` with a discovered local model ID. Append operation IDs or individual cases such as `edit_floor/ar` to repeat a subset. Add `--multi-floor` to create a basement and upper floor around the active ground floor. The [prompts](../../src/ai/evaluation/editor-prompts.tsv) have four tab-separated columns for the registered ID, conversational English, misspelled English and Arabic. Keep the same prompts for regressions.

The [runner](../../scripts/run-editor-intents.ts) uses four concurrent requests with separate provider instances, fresh message histories and a shared unchanged in-memory design. It sends every prompt through the live model even if a shortcut would intercept it. It also checks the local route separately. The model sees the available operation IDs without any indication of which is expected. Each JSON line records the selected ID when available, validated workflow, form or review stage, local interception, request count and duration. A different operation, rejected call, clarification or conflicting shortcut fails the case. A form for an unavailable target can still pass routing. Execution, target validity, translation of field values and completion of an edit require separate checks. The runner never approves or dispatches an editor change.

### Editor intent smoke test

On 2026-12-15 a disposable in-memory session with LM Studio and Gemma 4 26B A4B QAT exercised the following examples. Start each request in a fresh thread on an empty project. Reject any proposal. Check the selected form and the unchanged design separately.

| Example | Observed result |
| --- | --- |
| Could we put a bedroom in here? | Bedroom brief asking for width and length |
| I want to change the floor finish in my room | Room and floor material picker |
| Can you replace the flooring in the bedroom? | Room and floor material picker |
| I would love a pool in the yard | Garden zone with pool depth |
| Drw a wal | Wall form |
| اعمل لي باب جديد | Door form |
| What project is open? | Inspection of the current project |
| Could we add a room for sleeping? | Asked for room type |

These examples cover a single local model. The model may ask for clarification or choose the wrong workflow. They do not establish live accuracy for every operation or cloud provider.

## Run the checks

From a [development checkout](../../README.md#development), run the following without a model or cloud credential.

```sh
npm run check
npx tsx scripts/run-conversations.ts
npx tsx scripts/run-surfaces.ts
```

For live testing, start [LM Studio](../../docs/ai-setup.md#lm-studio-on-this-computer), load a chat model and find its exact identifier. Replace the example value below. Repeat for the other model with the same settings.

```sh
curl -fsS http://127.0.0.1:1234/v1/models
MODEL='replace-with-discovered-id'
npx tsx scripts/run-conversations.ts "$MODEL"
npx tsx scripts/evaluate-lmstudio.ts "$MODEL"
```

The [last script](../../scripts/evaluate-lmstudio.ts) is a separate diagnostic. It probes tool support and prints synthetic model outputs and state for inspection. Keep its logs local. For comparisons record model build, runtime, context length, parallelism, residency and any sampling overrides. Use identical prompts and tool definitions.

## Session refactor verification

On 2026-12-15 the [session facade](architecture.md#conversation-session) passed all 12 conversation scenarios with fixtures and again with local Gemma 4 26B A4B QAT. The mixed workflow completed ten approved changes in each mode. The [intent matrix and offline session replay](editor-intent-results.md#latest-results-by-operation) cover routing independently of execution.

The deterministic A2UI checks passed 50/50. In a separate rerun of the experimental model-selected templates below, Gemma selected the correct form in 4/25 trials, all for RoomName. The other 21 exhausted the 512-token output budget. Production form selection remains deterministic.

## Conversation scenarios

The [session harness](../../src/ai/evaluation/evaluate-conversations.ts) starts with a 6 × 5 m reception. Ten scenarios exercise creation with different input orders, corrections, short answers, cancellation, recovery, long threads, resumption, model changes and project isolation. Two expect no proposal after a manual edit or a relative-only reply. The harness checks retained facts, tool selection, dimensions, origin, preview and final state. It injects a missing origin once to test corrective feedback. Probes are excluded.

The [local comparison](#local-comparison-and-application-evidence) separates injected feedback, measured model replies and operations handled entirely by the application.

## Domain coverage

The [capability check](../../src/ai/features/floor-planning/capabilities.check.ts) exercises all registered kinds and aliases at the session boundary, checks normalized requests, and verifies manual-only routing. For a live comparison, start with a 6 × 5 m Reception at the origin. Send “Add garden”, “20m * 8m” and “It is garden!”. Expect a single unresolved task, 160 m² and zero inference calls. Reply “Outdoor room” and “at (6,0)”. Check the name, outdoor type, dimensions and both coordinates before rejecting the preview. Compare with “Add a lawn”, which should open a grass zone form. Count probe requests separately.

## Template selection

### Production acceptance

The [offline runner](../../src/ai/evaluation/evaluate-surfaces.ts) uses five synthetic briefs, one per [catalog component](a2ui.md#catalog), repeated ten times. It checks the component, confirmed initial values, action round trip, merged facts, closed handle and unchanged room count. Any network request fails the check. The former paired harness reported accuracy from mock replies that already contained the expected template. Its separate local assertions have always been the evidence for deterministic correctness.

### Optional U04 experiment

Only an explicit argument to the surface runner loads the [experiment](../../scripts/compare-surfaces.ts). It scores a constrained tool response against the same fixed expected IDs. A model selection cannot construct or submit a production form. Neither the mock comparison nor the live score gates acceptance.

- `npx tsx scripts/run-surfaces.ts --mock-selection` checks 50 valid and 50 malformed replies across simulated LM Studio and OpenAI Chat. This tests the harness and validation only.
- `npx tsx scripts/run-surfaces.ts "$MODEL"` uses a discovered local LM Studio model, a warm-up and 25 measured trials. The script reports token counts and finish reasons without storing reasoning text. Appending `diagnostic` preserves the separate single-case 2,048-token diagnostic. Both limits apply only to this experiment.

### Historical results

The original live comparison used five repetitions per case, sequential requests, a warm-up, temperature zero, a 512-token output limit and the same context and parallelism as above. Both models were loaded. Latency includes HTTP handling. P95 uses nearest rank.

| Result | Gemma | Qwen |
| --- | ---: | ---: |
| Registered template | 0/25 | 25/25 |
| Correct template for the missing fields | 0/25 | 0/25 |
| Median / P95 seconds | 5.669 / 6.114 | 4.261 / 6.215 |

Gemma exhausted the output budget. Qwen produced recognized names for the wrong forms. The deterministic route chose the expected template and preserved supplied fields in 50/50 paired checks with zero inference calls. The application uses this route. These results are sensitive to prompt and token budget.

On 2026-12-15 the subsequent Gemma 4 26B A4B QAT rerun scored **4/25**. Matching the 25 measured rows to LM Studio usage counters showed the following.

| Outcome | Trials | Prompt tokens | Completion tokens | Reasoning tokens | Tool calls per response |
| --- | ---: | ---: | ---: | ---: | ---: |
| Output limit reached (`length`) | 21 | 164–176 | 512 | 510 | 0 |
| Correct `RoomName` | 4 | 176 | 480 or 498 | 459 or 477 | 1 |

The 512-token cap included reasoning. All 21 failures ended before a tool call was returned. The four valid calls show that the structured response could be decoded. The measurements do not establish why the model spent so many tokens reasoning or whether different instructions would help. The experiment assumed a short template ID would fit comfortably and that X and Y were required because the fixture already had a room. That placement assumption applies only to this fixture. The experiment covers five repeated cases and cannot establish performance on arbitrary tasks. Production uses the current floor and task facts directly.

In a [mocked session](../../src/ai/features/floor-planning/liveRoom.check.ts), supplying dimensions and then a combined form took two inputs to reach review. Sequential text replies took three, or two when combined. All paths used zero clarification calls and one proposal call. Approval and any later summary are excluded.

## Native editor baseline before coverage

On 2026-12-15, with a synthetic project open in memory, the [task handler](../../src/ai/features/floor-planning/roomTask.ts) returned manual Furniture guidance for “I need to add a sofa”. This result comes from application routing before inference. The [existing check](../../src/ai/features/floor-planning/capabilities.check.ts) verifies manual guidance for catalog names. It does not establish assistant placement.

The [editor search](../../src/catalog/index.ts) returned `sofa-2`, `sofa-3` and `sofa-l` for “sofa”. The seven category lists contained 84 definitions in total. At (3, 2) m with unit scale and 90° rotation, the editor footprint for `sofa-2` spanned X = 2.55–3.45 m and Y = 1.20–2.80 m. These are baseline measurements for the [acceptance walkthrough](acceptance.md#sofa-acceptance-walkthrough). See the follow-up checks below for the current behavior.

Keep the existing room and provider scores separate from the [native coverage results](acceptance.md#native-coverage-gate). For each new operation, report catalog or entity coverage, task success, validation rejections and any unintended state changes separately. Count fallback guidance for a supported design request as incomplete.

## Furniture follow-ups

The [catalog regression](../../src/ai/features/native/furniture.check.ts) also requests each catalog name with a target room and checks the mounting fields. Try “Add a floor lamp to the reception.” with a single Reception. Expect one selected card and Reception as the target. Pick a position in 2D or enter X/Y. For a TV unit, choose a Reception wall and pick less than 0.8 m from it on the room side. Check the snapped center in the preview. For a pendant light, check the ceiling gap. Each edit needs approval. A refrigerator request should leave the matching cards available and preserve the requested room across a card choice.

The [session regression](../../src/ai/features/native/furniture.check.ts) uses the editor catalog, SQLite and an in-memory project with a 6 × 5 m Reception. Follow the [text sequence](capabilities.md#furniture-follow-ups) and approve each edit separately. After the 20% increase the dimensions should be 1.92 × 1.08 × 1.02 m, with the same instance ID and catalog ID. Unknown or ambiguous choices, stale references, unsupported units and invalid scales must never approve a change.

Browser checks used real UI controls in both themes at 1400 × 900 and 1024 × 640, including 2D and 3D views, rejection, undo, redo and a stopped proposal during project switching. The furniture turns made zero inference calls. Three instrumented macOS launches with isolated storage restored the selected asset and room, then the edited sofa and ten user messages after undoing deletion. Replaying an old card and responding twice to an approval had no effect. The LM Studio probe used Gemma. These results measure deterministic routing and application behavior.

## Native parity verification

On 2026-12-15 independent engineering review approved the Phase 0 snapshot with documented non-blocking limitations. It accepted 35 available groups, zero partial groups and seven user-controlled handoffs. [Gate 18](acceptance.md#acceptance-gates) remains open.

The 2026-12-16 independent UAT review confirmed F1–F11 and both follow-ups below (SF-28 and SF-29). Its engineering verdict remained approved with documented non-blocking limitations.

- The [room check](../../src/ai/features/floor-planning/capabilities.check.ts) submits dimensions on an empty upper floor above a populated floor. The preview uses (0, 0). The next room on that floor requires a starting point.
- The [session check](../../src/ai/conversation/integration.check.ts) replaces a sofa draft with “Forget that, put a new floor upstairs.” All five mocked transports route the first turn to the upper-floor task without changing the project. Direct window replacement stays local and disconnected sessions retain manual guidance.

The 2026-12-15 offline verification used disposable projects. Run the full check command and the conversation, surface and mixed workflow runners above. See the [native evidence by group](native-coverage.md#evidence-by-group) for remaining checks.

- [Construction](../../src/ai/features/native/construction.check.ts) compares shared and split walls, leaf direction, opening fit, rehosting, concavity, stair rails, wells and walk coordinates. [Workspace](../../src/ai/features/native/workspace.check.ts) submits forms through a disconnected session, compares SQLite to reactive data, injects failed writes and checks floor and selection history across all child tables.
- [Readers](../../src/ai/features/native/readers.check.ts) drive the registered tape with simulated plan points at two zoom levels. Compare the displayed directions to room sides and wall segments. Verify metric and imperial summaries separately from the metre-only request grammar.
- In Chromium, compare the Inspector and assistant on a mixed opening selection. Locate a double door, inspect a window above its sill and compare the resulting scene cutout. Exercise pan, zoom, orbit, rotation, Walk escape, sample loading, project confirmation and file controls. The browser uses memory storage.
- An instrumented macOS arm64 build used isolated storage, the real editor and application controls. It restored a pending form offline, reopened a furnished template and eight recent items, checked both cameras, restored floor contents and recovered a synthetic backup. A separate failure injection exercised delayed save, refusal and retry. File picker cancellation used substituted native dialog results. Actual OS interaction and Windows and Linux runtime verification remain open.
- Replaying the saved 198 Gemma selections through the session preserved the prior normalized results. The live [routing score](editor-intent-results.md) measures operation choice. It does not certify 198 completed designs. The provider, selector and benchmark prompts were unchanged.

## Coverage limits

Native macOS restart checks used isolated data. An instrumented run with a mock provider restored an unfinished form, applied a reviewed room, exercised undo and redo and reopened both rooms. Cloud adapters have deterministic coverage only. These results establish neither live OpenAI behavior nor Windows or Linux runtime verification. Packaging alone cannot verify platform interactions.

### Final UAT follow-up · 2026-12-16

Local regressions cover two corrections made after independent review. Independent verification of these corrections remains pending.

- **U1** — [Native checks](../../src/ai/features/native/native.check.ts) exercise non-empty projects during Undo and Grass approvals. Background thumbnail capture leaves the review active. Edits and scope changes invalidate it even after switching back.
- **Furniture** — [Rotation checks](../../src/ai/features/native/furniture.check.ts) apply the existing origin-room footprint rule to floor-mounted items, including scaled sofas near a boundary. Furniture-to-furniture collision detection remains outside this check.
- **Persistence** — [Atomic checks](../../src/editor/atomic.check.ts) cover concurrent opens, shared failure and retry. A separate synthetic desktop-storage probe also restored a backup after a corrupt open and verified the saved bytes after reopening.

The following minor observations remain open in the Phase 0 backlog.

| Area | Observed limitation |
| --- | --- |
| Development recovery | A hot remount during rollback quarantine can leave the startup failure screen visible after recovery until reload. |
| Inspection | House and sofa size questions can trigger a room clarification. Furniture inventory accepts rooms only, so a garden zone can also trigger a room prompt. |
| Floor routing | “Change active floor to Upstairs” can reach the floor material check and stop without switching floors. |
| Catalog | Category searches for kitchen or office can narrow to IDs with the same prefix. The Arabic bed alias سرير can include flower beds. |
| View navigation | Explicit camera commands preserve a native draft. A camera paraphrase that needs semantic routing may stay in the draft until it is closed. |

The four individual chair poses in UAT 5.07–5.10 were blocked by the integrated seats of the round table. Separate dining chairs are available. Arabic aliases remain finite. Some receipts expose internal IDs or long decimals, and multiple placements require separate approvals.

Gate 18 remains open for owner review of Walk capture, WASD and Escape (12.06), keyboard focus and tab order (12.13), Windows and Linux runtime checks (12.14–12.15), export appearance, Q01 disposition, mocked cloud coverage (A03/V03) and disabled V06.

## Phase 0 provider acceptance

Cloud implementation acceptance requires offline HTTP fixtures exercising actual adapters, continuation, disclosure and shared application execution. Report **Implemented — Mocked Integration Verified — Live Acceptance Pending** separately from live connectivity, model quality and account access. No key is required to run the release checks. Live cloud testing is optional, separately authorized and potentially billable. A blocked Antigravity assessment is acceptable when documented. Independent review and hands-on editor acceptance remain separate.

## Local comparison and application evidence

On macOS with LM Studio, each model ran the same 12 synthetic scenarios. Two required no inference. The harness intercepted one of 11 scenario requests to return a call missing the confirmed origin. The table counts actual model replies and tokens, excluding that injection and the connection probe. The harness used the server’s sampling defaults. Context length, residency and parallelism were not independently measured.

| Model ID | Passed | Correct tool | Exact arguments | Facts retained | Repeated / accidental / extra | Measured replies | Input / output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `google/gemma-4-26b-a4b-qat` | 12/12 | 10/10 | 10/10 | 12/12 | 0 / 0 / 0 | 10 | 10172 / 2126 |
| `qwen3.5-9b-mlx` | 12/12 | 10/10 | 10/10 | 12/12 | 0 / 0 / 0 | 10 | 12450 / 2055 |

The deterministic fixture also passed 12/12. In earlier runs Qwen passed 11/12, missing the corrective exchange. Validation retained the brief and prevented an incorrect edit. The current prompt explicitly requests all confirmed arguments on correction, including zero coordinates. Both models recovered in this run. A single successful run does not establish reliability across settings or model versions.

Run `npx tsx scripts/compare-selection.ts "$MODEL"` with a discovered local ID. The current filtered control uses the known correct tool for each fixture. The eligible mode uses both Home tools as in production. Three Home prompts per mode used the same validation policy and no execution. In an earlier comparison both modes selected the correct operation with matching arguments in all three prompts on both models. Neither omitted a required tool. Filtered versus eligible totals for Gemma were 1523 vs 1991 bytes, 263 vs 333 input tokens and 3493 vs 3537 ms. For Qwen they were 1487 vs 1955 bytes, 911 vs 1025 input tokens and 6153 vs 6502 ms. This small control supports payload savings. It cannot establish a latency advantage across tasks.

[HTTP fixtures](../../src/ai/providers/contracts.check.ts) run actual provider code with synthetic credentials. [Application checks](../../src/ai/conversation/integration.check.ts) verify project and room approval, rejection, two ordered reads, garden, catalog placement, materials, hosted openings, SQLite, history and provider switching. Local forms use zero inference across adapters. See [domain evidence](native-coverage.md#verified-increments). An instrumented macOS run used an isolated database and live local probe, restored an unfinished 160 m² Grass task without authority, approved the zone and sofa, exercised undo and redo and reopened both with two receipts. Chrome fixtures exercised each transport at 1400 × 900 and 1024 × 640 in both themes. Pointer lock, native dialogs and other operating systems need hands-on checks.

## Optional live cloud smoke

Use [setup](../../docs/ai-setup.md) to test in the desktop app with a synthetic design. Verify discovery, probe, refusal of consent, one approved turn with history off, rejection, undo, restart and disconnect. Repeat for each API. Account access, origin restrictions and reasoning options remain pending. Do not send real projects.

For a separately authorized, billable command-line check, supply SMART_FLOOR_KEY and SMART_FLOOR_MODEL privately in a temporary process environment and set SMART_FLOOR_ALLOW_PAID to yes. Run one of the following and clear the environment afterward. The [script](../../scripts/cloud-smoke.ts) checks discovery, one synthetic call and result continuation. It never opens the database. Do not place secrets in a shell command, tracked file or log.

```sh
npx tsx scripts/cloud-smoke.ts openai responses
npx tsx scripts/cloud-smoke.ts openai chat
npx tsx scripts/cloud-smoke.ts claude
npx tsx scripts/cloud-smoke.ts gemini
```

## Cross-feature workflow

The [lifecycle checks](../../src/ai/conversation/lifecycle.check.ts) exercise 16 representative native workflows with a synthetic database and a network guard. They cover reopening a draft, replacing surface identities, rejecting a preview and cancelling. Additional cases inject a transaction failure, change projects and floors, switch provider or model, exercise late approval callbacks and correct earlier answers.

Run the same [mixed conversation](../../src/ai/evaluation/mixed-conversation.ts) in separate processes. The script uses an in-memory project and automatically approves its own synthetic previews. Omit the argument for the offline fixture. For a live run use an identifier returned by the loopback LM Studio server.

```sh
npx tsx scripts/run-mixed.ts
npx tsx scripts/run-mixed.ts "$MODEL"
```

The scenario creates a bedroom, changes finishes, places and rotates a two-seat sofa, adds a door and two grass zones, then checks the same instance across moves and resizing. It exercises corrections, ambiguous references, cancellation and replacement. The harness checks ten approvals and receipts, identity, SQL state and request counts. The fixture also runs in `npm run check`.

| Run | Approved edits | Room requests | Additional inference for local edits |
| --- | ---: | ---: | ---: |
| Fixture | 10 | 1 simulated | 0 |
| Gemma 4 26B A4B QAT via LM Studio | 10 | 1 live | 0 |
| Qwen3.5 9B via LM Studio | 10 | 1 live | 0 |

Only the bedroom proposal exercised inference after the connection check. The other steps measure deterministic routing and editor behavior. Live cloud acceptance remains pending.
