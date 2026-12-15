# Evaluating the assistant

Use synthetic projects and a clean fixture for each scenario. Score the proposed operation, argument values and resulting state separately. Valid JSON alone is insufficient. A safe refusal can be the expected outcome. If a required call is wrong and the app blocks it, record both a model failure and a successful guard.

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
npx tsx scripts/run-surfaces.ts "$MODEL"
npx tsx scripts/evaluate-lmstudio.ts "$MODEL"
```

The [last script](../../scripts/evaluate-lmstudio.ts) is a separate diagnostic. It probes tool support and prints synthetic model outputs and state for inspection. Keep its logs local. For comparisons record model build, runtime, context length, parallelism, residency and any sampling overrides. Use identical prompts and tool definitions.

## Conversation scenarios

The [session harness](../../src/ai/evaluation/evaluate-conversations.ts) starts with a 6 × 5 m reception. Ten scenarios exercise creation with different input orders, corrections, short answers, cancellation, recovery, long threads, resumption, model changes and project isolation. Two expect no proposal after a manual edit or a relative-only reply. The harness checks retained facts, tool selection, dimensions, origin, preview and final state. It injects a missing origin once to test corrective feedback. Probes are excluded.

The [local comparison](#local-comparison-and-application-evidence) separates injected feedback, measured model replies and operations handled entirely by the application.

## Domain coverage

The [capability check](../../src/ai/features/floor-planning/capabilities.check.ts) exercises all registered kinds and aliases at the session boundary, checks normalized requests, and verifies manual-only routing. For a live comparison, start with a 6 × 5 m Reception at the origin. Send “Add garden”, “20m * 8m” and “It is garden!”. Expect a single unresolved task, 160 m² and zero inference calls. Reply “Outdoor room” and “at (6,0)”. Check the name, outdoor type, dimensions and both coordinates before rejecting the preview. Compare with “Add a lawn”, which should open a grass zone form. Count probe requests separately.

## Template selection

The [experimental harness](../../src/ai/evaluation/evaluate-surfaces.ts) supplies confirmed fields for five cases covering the [catalog](a2ui.md#catalog). It compares a deterministic choice with one model-selected template. The live comparison used five repetitions per case, sequential requests, a warm-up, temperature zero, a 512-token output limit and the same context and parallelism as above. Both models were loaded. Latency includes HTTP handling. P95 uses nearest rank.

| Result | Gemma | Qwen |
| --- | ---: | ---: |
| Registered template | 0/25 | 25/25 |
| Correct template for the missing fields | 0/25 | 0/25 |
| Median / P95 seconds | 5.669 / 6.114 | 4.261 / 6.215 |

Gemma exhausted the output budget. Qwen produced recognized names for the wrong forms. The deterministic route chose the expected template and preserved supplied fields in 50/50 paired checks with zero inference calls. The application uses this route. These results are sensitive to prompt and token budget.

In a [mocked session](../../src/ai/features/floor-planning/liveRoom.check.ts), supplying dimensions and then a combined form took two inputs to reach review. Sequential text replies took three, or two when combined. All paths used zero clarification calls and one proposal call. Approval and any later summary are excluded.

## Native editor baseline before coverage

On 2026-12-15, with a synthetic project open in memory, the [task handler](../../src/ai/features/floor-planning/roomTask.ts) returned manual Furniture guidance for “I need to add a sofa”. This result comes from application routing before inference. The [existing check](../../src/ai/features/floor-planning/capabilities.check.ts) verifies manual guidance for catalog names. It does not establish assistant placement.

The [editor search](../../src/catalog/index.ts) returned `sofa-2`, `sofa-3` and `sofa-l` for “sofa”. The seven category lists contained 84 definitions in total. At (3, 2) m with unit scale and 90° rotation, the editor footprint for `sofa-2` spanned X = 2.55–3.45 m and Y = 1.20–2.80 m. These are baseline measurements for the [acceptance walkthrough](acceptance.md#sofa-acceptance-walkthrough). See the follow-up checks below for the current behavior.

Keep the existing room and provider scores separate from the [native coverage results](acceptance.md#native-coverage-gate). For each new operation, report catalog or entity coverage, task success, validation rejections and any unintended state changes separately. Count fallback guidance for a supported design request as incomplete.

## Furniture follow-ups

The [session regression](../../src/ai/features/native/furniture.check.ts) uses the editor catalog, SQLite and an in-memory project with a 6 × 5 m Reception. Follow the [text sequence](capabilities.md#furniture-follow-ups) and approve each edit separately. After the 20% increase the dimensions should be 1.92 × 1.08 × 1.02 m, with the same instance ID and catalog ID. Unknown or ambiguous choices, stale references, unsupported units and invalid scales must never approve a change.

Browser checks used real UI controls in both themes at 1400 × 900 and 1024 × 640, including 2D and 3D views, rejection, undo, redo and a stopped proposal during project switching. The furniture turns made zero inference calls. Three instrumented macOS launches with isolated storage restored the selected asset and room, then the edited sofa and ten user messages after undoing deletion. Replaying an old card and responding twice to an approval had no effect. The LM Studio probe used Gemma. These results measure deterministic routing and application behavior.

## Coverage limits

Native macOS restart checks used isolated data. An instrumented run with a mock provider restored an unfinished form, applied a reviewed room, exercised undo and redo and reopened both rooms. Cloud adapters have deterministic coverage only. These results establish neither live OpenAI behavior nor Windows or Linux runtime verification. Packaging alone cannot verify platform interactions.

## Phase 0 provider acceptance

Cloud implementation acceptance requires offline HTTP fixtures exercising actual adapters, continuation, disclosure and shared application execution. Report **Implemented — Mocked Integration Verified — Live Acceptance Pending** separately from live connectivity, model quality and account access. No key is required to run the release checks. Live cloud testing is optional, separately authorized and potentially billable. A blocked Antigravity assessment is acceptable when documented. Independent review and hands-on editor acceptance remain separate.

## Local comparison and application evidence

On macOS with LM Studio, each model ran the same 12 synthetic scenarios. Two required no inference. The harness intercepted one of 11 scenario requests to return a call missing the confirmed origin. The table counts actual model replies and tokens, excluding that injection and the connection probe. The harness used the server’s sampling defaults. Context length, residency and parallelism were not independently measured.

| Model ID | Passed | Correct tool | Exact arguments | Facts retained | Repeated / accidental / extra | Measured replies | Input / output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `google/gemma-4-26b-a4b-qat` | 12/12 | 10/10 | 10/10 | 12/12 | 0 / 0 / 0 | 10 | 10172 / 2126 |
| `qwen3.5-9b-mlx` | 12/12 | 10/10 | 10/10 | 12/12 | 0 / 0 / 0 | 10 | 12450 / 2055 |

The deterministic fixture also passed 12/12. In earlier runs Qwen passed 11/12, missing the corrective exchange. Validation retained the brief and prevented an incorrect edit. The current prompt explicitly requests all confirmed arguments on correction, including zero coordinates. Both models recovered in this run. A single successful run does not establish reliability across settings or model versions.

Run `npx tsx scripts/compare-selection.ts "$MODEL"` with a discovered local ID. Three Home prompts per mode used the same validation policy and no execution. In an earlier comparison both modes selected the correct operation with matching arguments in all three prompts on both models. Neither omitted a required tool. Filtered versus eligible totals for Gemma were 1523 vs 1991 bytes, 263 vs 333 input tokens and 3493 vs 3537 ms. For Qwen they were 1487 vs 1955 bytes, 911 vs 1025 input tokens and 6153 vs 6502 ms. This small control supports payload savings. It cannot establish a latency advantage across tasks.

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
