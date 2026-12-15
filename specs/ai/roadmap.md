# Smart Floor AI roadmap

The [master feature register](feature-register.md) is authoritative for scope, status, dependencies and acceptance. This roadmap explains sequencing. The [editor requirements](../requirements.md) and [M0–M14 implementation history](../implementation.md) describe the underlying desktop product. The major AI phases remain **0 through 11**.

## Product vision

A resident can describe a home, refine it with drawings or images and continue editing by hand. The assistant reads the updated project before proposing the next change. Accepted designs remain measurable, editable, persistent and useful offline. Images illustrate the design. Geometry, materials, quantities and relationships come from structured entities.

Use a one-floor apartment advertised at approximately 150 m² as a reference brief. It calls for one reception, a master bedroom, two more bedrooms, three bathrooms, a kitchen and any required circulation and balconies. The brief does not establish the footprint or usable internal area. Keep advertised area, gross footprint, summed room polygons and measured usable area separate.

Collect wall lengths, reference faces, room dimensions, heights, adjacencies and openings progressively. Distinguish confirmed measurements, estimates and unknowns. Record sources and resolve conflicts. An approved drawing target or editor default never becomes a survey measurement by implication. Engineering proposals remain preliminary until professional verification is documented for the specific scope and revision.

## Phase 0 — Native editor coverage

**In progress.** The first vertical slice established the approval path. Phase 0 targets the existing editor. The [coverage matrix](native-coverage.md) records 35 available native groups, seven user-controlled handoffs and remaining interaction checks. A user should be able to identify a specific object, ask about it and request an existing operation with the same deterministic result as manual editing. Sensitive system and file actions retain direct user control.

