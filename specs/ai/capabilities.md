# Assistant and editor capabilities

This page describes current behavior. See the [operation matrix](native-coverage.md) for inspection, creation, modification and removal by entity, the [acceptance criteria](acceptance.md) for verification and the [master feature register](feature-register.md) for product scope.

Ask “What can you add?” for a local overview. [Editor presets](../../src/editor/presets.ts) define the available room kinds and zone surfaces. The [language mapping](../../src/ai/features/floor-planning/capabilities.ts) recognizes common English labels. Use explicit names such as “a bedroom named Study” to distinguish names from types.

## Rooms

Every kind below supports manual editing, read-only room inspection and an approved rectangular proposal. Missing details use the same interactive forms for all kinds. A label such as “living room” also works with the word “room” omitted. The second column lists additional wording.

| Room kind | Other labels | Geometry and limitations |
| --- | --- | --- |
| generic | generic room | Enclosed. “Room” alone asks for a type. |
| living | living room, reception, lounge | Enclosed |
| bedroom | bedroom | Enclosed |
| kitchen | kitchen | Enclosed, no fittings |
| bathroom | washroom | Enclosed, no fixtures |
| dining | dining room | Enclosed |
| office | study | Enclosed |
| hallway | hall, corridor | Enclosed |
| garage | garage | Enclosed, no automatic door |
| storage | storage room, storeroom | Enclosed |
| outdoor | outdoor room | Wood floor, no ceiling or walls of its own. No railing, planting or paving. |

The [room action](../../src/editor/rooms.ts) supplies ordinary defaults. Interior overlap with rooms on the same floor fails validation, including for outdoor rooms. An adjacent indoor room retains its exterior wall. The assistant does not test clearance from every other object.

“Garden”, “patio”, “terrace” and “balcony” keep the requested name and measurements while the representation is unresolved. Select **Outdoor room** or reply with those words to accept the wood floor representation. This choice still requires review and approval. For a real garden zone, choose a surface and position. The editor also supports drawing this polygon by hand. The sample house uses Grass and Patio zones. The furnished Garden Terrace & Patio template instead uses an outdoor room with a concrete finish and catalog items.

## Other editor operations

Use these short requests to open deterministic controls. Current labels and IDs come from the active design, built-in library or personal templates. Coordinates and dimensions are metres. Use one command at a time. The [matrix](native-coverage.md) separates operation coverage from manual verification.

| Goal | Examples |
| --- | --- |
| Inspect locally | List history, Show view, Show floor summary, Show defaults, List projects, Find projects matching Cedar, List room details, List materials, List zones, List walls, List stairs, List openings, List quantities, List selection, List catalog page 2, Save status |
| Project | Open project, Open sample, Rename project, Edit project description, Duplicate project, Delete project, Close project |
| Floors | Add floor, Add floor with details, Add basement, Edit floor, Duplicate floor, Move floor up, Move floor down, Switch floor, Remove floor |
| Rooms | Add polygon room, Reshape room, Insert corner, Move corner, Move edge, Delete corner, Rename room, Retype room, Set floor material, Set wall color, Set ceiling, Remove room |
| Outdoors | Add zone, Add polygon zone, Edit zone, Reshape zone, Remove zone, Set site boundary, Clear site boundary |
| Construction | Add wall, Edit wall, Remove wall, Add fence, Add door, Edit door, Remove door, Add window, Edit window, Remove window, Add stair, Edit stair, Remove stair |
| Catalog | Show sofas, Add furniture, Move furniture, Rotate furniture, Rename furniture, Elevate furniture, Resize furniture, Recolor furniture, Remove furniture, List favorites, Edit favorites, List recent items |
| Templates | List templates, Stamp template, Save template, Delete template |
| Selection | Select entity, Box select, Edit selection, Move selection, Rotate selection, Copy, Cut, Paste, Duplicate selection, Delete selection, Undo, Redo |
| Direct camera navigation | Switch to 2D view, Switch to 3D view, Reset the camera, Fit the entire design on screen, Fit selection, Top view, Front view, Isometric view |
| Workspace | Measure, Walk, Change view, Change units, Change theme, Change defaults, Settings |
| Files | Save project, Import project, Export project, Export PNG, Export GLB, Export PDF, Export SVG, Export DXF, Export CSV |

Enter a complete ordered polygon as `0,0;6,0;6,4;0,4`. Reshaping uses a replacement outline. If an opening would be lost, move or remove it explicitly first. Stairs can be placed without an upper floor. Review the rise and warnings. Floor duplication copies rooms, free walls and openings. Templates, settings and native file or project controls have different history boundaries from design edits.

With a checked model, you can describe an operation in your own words. For example, “Could we put in another storey upstairs?” can open the floor form. Smart Floor handles recognized shortcuts and form replies locally. For unresolved requests the model can choose a workflow, reader, camera action or handoff available in this workspace. Check the selected action and supply any missing details before approval. Automatic arrangement, relative placement and free-form multi-step design are outside this phase.

## Short replies

Use a current choice by name or ID. If two labels match, choose the exact ID. During “Set floor material”, replying “Pool” can identify a room called Pool. “Add pool” explicitly changes tasks. A local inspection such as “List room details” preserves a current unfinished editor task.

After approving a room, try “Change its floor finish to tile.” For a compatible edit, “it”, “that one” and “the previous one” refer to the latest tracked family. After adding a door and zone, use “Move the previous sofa 1 metre to the left” to identify the last tracked item if it still matches. This limited reference applies within the current conversation, floor and revision. A manual edit can require choosing the target again.

## Furniture follow-ups

In a 6 × 5 m Reception starting at (0, 0), try these messages in the same conversation.

1. “I need to add a sofa.” Choose a card or say “I want the 2-seat one.”
2. “Put it in the Reception.” The target must identify a room on the current floor.
3. “Place it at X = 3m, Y = 2m, rotated 90 degrees.” Review and approve placement.
4. “Rotate the sofa another 90 degrees.” Approve to turn it to 180°.
5. “Move the sofa 1 metre to the left.” Approve to move the center to (2, 2).
6. “Increase its size by 20%.” Review the new dimensions and approve.
7. “Change its name to My Sofa.” Approve to rename this instance.
8. “Remove My Sofa.” Reject to keep it or approve to remove it.

Each edit needs its own approval. Left and right follow the plan X axis. “It” and “its” refer to a just-applied furniture change in the same conversation, project, floor and design revision. If a reference is ambiguous or stale, select the item and enter the desired values in the form. Use explicit positions for new furniture.
