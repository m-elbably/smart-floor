# Interactive room forms

Smart Floor implements a **restricted A2UI 1.0 profile**. It uses locally generated messages, a private component catalog and a Vue 3 renderer built with Nuxt UI. General A2UI clients, arbitrary remote catalogs and full protocol interoperability are outside this profile.

## Catalog

[Room templates](../../src/ai/features/floor-planning/surfaces.ts) use the same missing fields as conversational clarification. Known values initialize the form. Text remains an alternative.

| Missing information | Root component |
| --- | --- |
| Type only | `RoomTypePicker` |
| Name only | `RoomName` |
| Width, length or both | `DimensionInput` |
| X, Y or both | `StartingPoint` |
| A combination of groups | `RoomConfiguration` |

The trusted layout can draw a proportional rectangle beside the computed area. This illustration shows dimensions only. It has no placement or approval effect. For [ambiguous outdoor requests](capabilities.md), the same type field presents an unselected Outdoor room option. The task restricts both text and submitted values. A garden button routes the chosen surface into a local zone task and keeps confirmed measurements. These choices add no wire components or provider calls.

A complete brief needs no form. [Creation and restoration](../../src/ai/features/floor-planning/liveRoom.ts) both call `buildRoom`, which uses `missingFields` and the trusted local catalog. A model may recognize a room request. Selecting the form requires zero inference calls and works offline. The [U04 comparison](evaluation.md#template-selection) is an optional evaluation with no role in rendering, submission or approval.

## Wire format

A local `createSurface` carries exactly one registered root with one binding. For example, a brief with known dimensions can use this envelope.

```json
{
  "version": "1.0",
  "createSurface": {
    "surfaceId": "room-example-7",
    "catalogId": "urn:smart-floor:rooms:1",
    "sendDataModel": false,
    "dataModel": { "room": { "width": 3.5, "length": 3.5 } },
    "components": [
      { "id": "root", "component": "RoomConfiguration", "value": { "@path": "/room" } }
    ]
  }
}
```

The [protocol validator](../../src/ai/a2ui/protocol.ts) limits envelopes to 16 KiB. Room values are restricted to name, registered type and finite width, length, X and Y fields. Unknown properties, additional components, executable expressions and arbitrary paths are rejected.

The [renderer](../../src/ui/a2ui/InteractiveSurface.vue) emits an `action` for the current surface and source `root`. Room forms support `submitRoom` and `cancelRoom`. Timestamps use UTC with whole seconds or three fractional digits. Cancellation requires empty context. [Live state](../../src/ai/features/floor-planning/liveRoom.ts) checks which fields may change. Submitting a form never authorizes a design edit.

Closing the channel emits `deleteSurface` and expires the generation. A new generation receives a fresh ID. Earlier submissions are displayed as history. No saved action can resume execution.

## Editor form corrections

[Native fields](../../src/ai/features/native/domain.ts) declare which facts depend on a choice. Switching away from Pool clears depth. Changing a catalog search clears the old asset and its variant and mount. A compatible target room and position can be collected before selecting the asset. Partial submission saves valid facts and asks for missing values. Sending a message while an interactive form has unsent edits asks for confirmation. A new surface resets feedback. [Review](architecture.md#task-lifecycle) is a separate action.

The 16 KiB envelope admits up to 16 scalar fields. Strings default to 160 characters. The editor profile bounds corner text at 2,048 and project descriptions at 2,000. The [presentation contract](../../src/ai/a2ui/editorLayout.ts) carries fields, action names, summaries and card data. The [assistant adapter](../../src/ui/assistant/editorLayout.ts) resolves trusted thumbnails, dimensions and scale limits. The renderer has no editor or command handle.

Use the same merge rules for chat and form updates. Changing targets drops target-specific edits and can prefill the current wall, stair or opening. A new host invalidates the offset. A new preset invalidates overrides. A stair kind change invalidates shape-specific inputs. Changing an asset keeps compatible position and scale, discards incompatible elevations and clears variant and mount choices. Multi-edit fields intersect supported options and bounds. Mounted card actions validate displayed IDs as well as the current query. Typed replies use the current registry independently of pagination.

## Catalog selection

**Implemented editor profile.** The [local catalog](../../src/ai/features/native/tasks.ts) registers trusted editor macros under `urn:smart-floor:editor:1`, bound to `/editor`. The [renderer](../../src/ui/a2ui/NativeSurface.vue) supports text, finite numeric values, choices, colors, ordered corner text and [paged asset cards](../../src/ui/a2ui/CatalogChoices.vue). The channel accepts `submitDetails` or `cancelDetails` from the current generation. Field schemas are derived from the chosen operation and actual target. Details use v1 metadata in SQLite v2. The latest compatible incomplete draft regenerates a fresh handle on reopen. Old controls are inert. Follow the [sofa walkthrough](acceptance.md#sofa-acceptance-walkthrough).

- Generate the card list deterministically from [editor search](../../src/catalog/index.ts). Each card displays a local thumbnail or fallback, name, category and formatted size. Keep the asset ID available in details and bind it to the selection. Support category filtering, paging, clear selection, no matches and retry. Preserve keyboard focus, selected state and equivalent text input in both themes.
- Reuse the editor thumbnail cache. Resolve images from trusted definitions only. No image bytes, remote URLs, generated UI, local paths or whole catalog in the wire envelope, stored transcript or model prompt. No extra inference for filtering, choosing a card or collecting missing fields.
- Keep one registered root per surface with a feature-specific version, bounded schema and allowlisted actions. Do not widen the room schema. Check the live generation, task, project, floor and revision and validate the selected ID against the displayed page and current registry. Reject stale, injected and unknown options. Resolve typed replies against the same trusted source and clarify ambiguity.
- Follow selection with the applicable room, point, angle and property inputs. Preserve confirmed values through paging, text replies and compatible task restoration. Changing an asset revalidates dependent fields. Ask about incompatible options. Submission can only advance the task or open a detached review. Approval stays outside the form.
- Verify keyboard and pointer behavior, screen-reader labels, clipping and scroll at 1024 × 640 and 1400 × 900 in light and dark themes. After restart, rebuild unfinished choices locally with a fresh handle. Keep historical cards inert.

## Verification

Run `SF_WIRE=1 npx tsx src/ai/a2ui/protocol.check.ts` to emit the nine profile examples. The [checks](../../src/ai/a2ui/protocol.check.ts) include invalid paths, unsupported actions, stale identities and invalid dates. These checks cover the local subset only.