| Milestone | Evidence or next gate |
| --- | --- |
| Foundation · A01–A15 | LM Studio and the four cloud transports share validation and approval. Offline integration verified. Live cloud checks remain optional. Desktop close waits for the latest save, with isolated macOS failure and retry evidence. Forced termination and other operating systems remain open. |
| 0.5 · W01–W06 | Integrated workspace and persistent conversation implementation complete. Native interaction checks include local inference and restart. Hands-on mouse capture remains a separate check. |
| 0.7 · U01–U06 | Restricted A2UI and deterministic clarification implemented for rooms. The [U04 comparison](evaluation.md#template-selection) remains opt-in and outside acceptance. Unfinished requirements can reopen without approval. |
| Native editor · N01–N42 | Home offers inspection and creation together. A09 extends natural language selection to native workflows, readers, camera actions and manual handoffs across N01–N42. N36 supports direct viewport navigation. Walk remains user-controlled. The [Gemma rerun](editor-intent-results.md) passed 198/198 routing cases. Execution requires separate verification. The [matrix](native-coverage.md) tracks shipped local requests, domain checks and outstanding interaction evidence against the [18 gates](acceptance.md#acceptance-gates). |

The [session architecture](architecture.md#conversation-session) documents shared ownership for Phase 0. The Phase 0 [lifecycle checks](evaluation.md#cross-feature-workflow) cover shared task behavior across the editor and a mixed conversation with ten approvals. Keep provider intelligence, deterministic routing and platform release evidence separate. The existing scope and remaining gates still apply.

“Add garden” retains measurements and offers real zone types alongside the outdoor room choice. See [language coverage](capabilities.md) and the [user guide](../../docs/ai-user-guide.md).

**Openings · N19–N21.** [Door and window forms](../../docs/ai-user-guide.md#doors-and-windows) use existing floor geometry to identify and highlight wall pieces. Users choose the host and approve the placement.

**Furniture · N23–N26.** Interactive cards and reviewed item edits use the live catalog. Placement resolves the asset description and room locally, with room-scoped walls and either a 2D plan pick or exact coordinates. [Furniture follow-ups](evaluation.md#furniture-follow-ups) support explicit displacements, rotations and scale changes. Run the [sofa walkthrough](acceptance.md#sofa-acceptance-walkthrough) alongside the manifest sweep. Phase 4 owns recommendations, automatic arrangement and full-room furnishing.

**Exit review.** Independent engineering review [approved the reviewed snapshot with documented non-blocking limitations](evaluation.md#native-parity-verification). Gate 18 still requires product-owner sign-off on manual evidence, Q01, the A10 baseline and the A03/V03 mocked-cloud boundary.

Apply the [coverage gate](acceptance.md#native-coverage-gate) to every native row, supported verb and subtype. Manual guidance alone leaves a design operation open. Retain tested handoffs for controls requiring direct user action, including file access and recovery. Evidence must include manual parity, deterministic forms, permission checks, cancellation, non-destructive review, atomic failure, undo, restart and provider-independent tests. Record outstanding limitations explicitly. The [evaluation guide](evaluation.md) applies throughout all phases.

## Interactive planning

**Phase 1 · P01–P09.** First compute “right of Reception” for one rectangle. Resolve the named room on the active floor, side, alignment and conflicting coordinates. Ask when ambiguous. Calculate candidates in editor code, explain no-fit outcomes and preview before approval. Test shared edges, corner contact, irregular polygons, overlap, manual changes, undo and restart before enabling the future SpatialPlacementPicker. Phase 0 can check an explicit origin against a named neighbor.

Build toward progressive briefs, measurement evidence, linked edits across rooms and floors and coordinated circulation. Ordinary wall, door and window operations move into Phase 0. Reasoning about a connected redesign stays here. Proposed additions include columns, beams, roof geometry, annotations and checkpoints. Structural analysis requires a separate decision.

## Provider extension

**Phase 0 · A03, V02, V03, V06.** Gates 11–16 have implemented LM Studio, OpenAI Responses and Chat Completions, Claude Messages and Gemini GenerateContent with session credentials and explicit switching. Cloud adapters have [offline integration evidence](evaluation.md#phase-0-provider-acceptance). Live cloud testing is optional and pending. [Antigravity](provider-contracts.md#antigravity-assessment) remains disabled after assessment. Gates 17–18 remain open for regression, privacy, release verification, public documentation and independent review. The [coverage matrix](native-coverage.md#evidence-by-group) records the new surface, opening, selection and measurement checks and identifies remaining physical and platform checks. See the [acceptance criteria](acceptance.md#acceptance-gates).

**Proposed Phase 1.1 · V01, V04, V05 and deferred V03.** Additional local runtimes including direct MLX, Ollama and llama.cpp, intelligent routing, protected credential custody, vision, structured output and streaming remain future work. General external agents remain in Phase 11.

## Drawing recognition

**Phase 2 · D01–D05.** Calibrate sketches, architectural images and PDF pages against known measurements. Trace imagery, flag uncertain geometry and preview editable rooms and openings. Reconcile imported observations with manual edits. CAD and BIM import remain candidates separate from current DXF export.

## Spatial intelligence

**Phase 3 · S01–S06.** Derive room relationships and dependencies from current project geometry. Validate constraints, access and circulation before generating or optimizing alternative layouts. A home knowledge graph describes relationships without committing to a database technology. Design memory and project-scoped semantic retrieval have proposed homes here. Evaluate relevance, provenance and deletion before introducing embeddings.

## Furniture intelligence

**Phase 4 · F01–F03.** Phase 0 places an existing catalog asset at an explicit point. Phase 4 recommends suitable products, solves placement with collisions, door swings and access paths, then compares coordinated furnishing plans. Respect user-locked positions and retained assets.

## Inspiration and assets

**Phase 5 · I01–I09.** Create room boards from authorized references, including a proposed Pinterest workflow. Extract style, colors and materials, match real products and generate dimensioned custom assets from briefs or images. Track provenance, rights, version and scale in a dynamic catalog. User GLB import and themed packs are proposed extensions.

## Full interiors

**Phase 6 · R01–R08.** Coordinate room and whole-home style, surfaces, flooring, wall decoration, curtains, kitchens, bathrooms, ceilings, false ceilings and lighting. Turn accepted arrangements into editable elements with fixture, clearance and service relationships. Selecting an existing finish or placing an existing lamp remains Phase 0.

## Engineering review

**Phase 7 · E01–E05.** Add revision-aware engineering layers, outlets, switches, lighting controls, service requirements, loads, circuits and proposed cable routes. Separate design assumptions and professional sign-off. Any affected downstream layer must show its review status after a change.

## Building services

**Phase 8 · H01–H04.** Coordinate water supply, drainage, air conditioning, ventilation, equipment space and access with fixture positions and existing service layers. Surface incomplete routes and design conflicts.

## Networking and automation

**Phase 9 · T01–T03.** Plan Ethernet, equipment, cameras, sensors, smart devices and automation rules. Verify endpoint relationships, power and route dependencies. Simulated automations must remain separate from real device control.

## Rendering and budgets

**Phase 10 · B01–B09.** Compare photorealistic and AI-enhanced views with the editable revision. Daylight exploration and video tours are proposed extensions. Trace quantities, product counts, bills of materials, supplier estimates, labor and finishing costs back to their units, assumptions and sources. Show budget impact and missing prices.

## External agents

**Phase 11 · X01–X03.** Expose permissioned MCP operations and bounded external agent proposals only after internal validation, consent and approval work independently of the caller. Whole-home optimization compares architectural, interior, engineering and budget trade-offs. Preserve locked constraints and local review.

## Scope changes

[Proposed and candidate entries](feature-register.md#unassigned-backlog-and-original-exclusions) retain older ideas and exclusions. Arabic and English UI with RTL support is proposed within Phase 0. Collaboration, sync and additional clients remain decisions for later review. Phase assignments organize work without making release commitments. Move an ID with its dependencies when priorities change.
