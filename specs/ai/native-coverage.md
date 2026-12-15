# Phase 0 native editor coverage

[Master feature register](feature-register.md) · [Acceptance criteria](acceptance.md) · [Room types and language examples](capabilities.md)

The assistant should make an existing editor operation available with the same editable result. Placing a specified sofa at a supplied point qualifies. Choosing and arranging the contents of a reception comes later. The [requirements](../requirements.md), [design](../design.md) and [manual milestones](../implementation.md) describe intent. The linked implementation determines what can be reused.

**Phase 0 completion rule.** Every existing design operation needs a working assistant path. A manual instruction, a matching keyword or a read-only lookup leaves the corresponding edit open. Track each supported verb and subtype independently, including edits available through selection, Inspector and 3D handles. A dash only excludes a verb that makes no sense for that row or is covered under another ID. User-controlled file access, recovery and system controls retain their separate safety boundaries.

Native coverage is required across providers. Track editor parity independently of the [provider and release gates](acceptance.md#acceptance-gates). A model listing or a mocked exchange cannot establish native runtime support.

## Reading the matrix

- **Inspect, create, modify and remove** describe implemented paths. A dash means inapplicable or addressed elsewhere. The [model registry](../../src/ai/features/floor-planning/registry.ts) exposes at most three functions. [Local descriptors](../../src/ai/features/native/tasks.ts) and [scoped readers](../../src/ai/features/native/readers.ts) handle other requests without provider access. See the evidence below before inferring verification from a path.
- **Inputs** always include the current project and revision for edits, the active floor for floor entities and resolved IDs for existing targets. Use metres and degrees. Labels can start a lookup. An ambiguous label requires a choice. The application allocates IDs for new entities.
- **Form** identifies the trusted input control. Points use ordered text, cards use the editor catalog, and pickers resolve current IDs. See [A2UI](a2ui.md). Regression cells are acceptance obligations, including outstanding cases.
- **Review** is required for each proposed mutation. **Read** means a scoped result without a design approval. **Diff** shows before and after, **plan** overlays geometry, **impact** enumerates indirect effects and removals. Each needs a separate approval after validation. **Handoff** requires a user action in the existing interface. Even a local settings change needs approval if requested by AI. Cloud disclosure always applies separately.
- **Work** estimates the adapter cost after shared safeguards. **S** wraps an existing operation, **M** extracts a shared rule or adds a preview, **L** needs a new transaction, dependency or permission boundary. These estimates are proposals. The final column adds to the [common regression gates](acceptance.md#verification).

## Home, projects and floors

See [Home](../../src/ui/HomeView.vue), [store](../../src/editor/store.ts), [repository](../../src/db/repo.ts), [floor stack](../../src/editor/floors.ts), [floor controls](../../src/ui/FloorsModal.vue) and [conversations](../../src/db/conversations.ts). Covers FR-01–04 and FR-10–14.

| ID and manual operation | Inspect | Create | Modify | Remove | Inputs and form | Existing rules and gaps | Review | Work | Regression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N01 Create or inspect project | Identity and geometry | From Home | N03 | N04 | Name, optional description · text | Name guard, one project and ground floor transaction with thread link. No project undo | Creation summary, explicit approval | S | Reject, single creation, rollback, correct thread, reopen |
| N02 List, search, open, close, sample, thumbnails | Local list and search | Sample handoff | Open or close handoff | — | Query or project ID · picker | Project list is local. Switching rebinds history and can stop work. Thumbnail follows save lifecycle | Read list locally, handoff switch or sample | M | No cross-project context, save on exit, load sample once |
| N03 Rename or edit project details | Project details | — | Active or closed project | — | ID, name or description · text | Home updates a closed project outside design history. Active edits synchronize the list through execute, undo and redo | Diff | M | Active and closed project, blank name, unchanged thread |
| N04 Duplicate or delete project | Project choices | Duplicate handoff | — | Delete confirmation | ID, copy name or delete intent · picker | Deep copy remaps IDs. Deletion cascades to archived and active chats, no ordinary undo | Impact, handoff until recoverable | L | Copy excludes chat, cancel deletion, count histories, recovery |
| N05 Switch floor and visibility | Floor details | — | Switch and visibility | — | Floor ID, active, ghost or all · select | Switching floor invalidates stale forms and reviews. Visibility is view state | Read or handoff | S | Basement, same names, change and switch back |
| N06 Add top floor or basement | Stack | Add top or basement | — | — | Above or below, defaults · select and numbers | Elevations use height and slab. Insert, restack and revision are staged together. Use Add floor with details to override name, height and slab | Stack diff | L | Below zero, failure between writes, undo active floor |
| N07 Rename, change height or slab, reorder | Stack | — | Height, slab, name and order | — | Name, height, slab or direction · fields | UI limits height to 1.8–10 m and slab to 0–1 m. Reordering restacks and changes stair rise | Impact on levels and stairs | L | Top and bottom, stair rise, old elevations on undo |
| N08 Duplicate layout on top | Impact counts | Copy structural layout | — | — | Source floor ID · picker | Copies rooms, free walls and openings with remapped hosts and source height. Excludes stairs, items and zones | Impact with exclusions | L | Host references, omitted classes, midway failure |
| N09 Remove floor | Impact counts | — | — | Reversible | ID and dependent list · picker | Last floor protected. History captures the stack and dependent rows | Impact counts and stack | L | Last floor refusal, every child type, restore exact IDs |

## Rooms, site and outdoor spaces

See [room tools](../../src/editor/tools/room.ts), [room action](../../src/editor/rooms.ts), [selection operations](../../src/editor/tools/select.ts), [zone and site](../../src/editor/tools/zone.ts), [presets](../../src/editor/presets.ts), [Inspector](../../src/ui/Inspector.vue) and [rendering](../../src/scene/builders.ts). Covers FR-20–27, FR-50–52 and FR-94.

| ID and manual operation | Inspect | Create | Modify | Remove | Inputs and form | Existing rules and gaps | Review | Work | Regression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N10 Rectangular room, all 11 kinds | Room details | All kinds | N13–15 | N32 | Type, name, width, length, X/Y · RoomConfiguration, RoomTypePicker, RoomName, DimensionInput, StartingPoint | Minimum 0.3 m, unique name, default origin only for first room. AI checks precision and interior overlap | Plan and summary | S | Shared edge, corner, identical polygon, wrong units, duplicate call |
| N11 Outdoor room and garden clarification | Room or zone | Wood floor or zone | N14–16 | N32 | Same fields with explicit outdoor selection · restricted room forms | Wood floor, no own walls or ceiling. Garden, patio, terrace and balcony require clarification. No zone conversion | Plan with material and wall behavior | S | Garden → 20m * 8m → 160 m², forged type, restart, indoor neighbor |
| N12 Draw a polygon room | Room details | Ordered corners | N13 | N32 | Ordered corners, name, kind · points | Simple ordered polygon, finite coordinates and interior overlap checks | Plan with area | L | Winding, collinearity, crossings, concavity, contact, interior overlap |
| N13 Move, reshape, insert or remove corners | Room details | — | Replace outline, translate, move edge or edit vertex | Remove vertex or replace outline | ID and delta, edge or vertex edit · picker and numbers | Numeric edits and full replacement refit hosts and reject lost openings | Plan and impact | L | Split edge, shorten host, shared edge, move back, undo dependent changes |
| N14 Edit room name, floor finish, wall color, ceiling | Finishes and properties | — | All listed fields | — | Target and explicit property · text, select, choice | Inspector dispatches updates. Six finishes are wood, laminate, tile, marble, carpet and concrete. Only indoor rooms accept wall color and ceiling changes | Diff with swatch | S | Invalid enum, blank name, multi-floor names, ambiguous target, zone name collision, undo and reopen |
| N15 Change room kind and derived boundaries | Kind and walls | Derived | Retype and refit | Derived | Target and kind · select | Shared edges derive from room polygons. Outdoor transition affects walls and openings. No independent wall row | Impact on walls and hosts | L | Shared wall thickness, outdoor transition, no orphan opening |
| N16 Grass, patio, path, driveway and pool zones | Active floor | Rectangle or polygon | Shape, kind, depth | Delete | Kind and polygon or confirmed rectangle dimensions and origin, pool depth · select, numbers, points | Garden tool normalizes winding and initializes pool depth to 1.5 m. Zone has no name field. Keep surface layering and pool cutout rules | Plan with color, area and depth | M | Five kinds, no room or walls, grass under paving, pool depth, change type, undo |
| N17 Draw, replace or clear site | Outline | Draw | Replace | Clear | Project polygon or clear · points | Single project outline via updateProjectCmd. Replacing discards old outline unless undone | Plan showing old and new | M | Winding, crossing, site area, clear and undo across floors |

## Construction elements

See [wall tool](../../src/editor/tools/wall.ts), [opening tool](../../src/editor/tools/opening.ts), [wall and host model](../../src/editor/model.ts), [stair tool](../../src/editor/tools/stair.ts), [solver](../../src/editor/stairs.ts) and [scene sync](../../src/scene/sync.ts). Covers FR-28, FR-30–33, FR-40–44 and FR-51.

| ID and manual operation | Inspect | Create | Modify | Remove | Inputs and form | Existing rules and gaps | Review | Work | Regression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N18 Free wall or fence | Wall list | Wall or fence | Endpoints and properties | Delete with openings | Endpoints, kind, height, thickness · numbers and select | Minimum segment 0.05 m. Fence defaults differ. Manual chain commits segments separately. Hosted changes need impact checks | Plan, impact for hosts | M | Zero length, chain undo, fence defaults, move or delete with openings |
| N19 Door placement | Hosts and presets | Add | N21 | N21 | Host edge, center offset, preset, hinge and swing · picker and select | Door presets single, narrow, wide, double, opening. Custom dimensions and clash checks use the actual host. Review highlights the opening segment | Plan and swing arc | M | Both sides of shared wall, end margin, double leaves, open passage |
| N20 Window placement | Hosts and presets | Add | N21 | N21 | Host edge, offset, preset, width, height, sill · picker and numbers | Standard, small, wide and french presets with host fit and sill checks | Plan and elevation | M | Sill limits, short wall, door clash, correct cutout |
| N21 Move, resize, change or remove opening | Openings | — | Rehost, preset, dimensions and props | Delete | Opening ID, changed fields, host if moved · fields | Shared host checks reject clashes and implicit offset adjustment | Diff and plan | M | Host lost, collision on resize, preset reset, undo hole and symbol |
| N22 Place or edit stairs | Shape and parameters | All shapes | Geometry, position and rails | Delete | Straight, L, U or spiral, base, rotation, width, step count, going and rails · fields | Solver derives rise and warnings. Top-floor gesture may add a floor. Never add one silently | Footprint, rise, warnings and destination | L | All kinds, missing upper floor, rise, going and stride warnings, rail rules, walk and undo |

## Furniture and templates

[Manifest](../../src/catalog/manifest.ts) inventory at this review totals 84 entries across living (15), bedroom (10), kitchen (14), bathroom (8), office (7), decor (11) and outdoor (19). [Catalog lookup](../../src/catalog/index.ts) and [catalog UI](../../src/ui/CatalogPanel.vue) supply the actual choices. IDs such as `sofa-2`, `sofa-3` and `sofa-l` identify definitions. A placed item has its own ID. Inspect the runtime list on every proposal. Counts and example IDs are documentation, never a second registry.

See [placement](../../src/editor/tools/item.ts), [templates](../../src/editor/templates.ts), [stamp](../../src/editor/tools/room.ts) and [template saving](../../src/ui/SaveTemplateModal.vue). Covers FR-22, FR-51 and FR-60–66.

| ID and manual operation | Inspect | Create | Modify | Remove | Inputs and form | Existing rules and gaps | Review | Work | Regression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N23 Browse, search, filter, preview catalog | Search, cards and filters | — | — | — | Query, category, page or exact ID · cards and filter | Reuse catalog search, lookup and local thumbnails. Cards show ID, name, category, width × depth × height, mount, variants and scale limits. Check the displayed page before accepting a click and check the query again on submit | Read, selection only | S lookup, M cards | Search parity, all categories and IDs, no matches, missing image, stale or forged choice |
| N24 Place catalog item or garden asset | Definition and footprint | Place instance | — | — | Selected catalog ID, optional target room ID, center X/Y, rotation, elevation or ceiling gap, variant, scale, mount details · cards, picker and fields | Share placement and footprint math. Resolve grid, wall side and natural variation before review. Check any requested room against final footprint | Detached plan and exact transform, then approval | M | Floor, wall, ceiling, plant, target before asset, search and variant corrections, wrong room, cancel, duplicate, undo/redo, reopen |
| N25 Edit or remove placed items | Instance list | — | Transform, finish, elevation and name | Delete | Placed item ID, operation and changed fields · picker and fields | Resolve on active floor. Share selection transforms and Inspector limits for move, rotate, uniform resize, elevation, rename and variant. Remove by instance | Detached before/after or removal highlight, then approval | M | Same asset twice, [return after other edits](evaluation.md#cross-feature-workflow), each edit, invalid bounds, unchanged fields, stale selection, rollback, project isolation |
| N26 Favorites and eight recent items | Favorites and recent | Favorite | Recent on placement | Unfavorite | Catalog ID, explicit favorite choice · choice | App settings independent of project. Recents follow successful placement | Local handoff or preferences diff | M | No recent after reject, order and deduplication, no cloud leakage |
| N27 Browse and stamp templates | Local template list | Stamp at point and turn | — | — | Template ID, center, quarter-turn · picker and numbers | 23 built-ins plus local templates. Reject missing IDs before the editor’s rectangle fallback. Stamp batches transformed items with a room | Read then plan all children | M | Built-in and custom, stale ID, missing item, four rotations, one undo |
| N28 Save and delete custom templates | Custom list | Save from room | — | Delete custom | Room ID, label, name, kind, include items or custom ID · fields | Extraction centers geometry and includes same-floor item centers inside. Library uses app storage outside undo | Contents diff, handoff for removal | L | Cross-floor exclusion, built-in protection, failure and restart |

### Furniture acceptance by operation

All entries below are required. See [verified increments](#verified-increments) for current evidence.

| Operation and parent ID | Shared source and expected interaction | Evidence required |
| --- | --- | --- |
| Search and inspect (N23) | Use the panel’s category filter and `search` over names, tags and categories. Resolve an exact ID with `catalogItem`. Page results in catalog order. | Enumerate every runtime entry across pages. IDs and metadata match the panel. An empty result allows refinement without substitution. |
| Select an asset (N23) | Local A2UI cards use `thumbnail`, name, category, formatted dimensions and an ID bound to that result set. Show placement mode and available options. | Mouse, keyboard and equivalent text select the same ID. A missing thumbnail has a labeled fallback. A missing definition blocks placement. Choosing a card never arms a manual tool or edits the plan. |
| Choose a target (N24) | Offer actual active-floor rooms when relevant. Keep an explicit floor point available for unassigned and outdoor items. Ask for missing coordinates and angle. | Disambiguate duplicate names by floor and geometry. Confirmed choices survive follow-ups. An incompatible point prompts correction. No implied automatic layout. |
| Add (N24) | Share [placement](../../src/editor/tools/item.ts) calculations and `itemFootprint`. Show final center, orientation, scaled dimensions, variant, elevation and mount. | Each asset can be placed on a suitable synthetic fixture. Compare preview, manual result, approved item and reopened record. No silent grid shift, free placement of a requested wall mount or resampling on approval. |
| Inspect and move (N25) | Use [placed items](../../src/types.ts) and [selection](../../src/editor/tools/select.ts) by instance ID. Distinguish absolute center from displacement. | Move one of two identical sofas. Keep the other item, unrelated properties and other floors unchanged. |
| Rotate and resize (N25) | Reuse [Inspector](../../src/ui/Inspector.vue) angle normalization and uniform scale bounds. Show the resulting dimensions. | Test an absolute angle and a relative turn, scale endpoints and out-of-range values. Ask on incompatible width and depth. Preserve an existing nonuniform template scale during unrelated edits. |
| Change properties (N25) | Apply a validated variant, name, height above floor or ceiling gap. Only offer fields supported by that definition and selection. | Reject unknown variants before renderer fallback. Check vertical limits and ceiling semantics. A rename never changes the asset ID. |
| Remove (N25) | Highlight the exact placed instance. Reuse [entity commands](../../src/editor/commands.ts) and N32 for selection deletion. | Reject leaves it intact. Approve removes only that instance. Undo restores its original ID and transform. Redo removes it again. The catalog remains intact. |
| Maintain shortcuts (N26) | Keep favourites and recent items in local settings. Update recents only after successful placement. | Search, selection, preview, rejection and failed writes leave shortcuts untouched. Settings failure cannot replay a design command. |

The [item model](../../src/types.ts) stores a floor ID and transform. A room is a constraint on the request, not an extra stored owner. Check the full rotated footprint against the specified room, including concave edges, using shared geometry. This is a proposed validation step. The current placement tool does not establish furniture clearance or infer an optimal position.

## Editing, measurements and views

See [commands](../../src/editor/commands.ts), [clipboard](../../src/editor/clipboard.ts), [rotation](../../src/editor/rotate.ts), [snapping](../../src/editor/snapping.ts), [units](../../src/editor/units.ts), [summary](../../src/editor/summary.ts), [shortcuts](../../src/editor/shortcuts.ts), [view controls](../../src/ui/EditorView.vue) and [walk](../../src/scene/walk.ts). Covers FR-70–75, FR-80–84, FR-90–96 and FR-100–102.

| ID and manual operation | Inspect | Create | Modify | Remove | Inputs and form | Existing rules and gaps | Review | Work | Regression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N29 Select, box-select, inspect, fit, multi-edit | Selected IDs | — | Box, ID, shared fields and fit | Exclude | Scoped IDs, property and value · list | Inspector exposes common fields by type. Selection can change during requests | Read selection by request, diff every affected ID | M | Mixed values, drift during review, no hidden targets |
| N30 Move and rotate groups, including 3D item edits | Transform preview | — | Move and rotate | — | IDs, displacement or pivot and degrees · list and numbers | Detached patches validate the transformed selection before one history command | Plan including dependent openings | L | Mixed selection, custom pivot, cancel, rollback, one undo |
| N31 Copy, cut, paste and duplicate | Selected entities | Copy, paste or duplicate | — | Cut | Source IDs, destination floor, center · picker | Clipboard clones hosts and openings and remaps IDs. No standalone opening copy. Avoid implicit clipboard reads | Impact with destination | L | Fresh IDs, no orphan, no private clipboard disclosure, cut failure |
| N32 Delete selected entities | Selection and dependants | — | — | Selected entities | Typed IDs, dependents · list | Removal commands capture dependent openings. Selection deletes openings first | Impact with explicit deletion approval | M | Duplicate targets, host plus opening, restore order and IDs |
| N33 Undo and redo | History label | — | Undo and redo | — | Direction and exact stack entry · select | 200 commands per session. Can include manual edits. No approval recovered from history | Review exact stack entry and direction | L | Interleaved manual edit, stale top, failed inverse, project switch |
| N34 Measure, snap, numeric entry and overlays | Room and wall lengths | — | Dimensions, labels, measure handoff | — | Points or edge, unit, snap mode, labels · points and fields | UI supports display conversion, live lengths, angles, wall dimensions, grid, edge, vertex, midpoint and alignment snaps. AI accepts metre grammar only | Review toggles. Use native pointer for live snaps and angles | M | Metric and imperial display, attached units, signs, zoom independence |
| N35 Areas and counts | Summary and quantities | — | — | — | Floor or project scope · select | Summary computes polygon sum, gross including exterior walls, site area and counts. No verified usable-area survey | Read | S | Empty plan, shared and outdoor edges, site, units, updated counts |
| N36 Plan, 3D, orbit, pan, zoom, fit and presets | View choices | — | Plan, 3D, fit and preset handoffs | — | View, target, visibility · select | Top, front and isometric presets. Locate and Show room are user controls | Handoff, no camera takeover | S | Fit selection, restore view, no writes, review visibility |
| N37 Walk and keyboard controls | View choices | — | Walk handoff, manual input | — | View, focus, command selection · existing UI | Walk owns pointer, stair and collision handling. Palette, help and shortcuts are user controls | Handoff only | S | Escape, keyboard focus, blocked approval in walk, no simulated input |
| N38 Units, theme and design defaults | Local settings | — | Theme, units and defaults | — | Unit, theme, grid, height, slab, wall defaults · fields | Settings persist across projects. Some change derived geometry. Keep provider secrets outside this operation | Preference diff or handoff | M | Settings drift, two projects, metric storage, dark and light |

## Files and durability

See [export menu](../../src/ui/TopBar.vue), [export dialogs](../../src/ui/ExportModal.vue), [project transfer](../../src/export/project.ts), [schedule](../../src/export/schedule.ts), [SQLite](../../src/db/sqlite.ts) and [recovery checks](../../src/db/recovery.check.ts). Covers FR-110–113 and FR-120–123, plus exports beyond the initial requirements.

| ID and manual operation | Inspect | Create | Modify | Remove | Inputs and form | Existing rules and gaps | Review | Work | Regression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N39 PNG, GLB, PDF, SVG and DXF export | Format request | Save dialog | — | — | Format, resolution, floor set, paper, orientation, scale as applicable · select | PNG current view, GLB active or all, PDF one or all, SVG and DXF active. Use native save dialog | Scope summary, handoff file write | M | Correct floors, no review overlay, cancel and overwrite handling |
| N40 CSV quantities | Local schedule | Save dialog | — | — | Scope and units · select | Existing whole-project schedule groups room finishes, opening sizes and item variants. Escapes spreadsheet formulas. No pricing | Read summary, handoff file write | S | Counts, imperial units, outdoor wall area zero, hostile labels |
| N41 Project import and export | Project choices | Import or export dialog | — | — | User-selected .smartfloor file or project ID · native dialogs | Standalone SQLite transfer remaps IDs and excludes chat. Imported data needs validation | Impact, handoff file access and import | L | Corrupt or unsupported input, remap, no private conversations, round trip |
| N42 Autosave, backup, restore and recovery | Save status | Save handoff | Recovery in app | — | Local save state or user-selected recovery option · existing UI | Queued saves, backups, migrations, quarantine after rollback uncertainty. Close waits for pending generations and stays open on a save error | Local status, recovery stays user-controlled | L | Fault injection at Home and editor, retry, integrity, close during queued save |

The register tracks safe access for each row. Some capabilities belong behind a user-operated control even at full coverage. A provider must never receive an arbitrary command, filesystem path, database handle, key, script, URL or simulated gesture as an editor tool.

## Verified increments

The following evidence supersedes the original gaps for the listed verbs. Other verbs remain open. A SQLite snapshot round trip is separate from a native restart.

- [Discovery checks](../../src/ai/orchestration/discovery.check.ts) cover context filtering, duplicate registration and dispatch after eligibility changes.
- [Reader checks](../../src/ai/features/native/readers.check.ts) cover local active-floor inspection, project totals, paged catalog IDs and switching projects.
- [Outdoor checks](../../src/ai/features/native/native.check.ts) cover all zone kinds, explicit origin, polygon editing, pool depth, site outline, cancellation, undo, redo and reopened SQLite data.
- [Room edits](../../src/ai/features/native/native.check.ts) cover each finish, rename, ceiling, wall color and undo.
- [Catalog checks](../../src/ai/features/native/furniture.check.ts) exercise each definition and declared variant with valid mount input, item changes, removal and undo. Session coverage includes text selection, ambiguous rooms and items, explicit deltas, scale bounds, stale submissions, stale pronouns and snapshot isolation. [Mac restart evidence](evaluation.md#furniture-follow-ups) covers a pending placement and an edited sofa. Mount-specific checks remain separate.

- [Construction checks](../../src/ai/features/native/construction.check.ts) cover polygon creation, replacement and deletion, every door and window preset, host fit and refit rejection, free walls and fences, all built-in stamps at four turns, transforms, clipboard, stairs and same-kind edits.
- [Stack checks](../../src/editor/stack.check.ts) inject failures during duplication, revision writes, deletion, undo and redo. [Workspace checks](../../src/ai/features/native/workspace.check.ts) execute reviewed commands including selection changes, custom templates, project properties, floor review and history. [Handoff checks](../../src/ai/conversation/handoff.check.ts) verify one-use dispatch and revision expiry. A dispatch test ends before the operating system dialog.
- [Shared integration](../../src/ai/conversation/integration.check.ts) uses all five HTTP paths. [Evaluation](evaluation.md) distinguishes local inference, mocked cloud, browser and instrumented desktop results.

### Evidence by group

Pass means the cited checks exercise the listed path. Open includes untested subtypes, interaction evidence and known limitations. Deterministic checks passed in the recorded run. Desktop checks exercised a delayed save, a failed write, retry, a new edit during a write and reopening. Force quit and storage that never returns still carry risk.

| Groups | Passing evidence | Open checks or limits |
| --- | --- | --- |
| **N01, N03** | Project creation, inspection, description, rename, reject, history and recovery | Creation and closed-project metadata updates have no design undo. Active names follow undo and redo |
| **N02, N04** | Home handoff dispatch for sample, new and import. Project switch isolation | Hands-on list, thumbnails, duplicate and delete confirmation, including archived chats |
| **N05–N09** | Switch, visibility, add above and below, name, height, reorder both ways, duplicate, reject removal, approve, undo and injected failures | Full cascade with every child type and native gesture parity |
| **N10–N11** | Every room kind and alias, outdoor ambiguity, retained dimensions and explicit placement | No automatic positioning |
| **N12–N15** | Polygon, adjacent boundary, corner and edge edits, reshape, overlap and loss rejection, retype, room deletion and all registered finishes | Complex concave reshapes and every rehost arrangement need further comparison |
| **N16–N17** | All registered surfaces, explicit rectangle, polygon, pool depth, reshape, delete, site set and clear | Visual layer order and site replacement interaction. Only convex pools cut holes in other surfaces |
| **N18–N21** | Free wall and fence lifecycle, room-hosted presets, move, clash and removal, free-wall windows | Full hinge, swing, rehosting, shared-edge and cross-floor combinations |
| **N22** | Add, edit and remove straight, L, U and spiral stairs. Solve rise and warnings | Walk traversal, stair wells and every rail setting. Add a destination floor separately |
| **N23–N26** | Catalog enumeration, missing thumbnail, retry, clear, card and text selection, named room, transform deltas, instance operations across manifest, favorites, SQLite, pending and applied sofa restart | Manual mounting on different wall faces, recents eviction and category navigation |
| **N27–N28** | Every built-in stamp and quarter turn, save, stamp and delete custom | Library changes outside design undo. Furnished custom restart |
| **N29–N33** | Box, ID, extend and exclude, homogeneous batch per family, stale target, mixed rejection, transforms, selection deletion, clipboard, history reader and stack binding | Every shared field combination, 3D pointer parity and multi-host clipboard combinations |
| **N34–N35** | Sides, areas, totals, schedule, dimension and label toggles, measurement dispatch | Interactive snap and angle checks and full display-unit comparison |
| **N36–N38** | Plan, 3D, visibility and fit state, preset dispatch, units, theme, Home defaults and Escape with dock focus | Native orbit, zoom, physical Walk, pointer lock and shortcut focus |
| **N39–N41** | Format dispatch, CSV controls, validated atomic import, rejected invalid files and transfer round trip | File dialogs, cancel and visual output inspection |
| **N42** | SQLite rollback/recovery checks and isolated macOS close failure, retry and delayed save/reopen | Native backup restoration and abrupt termination |
