# Smart Floor master feature register

**Authoritative product scope.** Start here when planning, implementing or reviewing a capability. The [roadmap](roadmap.md) explains order, the [native matrix](native-coverage.md) records what the editor and AI can do separately, and the [Phase 0 criteria](acceptance.md) define acceptance gates. The [original editor requirements](../requirements.md) remain the source of manual FR and NFR obligations.

## Maintaining this register

- IDs stay stable across moves. Assign a new ID for a distinct outcome. When splitting a feature, keep the original row and link the replacements. Never recycle an ID or erase a deferred capability.
- Update phase, dependencies, criteria and specification links in the same change as a scope decision. Update the roadmap and relevant matrix rows together. Add evidence to the specification or a reproducible check before promoting status. Record what was actually tested, including unsupported platforms and mocked providers.
- Phase is the intended delivery milestone. **Proposed** explicitly flags a suggested assignment for previously unallocated work. **Candidate** preserves an earlier exclusion for a decision in the indicated phase without making a delivery commitment. The dependencies column names stable IDs or the existing editor baseline. A dependency means that capability is needed for full acceptance, not that all work must wait.
- **Available** means the stated behavior exists within its documented boundary. **Mock verified** means implemented with offline HTTP and application verification, with live cloud acceptance outstanding. **Partial** has a documented gap. **Ongoing** is a continuing obligation. **Experiment** stays outside normal execution. **Planned** has no claim of delivered AI behavior. **Handoff** designates an existing user-controlled operation whose safe assistant access still needs verification or implementation. In particular, a manual feature does not prove the assistant can perform it.
- The N rows refer to the corresponding matrix IDs. The matrix supplies granular inputs, validation limits, review boundaries and test obligations. Read [the verification gates](acceptance.md#verification) together with each row. FR identifiers, manual M0–M14 milestones and AI phases have independent meanings.

## Index

[Foundation](#foundation-and-safeguards) · [Workspace](#conversation-workspace) · [A2UI](#interactive-clarification) · [Native editor](#native-editor-operations) · [Planning](#interactive-planning-and-project-knowledge) · [Providers](#provider-extension) · [Drawings](#sketches-and-drawings) · [Spatial](#spatial-intelligence) · [Furniture](#furniture-intelligence) · [Assets](#inspiration-and-assets) · [Interiors](#full-interior-design) · [Electrical](#electrical-planning-and-engineering-controls) · [Services](#plumbing-and-hvac) · [Networking](#networking-and-smart-home) · [Cost](#visualization-quantities-and-cost) · [Agents](#external-ai-and-whole-home-optimization) · [Backlog](#unassigned-backlog-and-original-exclusions)

## Foundation and safeguards

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A01 | Offline editable model | Keep structured entities authoritative across manual and AI work. | 0 | Editor | Available | Edit offline, save and reopen without a model. | [Architecture](architecture.md) |
| A02 | Local inference | Discover LM Studio models, probe tools and use native loopback transport. | 0 | A01 | Available | Check a discovered model and handle cancellation or disconnection without cloud fallback. | [Setup](../../docs/ai-setup.md) |
| A03 | Cloud inference | Support consented OpenAI Responses and Chat Completions, Claude Messages and native Gemini calls. | 0 | A02, A04 | Mock verified | Verify adapter and failure paths. Record authorized live results separately from mocks. | [Evaluation](evaluation.md) |
| A04 | Privacy and credentials | Restrict destinations, keep keys transient and disclose each cloud turn. | 0 | A01 | Available | No saved key or automatic reconnect. History defaults off. Changed scope invalidates consent. | [Privacy](../../docs/privacy.md) |
| A05 | Bounded orchestration | Check arguments, track activity and prevent duplicate execution. | 0 | A01 | Available | Reject extra fields and repeated calls, enforce limits and preserve receipts. | [Architecture](architecture.md) |
| A06 | Approval and freshness | Preview a single operation and recheck its scope and effect. | 0 | A05 | Available | Cancellation or changes of floor, project, settings or revision invalidate review. | [Decisions](decisions.md) |
| A07 | Atomic editing and recovery | Stage entity commands and undo or redo with SQLite recovery. | 0 | A01 | Available | Injected failures leave no partial entity state. Recover from Home or editor. | [Atomic](../../src/editor/atomic.check.ts) |
| A08 | Current project context | Refresh detached floor and room facts on each turn. | 0 | A01 | Available | Inspect after manual rename, shape change and undo without cross-project data. | [Context](../../src/ai/context/context.ts) |
| A09 | Modular tool discovery | Compose unique operation descriptors per feature. Let a connected model select a scoped editor workflow from free-form input. | 0 | A05 | Available | Reject collisions and enumerate scoped operations across modules. | [Lifecycle](architecture.md#task-lifecycle) · [Selection](acceptance.md#tool-selection-and-authorization) · [Live cases](editor-intent-results.md) |
| A10 | Feature-based selection | Limit offered definitions without delegating permissions. | 0 | A09 | Partial | Beat full-list cost with equal success and zero missed or unauthorized operations. | [Selection](acceptance.md#tool-selection-and-authorization) |
| A11 | Scoped entity readers | Read requested families, real IDs and dependencies in bounded pages. | 0 | A08, A09, A04 | Partial | Disambiguate names and reject foreign IDs. Disclose only requested data. | [Selection](acceptance.md#tool-selection-and-authorization) |
| A12 | Continuous evaluation | Track application safety and model performance independently throughout delivery. | 0 | A05 | Ongoing | Repeat controlled scenarios and record semantic accuracy, state, latency, usage and failures. | [Evaluation](evaluation.md) · [Mixed workflow](evaluation.md#cross-feature-workflow) |
| A13 | Save durability | Cover autosave, backups, migrations and close during queued writes. | 0 | A07 | Partial | Close immediately after editing and reopen the latest revision reliably. | [Storage](../../src/db/sqlite.ts) |
| A14 | Desktop quality | Measure startup, graphics, size, accessibility and platform behavior. | 0 | A01 | Ongoing | Record NFR-01–08 checks and distinguish packaging from runtime evidence. | [Requirements](../requirements.md) |
| A15 | Provider-independent tools | Separate feature policy, transport and domain dispatch. | 0 | A05 | Available | The same mocked edit obeys identical approval and validation rules across adapters. | [Decisions](decisions.md) |

## Conversation workspace

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W01 | Integrated workspace | Use resizable navigation and Assistant or Inspector docks beside the canvas. | 0.5 | A01 | Available | Exercise both themes, shortcuts, simultaneous editing and minimum window size. | [Guide](../../docs/ai-user-guide.md) |
| W02 | Persistent threads | Store Home and project threads with search, rename, archive and restore. | 0.5 | A07 | Available | Reopen offline, isolate owners and exclude chats from design copies. | [Privacy](../../docs/privacy.md) |
| W03 | Activity and receipts | Show actual calls, rejection, errors and applied outcomes. | 0.5 | A06, W01 | Available | A failed summary cannot hide or falsely claim an edit. | [Session lifecycle](architecture.md#conversation-session) |
| W04 | Task continuity | Retain explicit facts and corrections independently of bounded history. | 0.5 | W02, A08 | Available | Recover valid facts after switching threads or models without reviving approval. | [Tasks](../../src/ai/features/floor-planning/roomTask.ts) |
| W05 | Connection preferences | Remember a checked provider and eligible model without secrets. | 0.5 | A04 | Available | Reopen disconnected with no consent or key and require a fresh probe. | [Setup](../../docs/ai-setup.md) |
| W06 | Review navigation | Locate previews and results and coordinate Walk and keyboard focus. | 0.5 | W03 | Partial | Verify stale navigation, mouse capture and return to typing on native desktop. | [Guide](../../docs/ai-user-guide.md) |

## Interactive clarification

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| U01 | Restricted A2UI | Render one allowlisted local root with Vue and Nuxt UI. | 0.7 | W01 | Available | Reject malformed bindings, timestamps, actions and stale generations. | [Forms](a2ui.md) |
| U02 | Deterministic forms | Collect missing values with text as an alternative. | 0.7 | W04, U01 | Available | Change input modes without losing values or extra inference requests. | [Forms](a2ui.md) |
| U03 | Restored surfaces | Rebuild unfinished tasks from versioned message details. | 0.7 | U02, W02 | Available | Reopen a new handle. Historical forms and receipts cannot execute. | [Forms](a2ui.md) |
| U04 | Agent-selected templates | Compare constrained choices with local selection. | 0.7 | U01, A12 | Experiment | Keep isolated from production and acceptance. Require evidence of improved correctness and user benefit before reconsidering. | [U04 results](evaluation.md#template-selection) |
| U05 | Measurement fidelity | Parse full metre expressions and compute area locally. | 0.7 | W04 | Available | Seven pair formats agree. Reject unsupported units, malformed arithmetic and detached signs. | [Measurements](../../src/ai/features/floor-planning/measurements.check.ts) |
| U06 | Domain clarification | Distinguish supported kinds, outdoor ambiguity and manual operations. | 0.7 | U02, U05 | Available | Keep Garden and 20 × 8 m across turns, require a choice and show 160 m². | [Coverage](../../src/ai/features/floor-planning/capabilities.check.ts) |

For current implementation evidence see the [coverage checks](native-coverage.md#verified-increments) and [runtime limits](evaluation.md#coverage-limits). Local forms and approvals work offline. Applied receipts end inference. The [storage checks](../../src/db/recovery.check.ts) cover quarantine, recovery and save error propagation. Native backup restore and forced shutdown remain outside verified durability.

## Native editor operations

Implementation evidence for the 35 available rows and seven handoffs is summarized in the [native matrix](native-coverage.md#evidence-by-group). Independent review accepted this coverage. Physical checks and product-owner acceptance remain open under the [coverage gate](acceptance.md#native-coverage-gate).

The first three tools provide the narrow baseline. Read each row as an assistant outcome, including its handoff where appropriate. The [room alias list](capabilities.md) and the [matrix](native-coverage.md) document manual parity.

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| N01 | Create or inspect project | On Home the model interprets natural language to inspect or propose a named project with a ground floor. | 0 | A06, A08 | Available | Reject leaves Home intact. Approval creates one linked project or rolls back. | [Home](native-coverage.md#home-projects-and-floors) |
| N02 | List, search, open, close, sample, thumbnails | Navigate the local project library while preserving thread ownership. | 0 | N01, W02 | Handoff | Switch owners without copying private chat and load a sample once. | [Home](native-coverage.md#home-projects-and-floors) |
| N03 | Rename or edit project details | Review changes to name and description. | 0 | N01, A11 | Available | Refresh the project list on Home and across active rename, undo and redo. Allow description clearing without moving a thread. | [Home](native-coverage.md#home-projects-and-floors) |
| N04 | Duplicate or delete project | Remap design copies and disclose all deletion effects. | 0 | N02, W02, A13 | Handoff | Copy design only. Show affected histories and test recovery before removal. | [Home](native-coverage.md#home-projects-and-floors) |
| N05 | Switch floor and visibility | Select the active floor and control ghost or building visibility. | 0 | A08 | Available | Resolve names by ID and invalidate approval even after switching back. | [Home](native-coverage.md#home-projects-and-floors) |
| N06 | Add top floor or basement | Add a top floor or basement with explicit defaults. | 0 | A07, A11 | Available | Restore basement numbering, active floor and history after a failed insert. | [Home](native-coverage.md#home-projects-and-floors) |
| N07 | Rename, change height or slab, reorder | Change labels and stack geometry with dependency review. | 0 | N06 | Available | Show elevation and stair changes and restore the previous stack on undo. | [Home](native-coverage.md#home-projects-and-floors) |
| N08 | Duplicate layout on top | Copy the native layout subset to the top. | 0 | N06, N21 | Available | Remap all opening hosts and list excluded contents before copying. | [Home](native-coverage.md#home-projects-and-floors) |
| N09 | Remove floor | Remove one floor and recover its contents on undo. | 0 | N06, N32 | Available | Reject last-floor removal and restore all child IDs on undo. | [Home](native-coverage.md#home-projects-and-floors) |
| N10 | Rectangular room, all 11 kinds | Create one supported room from explicit measurements. | 0 | N01, A06 | Available | Accept boundary contact and reject overlap, malformed dimensions and duplicate calls. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N11 | Outdoor room and garden clarification | Resolve the wall-free wood floor option before proposing. | 0 | N10, U06 | Available | Retain 160 m² after restart and create no walls, ceiling or zone. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N12 | Draw a polygon room | Draw a user-specified simple outline. | 0 | A11, N10 | Available | Accept a simple concave outline and reject crossings and interior overlap. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N13 | Move, reshape, insert or remove corners | Change a room boundary and preserve dependent openings. | 0 | N12, N21 | Available | Support corner and edge changes, disclose refits, reject lost openings and restore hosts on undo. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N14 | Edit room name, floor finish, wall color, ceiling | Set a room name, finish, wall color or ceiling. | 0 | A11, A07 | Available | Show the property diff and reject an unknown finish or invalid name. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N15 | Change room kind and derived boundaries | Rebuild wall and opening relationships on room type change. | 0 | N14, N21 | Available | Recompute shared walls and prevent orphan openings after an outdoor transition. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N16 | Grass, patio, path, driveway and pool zones | Draw, change and remove real zone polygons including pool depth. | 0 | A11, U02, A07 | Available | Verify all five kinds, pool depth, layer order and undo without creating rooms. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N17 | Draw, replace or clear site | Maintain one project outline and its computed site area. | 0 | N16 | Available | Recompute the area and restore the old site after replace or clear. | [Spaces](native-coverage.md#rooms-site-and-outdoor-spaces) |
| N18 | Free wall or fence | Manage standalone wall and fence segments. | 0 | A11, A07 | Available | Reject short segments and disclose hosted openings on removal. | [Construction](native-coverage.md#construction-elements) |
| N19 | Door placement | Place a door preset on a wall of the resolved room or a free wall. | 0 | N18, A11 | Available | Resolve shared hosts and verify margins, passage and double-leaf swing. | [Construction](native-coverage.md#construction-elements) |
| N20 | Window placement | Place a window on a selected wall piece using preset or custom dimensions and sill height. | 0 | N19 | Available | Check sill, fit, neighboring doors and the final cutout. | [Construction](native-coverage.md#construction-elements) |
| N21 | Move, resize, change or remove opening | Adjust dimensions, offset, preset and room or free-wall host, or remove the opening. | 0 | N19, N20 | Available | Prevent resize collisions and restore the exact host and display symbol. | [Construction](native-coverage.md#construction-elements) |
| N22 | Place or edit stairs | Place, configure and remove stairs between levels. | 0 | N07, A11 | Available | Check four shapes, comfort warnings and upper-floor linkage without implicit creation. | [Construction](native-coverage.md#construction-elements) |
| N23 | Browse, search, filter, preview catalog | Search the editor catalog by query and category or look up an ID. Present local A2UI cards. | 0 | A09, U02, U03 | Available | Match every live ID, thumbnail or fallback, category, size and variant. Selection adds no inference or design change. | [Cards](a2ui.md#catalog-selection) |
| N24 | Place catalog item or garden asset | Resolve multi-word catalog descriptions and active-floor room names. Collect a card if ambiguous, a plan point or exact coordinates, and the applicable mount details. | 0 | N23, A11, A06, A07 | Available | Approve one detached preview and reproduce the exact transform for every supported asset. Verify isolation, undo, redo and reopen. | [Sofa walkthrough](acceptance.md#sofa-acceptance-walkthrough) |
| N25 | Edit or remove placed items | Inspect, move, rotate, uniformly resize, rename, change variant or elevation and remove by placed ID. Resolve explicit deltas against the current instance. | 0 | N24 | Available | Review each supported change on one of two identical items. Respect limits, fail atomically and preserve identity through undo, redo and reopen. | [Operations](native-coverage.md#furniture-acceptance-by-operation) |
| N26 | Favorites and eight recent items | Manage personal catalog shortcuts locally. | 0 | N23 | Available | Reject without adding a recent and keep starred items local. | [Furniture](native-coverage.md#furniture-and-templates) |
| N27 | Browse and stamp templates | Place an existing assembly with the selected orientation. | 0 | N12, N24 | Available | Validate every definition and orientation and undo the complete stamp. | [Furniture](native-coverage.md#furniture-and-templates) |
| N28 | Save and delete custom templates | Manage reusable user definitions separately from designs. | 0 | N27 | Available | Protect built-ins and preview same-floor contents before saving. | [Furniture](native-coverage.md#furniture-and-templates) |
| N29 | Select, box-select, inspect, fit, multi-edit | Resolve explicit targets and change common properties. | 0 | A11, N14 | Available | Reject changed selection and mixed unsupported fields. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N30 | Move and rotate groups, including 3D item edits | Preview a whole selection around a known pivot. | 0 | N29, N13, N25 | Available | Preserve the pivot and roll back the entire group on failure. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N31 | Copy, cut, paste and duplicate | Clone a specified assembly without leaking clipboard data. | 0 | N29, N21 | Available | Remap hosts and prevent private clipboard access or partial cuts. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N32 | Delete selected entities | Remove typed targets and affected dependents together. | 0 | A11, A07 | Available | List dependents once and restore original order and IDs on undo. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N33 | Undo and redo | Review the exact command before any history change. | 0 | A07 | Available | Inspect both history labels, reject a changed stack top and preserve intervening manual edits. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N34 | Measure, snap, numeric entry and overlays | Report lengths, angles and snap results with units. | 0 | A08, U05 | Available | Reconcile metric and imperial display without loosening chat grammar. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N35 | Areas and counts | Report gross and polygon areas, site and entity totals. | 0 | A11 | Available | Match editor counts and keep gross, polygon and site area distinct. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N36 | Plan, 3D, orbit, pan, zoom, fit and presets | Keep camera controls and both views coordinated with the plan. | 0 | W01 | Available | Switch views and fit the target directly in both views without altering entities, history or previews. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N37 | Walk and keyboard controls | Guide navigation without taking over input. | 0 | W01 | Handoff | Return focus on Escape and disallow approval during Walk. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N38 | Units, theme and design defaults | Explain display and default settings and their side effects. | 0 | A08 | Available | Review application settings from Home and the editor, disclose derived effects and keep geometry in metres. | [Editing](native-coverage.md#editing-measurements-and-views) |
| N39 | PNG, GLB, PDF, SVG and DXF export | Prepare the requested visual or CAD output for local saving. | 0 | N36 | Handoff | Confirm output scope locally and exclude review overlays. | [Files](native-coverage.md#files-and-durability) |
| N40 | CSV quantities | Expose measured quantities before pricing. | 0 | N35 | Handoff | Match grouped counts and keep spreadsheet labels inert. | [Files](native-coverage.md#files-and-durability) |
| N41 | Project import and export | Transfer only the selected design across files. | 0 | A07, W02 | Handoff | Remap portable references and exclude conversations on round trip. | [Files](native-coverage.md#files-and-durability) |
| N42 | Autosave, backup, restore and recovery | Keep file access local and explain recovery choices. | 0 | A07, A13 | Handoff | Handle interrupted saves, blocked connections and recovery without replay. | [Files](native-coverage.md#files-and-durability) |

## Interactive planning and project knowledge

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P01 | Relative placement | Compute one rectangle relative to a named room with a placement picker. | 1 | N10, A11, U02 | Planned | Resolve side and alignment, reject ambiguous or impossible fits and preview the shared edge. | [Planning](roadmap.md#interactive-planning) |
| P02 | Progressive home brief | Record spaces, dimensions, heights, relationships and openings as supplied. | 1 | W04, A11 | Planned | A one-floor program can remain incomplete without inventing lengths or a footprint. | [Vision](roadmap.md#product-vision) |
| P03 | Measurement evidence | Track source, unit, reference faces and confirmed, estimated or unknown status. | 1 | P02, U05 | Planned | Flag conflicts and keep targets separate from surveys and advertised area. | [Vision](roadmap.md#product-vision) |
| P04 | Linked room changes | Coordinate several rooms, walls and openings in a reviewed design change. | 1 | P01, N13, N21 | Planned | Review all indirect effects, reject conflicts and undo the complete accepted change. | [Planning](roadmap.md#interactive-planning) |
| P05 | Vertical coordination | Relate building levels, stairs, balconies and circulation across floors. | 1 | N22, P04 | Planned | A level edit flags invalid vertical relationships without silently moving another floor. | [Planning](roadmap.md#interactive-planning) |
| P06 | Columns and beams | Represent structural obstacles separately from free walls. | 1 | N12, P03 | Proposed | Persist editable dimensions and flag intersections without asserting structural verification. | [Vision](roadmap.md#product-vision) |
| P07 | Notes and annotations | Persist dimension annotations and text anchored to entities. | 1 | N34, P03 | Proposed | Move an anchor and refresh or flag its annotation on reopen. | [Requirements](../requirements.md) |
| P08 | Named versions | Save and compare checkpoints beyond session undo. | 1 | A13, W02 | Proposed | Restore a named design without reviving reviews or losing the prior revision. | [Requirements](../requirements.md) |
| P09 | Gable and hip roofs | Derive editable pitched alternatives from the top outline. | 1 | N12, N07 | Proposed | Check profile dimensions and invalidate outdated roof geometry after footprint changes. | [Requirements](../requirements.md) |

## Provider extension

V03 retains future vision, structured output and streaming probes under the proposed 1.1 extension. V02 beyond the named adapters remains proposed. Production key storage, extra local runtimes and intelligent routing remain deferred.

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| V01 | Additional local runtimes | Evaluate Ollama, MLX directly, llama.cpp and compatible services separately. | 1.1 | A02, A15 | Proposed | Each enabled runtime passes discovery, cancellation and tool tests locally without fallback. | [Providers](roadmap.md#provider-extension) |
| V02 | Cloud adapters and selection | OpenAI, Claude and Gemini through unified configuration with explicit switching. | 0 | A03, A04, A15 | Mock verified | Verify native exchanges, session isolation, usage, normalized errors and cancellation. | [Contracts](provider-contracts.md) |
| V03 | Capability detection | Discover models and probe text, tool and supported reasoning settings. | 0 | A02, A12 | Partial | Separate listed, verified, unsupported and unknown capabilities for each transport. | [Contracts](provider-contracts.md) |
| V04 | Model routing | Choose a compatible model within user-selected privacy and cost limits. | 1.1 | V03, A04 | Proposed | Explain choice, honor overrides and never cross the cloud boundary silently. | [Providers](roadmap.md#provider-extension) |
| V05 | Credential custody | Evaluate protected storage for production authentication. | 1.1 | A04 | Proposed | Revocation works and no key reaches logs, project files or ordinary preferences. | [Privacy](../../docs/privacy.md) |
| V06 | Antigravity assessment | Check official agent interfaces and enable only if sufficiently isolated. | 0 | V03, A15 | Available | Document verified constraints or a precise blocker. Broader agent access requires X01. | [Contracts](provider-contracts.md) |

## Sketches and drawings

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D01 | Image tracing | Import a scaled JPG or PNG background for manual tracing. | 2 | P03 | Proposed | Calibrate a known segment and preserve alignment after reopening. | [Requirements](../requirements.md) |
| D02 | Sketch recognition | Extract candidate outlines and labels from hand drawings. | 2 | P03, N12 | Planned | Review uncertain edges and convert accepted corners to editable geometry. | [Drawings](roadmap.md#drawing-recognition) |
| D03 | Architectural plan recognition | Interpret architectural images, symbols, dimensions and openings. | 2 | P03, N21 | Planned | Resolve scale and conflicting measurements before accepting linked entities. | [Drawings](roadmap.md#drawing-recognition) |
| D04 | PDF plans | Select pages and calibrate each drawing independently. | 2 | D03 | Planned | Show source page and scale and flag conflicting or unreadable detail. | [Drawings](roadmap.md#drawing-recognition) |
| D05 | Source alignment | Reconcile photos, sketches, survey numbers and manual edits. | 2 | D02, D03 | Planned | Trace measurements to sources and require explicit conflict resolution. | [Vision](roadmap.md#product-vision) |

## Spatial intelligence

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S01 | Spatial context and home knowledge graph | Represent containment, adjacency, access and dependencies from project entities. | 3 | P04, P05 | Planned | Rebuild relationships after manual edits, deletion and undo. No graph database prerequisite. | [Spatial](roadmap.md#spatial-intelligence) |
| S02 | Constraint validation | Check conflicts, clearance, room program and circulation. | 3 | S01, P03 | Planned | Explain each failed constraint using entity IDs and measurable distances. | [Spatial](roadmap.md#spatial-intelligence) |
| S03 | Layout generation | Develop candidate floor plans for a brief and envelope. | 3 | S02, P02 | Planned | Show feasible alternatives or explain infeasibility without inventing usable area. | [Spatial](roadmap.md#spatial-intelligence) |
| S04 | Plan optimization | Rank and refine multi-floor layouts by explicit priorities. | 3 | S03, P05 | Planned | Compare trade-offs, retain locked geometry and keep accepted plans editable. | [Spatial](roadmap.md#spatial-intelligence) |
| S05 | Design memory | Carry user preferences and design rationale across decisions. | 3 | W02, P02 | Proposed | Allow review, correction and deletion. Fresh project state wins over prior chat. | [Spatial](roadmap.md#spatial-intelligence) |
| S06 | Semantic search and retrieval | Evaluate local embeddings, including Nomic Embed Text v1.5, for project-scoped retrieval. | 3 | S05, A04 | Proposed | Measure relevance, link source revisions and exclude deleted or other-project data. | [Spatial](roadmap.md#spatial-intelligence) |

## Furniture intelligence

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F01 | Catalog matching | Rank compatible real assets by function, dimensions and user preference. | 4 | N23, S02 | Planned | Explain matches, show actual variants and report when none fit. | [Placement](roadmap.md#furniture-intelligence) |
| F02 | Placement solver | Find viable transforms with footprint, access, swing and collision constraints. | 4 | F01, N24 | Planned | Validate clearance and refuse infeasible placements without overlapping obstacles. | [Placement](roadmap.md#furniture-intelligence) |
| F03 | Automatic furnishing | Arrange a reception or another room as a coordinated set. | 4 | F02, N30 | Planned | Compare furnished alternatives and review or undo the assembly while keeping locked items. | [Placement](roadmap.md#furniture-intelligence) |

## Inspiration and assets

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| I01 | Room inspiration boards | Collect user images and style references by room. | 5 | A04, P02 | Planned | Reopen a room’s references with source, permission and removal controls. | [Inspiration](roadmap.md#inspiration-and-assets) |
| I02 | Pinterest references | Import permitted selections with attribution and user control. | 5 | I01 | Proposed | Handle unavailable, private or unlicensed references without an unauthorized fetch. | [Inspiration](roadmap.md#inspiration-and-assets) |
| I03 | Visual style analysis | Extract colors, finishes, materials and style from photos and boards. | 5 | I01 | Planned | Show source-linked suggestions with confidence and editable choices. | [Inspiration](roadmap.md#inspiration-and-assets) |
| I04 | Visual product matching | Relate reference objects to real catalog entries. | 5 | I03, F01 | Planned | Separate approximate matches from identified products and retain size constraints. | [Inspiration](roadmap.md#inspiration-and-assets) |
| I05 | Custom furniture generation | Generate editable dimensioned furniture from a user brief. | 5 | F02 | Planned | Review scale, footprint, materials and provenance before adding a new asset. | [Inspiration](roadmap.md#inspiration-and-assets) |
| I06 | Image-to-3D generation | Build a scaled 3D asset from authorized images. | 5 | I03, I05 | Planned | Verify unknown dimensions, inspect mesh and orientation, then persist a reusable asset. | [Inspiration](roadmap.md#inspiration-and-assets) |
| I07 | Dynamic furniture catalog | Manage imported and generated assets with versions and rights metadata. | 5 | N23, A13 | Proposed | Stable asset IDs survive catalog updates, deletion and missing-file recovery. | [Inspiration](roadmap.md#inspiration-and-assets) |
| I08 | User GLB import | Add a local model through the catalog UI. | 5 | I07 | Proposed | Validate size, format, placement and thumbnail before accepting a manifest entry. | [Requirements](../requirements.md) |
| I09 | Catalog packs | Install and manage themed collections. | 5 | I07 | Proposed | Detect ID conflicts, verify rights and remove a pack without breaking placed items. | [Requirements](../requirements.md) |

## Full interior design

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R01 | Coordinated interiors | Combine palettes, furniture and finishes for one room or across rooms. | 6 | F03, I03, I07 | Planned | Review consistent alternatives and keep every accepted element independently editable. | [Interiors](roadmap.md#full-interiors) |
| R02 | Materials and flooring | Specify surface assignments, patterns, transitions and finish quantities. | 6 | N14, I03 | Planned | Mapped surfaces and measured areas update when boundaries change. | [Interiors](roadmap.md#full-interiors) |
| R03 | Wall decoration | Coordinate wall treatments, art and panel layouts. | 6 | N21, R02 | Planned | Preview elevation dimensions and exclude openings from applicable finishes. | [Interiors](roadmap.md#full-interiors) |
| R04 | Kitchen design | Coordinate cabinetry, counters, appliances, access and service needs. | 6 | F02, R02 | Planned | Review measured runs, clearances and service dependencies. | [Interiors](roadmap.md#full-interiors) |
| R05 | Bathroom design | Coordinate sanitary fixtures, wet areas, storage and finishes. | 6 | F02, R02 | Planned | Show clearance conflicts and identify plumbing and ventilation needs. | [Interiors](roadmap.md#full-interiors) |
| R06 | Curtains and blinds | Design treatments around windows and doors. | 6 | N21, R03 | Planned | Check coverage and opening movement against the actual host. | [Interiors](roadmap.md#full-interiors) |
| R07 | Ceilings and false ceilings | Specify ceiling levels, drops and service space. | 6 | N07, R02 | Planned | Show clear heights and invalidate clashes after a ceiling change. | [Interiors](roadmap.md#full-interiors) |
| R08 | Lighting design | Coordinate ambient, task and accent fixtures with surfaces. | 6 | R07, F02 | Planned | Preview fixture locations and group power requirements for electrical review. | [Interiors](roadmap.md#full-interiors) |

## Electrical planning and engineering controls

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E01 | Engineering layers | Track service entities and cross-domain dependencies by revision. | 7 | S01, R01 | Planned | Moving a fixture marks dependent layers stale and lists impacted entities. | [Engineering](roadmap.md#engineering-review) |
| E02 | Professional verification | Separate preliminary proposals from documented professional review. | 7 | E01, P08 | Planned | Keep reviewer, scope, date and revision. Changes revoke affected verification claims. | [Vision](roadmap.md#product-vision) |
| E03 | Outlets and switches | Plan points, mounts, switch groups and controlled lights. | 7 | E01, R08 | Planned | Resolve hosts and heights and identify missing or conflicting controls. | [Engineering](roadmap.md#engineering-review) |
| E04 | Circuits and service demand | Group electrical loads and estimate service requirements. | 7 | E03, R04 | Planned | Trace inputs and assumptions and flag incomplete loads for professional review. | [Engineering](roadmap.md#engineering-review) |
| E05 | Cable routes | Propose paths between electrical points and circuits. | 7 | E04, S02 | Planned | Report measured routes and clashes with structure and other services. | [Engineering](roadmap.md#engineering-review) |

## Plumbing and HVAC

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| H01 | Water supply | Coordinate supply points and fixture connections. | 8 | E01, E02, R04, R05 | Planned | Show connected and missing supplies and conflicts after fixture changes. | [Services](roadmap.md#building-services) |
| H02 | Drainage | Represent proposed drains and routes with elevation constraints. | 8 | H01 | Planned | Flag unresolved elevations and disconnected drains for review. | [Services](roadmap.md#building-services) |
| H03 | HVAC and air conditioning | Coordinate equipment, service access and distribution routes. | 8 | E01, E02, R07 | Planned | Track occupied space, power dependencies and maintenance conflicts. | [Services](roadmap.md#building-services) |
| H04 | Ventilation | Plan air paths and kitchen and bathroom extraction. | 8 | H03, R04, R05 | Planned | Trace endpoints and report ceiling and service conflicts. | [Services](roadmap.md#building-services) |

## Networking and smart home

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T01 | Ethernet and network infrastructure | Plan data points, network equipment and cable routes. | 9 | E05, H03 | Planned | Trace each endpoint and flag missing connections or shared-space conflicts. | [Network](roadmap.md#networking-and-automation) |
| T02 | Smart home devices | Place IoT devices, cameras and sensors with service dependencies. | 9 | T01, E03 | Planned | Inventory every device and flag missing power or connectivity. | [Network](roadmap.md#networking-and-automation) |
| T03 | Home automation | Describe user-approved relationships between events and devices. | 9 | T02 | Planned | Simulate rules, flag missing devices and avoid operating real hardware during design. | [Network](roadmap.md#networking-and-automation) |

## Visualization, quantities and cost

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B01 | Photorealistic views | Render chosen design revisions, materials, lights and cameras. | 10 | R01, R08 | Planned | Compare alternatives against the same measured geometry and retain camera metadata. | [Rendering](roadmap.md#rendering-and-budgets) |
| B02 | AI-enhanced visualization | Explore visual alternatives without overwriting project truth. | 10 | B01, A04 | Planned | Label generated differences and require separate approval for any entity edit. | [Rendering](roadmap.md#rendering-and-budgets) |
| B03 | Sun and daylight | Explore location, date, time, shadows and daylight. | 10 | B01, A04 | Proposed | Show assumptions and reproducible changes for a fixed viewpoint. | [Requirements](../requirements.md) |
| B04 | Video walkthrough | Save a camera tour and export a rendered sequence. | 10 | N36, B01 | Proposed | Reopen keyframes and reproduce the selected route without modifying the design. | [Requirements](../requirements.md) |
| B05 | Bill of quantities | Measure surfaces, finishes, furniture and specified services by revision. | 10 | N40, R02, E01 | Planned | Reconcile counts, lengths, areas, exclusions and missing layers to source entities. | [Rendering](roadmap.md#rendering-and-budgets) |
| B06 | Bill of materials | Convert measured quantities to product and material requirements. | 10 | B05, I07 | Planned | Trace each line to quantities, units, variants and stated waste factors. | [Rendering](roadmap.md#rendering-and-budgets) |
| B07 | Supplier and product integration | Resolve actual products and dated supplier quotations. | 10 | B06, A04 | Planned | Record source, region, currency, validity and missing prices without invented quotes. | [Rendering](roadmap.md#rendering-and-budgets) |
| B08 | Finishing estimates | Price finishes, furniture and labor with assumptions. | 10 | B06, B07 | Planned | Recalculate totals and ranges and distinguish estimates from confirmed prices. | [Rendering](roadmap.md#rendering-and-budgets) |
| B09 | Budget constraints | Compare alternatives against spending limits and allowances. | 10 | B08 | Planned | Show overruns, missing costs and deltas without silently changing the design. | [Rendering](roadmap.md#rendering-and-budgets) |

## External AI and whole-home optimization

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X01 | MCP server | Expose permission-scoped, versioned tools for approved external use. | 11 | A10, A11, A15, A04 | Planned | Discover authorized operations only, revoke access and audit attempted scope escapes. | [External](roadmap.md#external-agents) |
| X02 | External agents | Accept bounded proposals from user-authorized agents. | 11 | X01, A06 | Planned | Reject stale and unauthorized actions and retain local approval and receipts. | [External](roadmap.md#external-agents) |
| X03 | Whole-home optimization | Compare competing architectural, interior, service and budget objectives. | 11 | S04, R01, E02, H04, T03, B09, X02 | Planned | Explain trade-offs and conflicts, preserve locked facts and require review of the selected revision. | [External](roadmap.md#external-agents) |

## Unassigned backlog and original exclusions

The original requirements backlog now has explicit destinations. Roofs, annotations and checkpoints are P09, P07 and P08. Tracing is D01, auto-furnishing F03, imported models and packs I08–I09, electrical layers E01–E05, daylight B03, tours B04 and pricing B07–B09. Language support is Q01. The remaining Q rows preserve original v1 exclusions for future decisions.

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Q01 | Arabic and English UI | Localize editor and assistant controls including RTL behavior. | 0 | W01, U01 | Proposed | Verify direction, navigation, numbers, units and mixed-script names in both themes. | [Requirements](../requirements.md) |

## Interchange candidates

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Q02 | DWG, DXF and IFC import | Evaluate supported drawing formats individually. Existing DXF is export only. | 2 | D03 | Candidate | Require a scoped format decision and scale and entity round-trip evidence before enabling. | [Requirements](../requirements.md) |

## Structural scope candidate

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Q03 | Structural analysis | Decide whether analysis beyond modeling columns and beams belongs in scope. | 3 | P06, P03 | Candidate | Require a separate professional validation plan before making any analysis claim. | [Requirements](../requirements.md) |

## Delivery candidates

| ID | Feature | Description | Phase | Dependencies | Status | Acceptance criteria | Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Q04 | Collaboration and cloud sync | Assess multi-writer editing, ownership and optional synchronization. | 11 | P08, A04 | Candidate | Require explicit opt-in, conflict resolution and offline continuity before release. | [Requirements](../requirements.md) |
| Q05 | Web and mobile delivery | Assess additional clients beyond the desktop target. | 11 | A14, A04 | Candidate | Require a platform-specific persistence, accessibility and transport review. | [Requirements](../requirements.md) |
