# Live Gemma editor intent results

Tested on 2026-12-15 using `google/gemma-4-26b-a4b-qat` through LM Studio with four parallel slots and an 8,192-token context. All four full runs used the same [198 prompts](../../src/ai/evaluation/editor-prompts.tsv) and [runner](../../scripts/run-editor-intents.ts). Each operation and prompt style appears once per run. The model received no expected answer or previous messages.

The fixture is an in-memory project with a selected living room. A pass requires the requested workflow to reach detail collection or review without a conflicting local shortcut. No proposal was approved. These tests measure routing. They do not cover completing forms, executing edits or localized UI. Results may vary on repeat runs.

## Full runs

| Run | English | Typos | Arabic | Total |
| --- | ---: | ---: | ---: | ---: |
| Initial rerun | 66/66 | 64/66 | 64/66 | 194/198 |
| Updated intent selection | 66/66 | 65/66 | 66/66 | 197/198 |
| Wall and selection clarification | 66/66 | 66/66 | 66/66 | 198/198 |
| Session refactor | 66/66 | 66/66 | 66/66 | 198/198 |

The first run confused redo with undo, design defaults with a settings handoff, floor switching with inspection, and moving a sofa with moving the selection. The second run used temperature zero on the initial LM Studio routing request, supplied only the open-project flag for workspace context, and clarified the tool descriptions. It fixed those four cases but routed a misspelled wall removal to selection deletion. The next revision distinguished demolition of a wall or fence from deletion of an explicit selection.

## Latest results by operation

Gemma selected all 198 workflows correctly in one request each. The routing harness returned 176 collection plans and 22 review plans.

A separate offline comparison replayed the 198 selected IDs through the original and refactored sessions using mocked provider responses. All 198 matched on form data, transcript content, activity codes and proposal outcomes after excluding generated IDs, timestamps and timing metrics. Of the 22 review plans, 16 produced previews that the harness rejected. Six returned to a form because the fixture had no redo history or site boundary to clear. Neither session changed the design. The [mixed workflow](evaluation.md#cross-feature-workflow) separately exercises approved edits.

| Operation | English | Typo | Arabic |
| --- | --- | --- | --- |
| `box_select` | Pass | Pass | Pass |
| `edit_selection` | Pass | Pass | Pass |
| `defaults` | Pass | Pass | Pass |
| `undo` | Pass | Pass | Pass |
| `redo` | Pass | Pass | Pass |
| `project_name` | Pass | Pass | Pass |
| `project_description` | Pass | Pass | Pass |
| `select_entity` | Pass | Pass | Pass |
| `favorite` | Pass | Pass | Pass |
| `view` | Pass | Pass | Pass |
| `theme` | Pass | Pass | Pass |
| `units` | Pass | Pass | Pass |
| `above_floor` | Pass | Pass | Pass |
| `below_floor` | Pass | Pass | Pass |
| `duplicate_floor` | Pass | Pass | Pass |
| `edit_floor` | Pass | Pass | Pass |
| `up_floor` | Pass | Pass | Pass |
| `down_floor` | Pass | Pass | Pass |
| `remove_floor` | Pass | Pass | Pass |
| `switch_floor` | Pass | Pass | Pass |
| `add_stair` | Pass | Pass | Pass |
| `edit_stair` | Pass | Pass | Pass |
| `remove_stair` | Pass | Pass | Pass |
| `stamp_template` | Pass | Pass | Pass |
| `save_template` | Pass | Pass | Pass |
| `delete_template` | Pass | Pass | Pass |
| `copy_selection` | Pass | Pass | Pass |
| `cut_selection` | Pass | Pass | Pass |
| `paste_selection` | Pass | Pass | Pass |
| `duplicate_selection` | Pass | Pass | Pass |
| `move_selection` | Pass | Pass | Pass |
| `rotate_selection` | Pass | Pass | Pass |
| `delete_selection` | Pass | Pass | Pass |
| `room_name` | Pass | Pass | Pass |
| `room_floorMaterial` | Pass | Pass | Pass |
| `room_wallColor` | Pass | Pass | Pass |
| `room_ceiling` | Pass | Pass | Pass |
| `polygon_room` | Pass | Pass | Pass |
| `reshape_room` | Pass | Pass | Pass |
| `remove_room` | Pass | Pass | Pass |
| `retype_room` | Pass | Pass | Pass |
| `add_wall` | Pass | Pass | Pass |
| `edit_wall` | Pass | Pass | Pass |
| `remove_wall` | Pass | Pass | Pass |
| `add_door` | Pass | Pass | Pass |
| `edit_door` | Pass | Pass | Pass |
| `remove_door` | Pass | Pass | Pass |
| `add_window` | Pass | Pass | Pass |
| `edit_window` | Pass | Pass | Pass |
| `remove_window` | Pass | Pass | Pass |
| `place_item` | Pass | Pass | Pass |
| `browse_catalog` | Pass | Pass | Pass |
| `move_item` | Pass | Pass | Pass |
| `rotate_item` | Pass | Pass | Pass |
| `resize_item` | Pass | Pass | Pass |
| `rename_item` | Pass | Pass | Pass |
| `elevate_item` | Pass | Pass | Pass |
| `recolor_item` | Pass | Pass | Pass |
| `remove_item` | Pass | Pass | Pass |
| `add_zone` | Pass | Pass | Pass |
| `polygon_zone` | Pass | Pass | Pass |
| `set_site` | Pass | Pass | Pass |
| `clear_site` | Pass | Pass | Pass |
| `change_zone` | Pass | Pass | Pass |
| `reshape_zone` | Pass | Pass | Pass |
| `remove_zone` | Pass | Pass | Pass |

## Earlier evaluation

The preceding evaluation scored 192/198 and then 48/48 on targeted retests. A separate three-floor navigation check passed 9/9 after the picker guidance changed. These historical results are excluded from the full-run scores above.
