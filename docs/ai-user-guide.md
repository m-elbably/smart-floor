# Work with the assistant

Try “List projects” on Home or “Add a sofa” in a project without connecting a model. [Connect a provider](ai-setup.md) for model requests such as creating a project or proposing a rectangular room. Open **Assistant** on Home to request a new project. Inside a project, the conversation belongs to that project. Press **Ctrl+L** or **Cmd+L** to focus chat and **Shift+Enter** for a new line. Use **Ctrl+C** or **Cmd+C** to copy selected chat text and **Ctrl+V** or **Cmd+V** to paste into the message box. Press **Ctrl+B** or **Cmd+B** outside a text field to toggle project navigation. Use the project list to return to a conversation. Closing the dock leaves the canvas available.

## Draw two adjoining rooms

1. From Home, ask “Create a project called Sample House.” Check the name and approve. Project creation has no undo command. You can also create a project manually.
2. Ask “Add a reception 6 by 5 metres.” On the empty plan, check the origin at (0, 0) and the area of 30 m². Approve the room.
3. Ask “Add another room measuring 3.5 by 3.5 metres.” Choose the living room type and enter **Living Room** as the name. You can answer in text instead. **Continue** requests remaining information. Enter X = 6 and Y = 0 in metres.
4. Choose **Use details**. This submits the room information for review. Check the dashed preview on the active floor. The new room should share the right boundary of Reception with an area of 12.25 m². **Reject** discards the proposal. **Approve** creates the room.
5. Choose **Show room** on the applied receipt. Try **Undo** and **Redo**, then ask “What rooms do I currently have?” to inspect the current plan.

![Approved living room beside Reception, with a project conversation and applied receipt](screenshots/ai-room-applied.png)

The illustration uses a synthetic plan and a mock provider. The editor records the applied result directly. Inspect the receipt before repeating an edit.

## Outdoor spaces and manual tools

Try “Add garden” and reply `20m * 8m`. The form keeps Garden and shows 160 m². Choose **Outdoor room** only if you want a rectangular wood floor without walls or a ceiling. You can type “Outdoor room” instead. Supply a starting point when required and check the preview before approving.

For a garden zone choose **Grass**, **Patio**, **Path**, **Driveway** or **Pool**. Supply the starting point, and depth for a pool. **Review details** validates your input and shows a proposal. Check the area and location, then approve. You can also draw zones manually with **G**.

## Place a sofa

1. Ask “I need to add a sofa”. Choose a card from the actual catalog. Search or change category to narrow the list.
2. Choose a room or the active floor. Enter the center in metres and the rotation in degrees. For example, use X = 3, Y = 2 and 90° inside the reception above. Wall-mounted items require a wall and a point on the facing side.
3. Review the footprint and approve. Try “List furniture”, “Move furniture”, “Rotate furniture” or “Remove furniture”. Select the instance by ID when two look alike. Undo and redo use the same history as manual edits.

Use one operation per turn. See [command examples](../specs/ai/capabilities.md) for more. The assistant uses specific phrases and local forms. If a longer request fails, start with the short command and fill in the form.

## Measurements and review

Use decimal points and metres even when the editor displays other units. Give width first, then length. You can use `20mx8m`, `20 × 8 metres`, `20 by 8 meters` or `20 * 8 m`. A single asterisk separates dimensions. Arithmetic expressions are unsupported. Each side must be at least 0.3 m. A rectangle extends from its starting point toward positive X and Y. Try `width 3.5`, `length 4` or `at (-0.5, 2)` to correct a pending request. Use only metres for room measurements and verify every interpreted value. The assistant checks the whole request, including text before the numbers. If a name might be confused with a measurement, quote it, as in `Add a bedroom named “Guest Suite” measuring 3 by 4 metres`. If the assistant asks for metres after a correction, restate the changed value in metres. For example, after giving a width of 3 m, reply `length 4 in metres`.

Use explicit coordinates for additional rooms. “Right of Reception” can check a supplied position against a named room. It cannot calculate the position. Corner contact is legal but does not count as a shared wall. Interior overlap blocks a proposal. These checks do not assess furniture clearance, building codes or structural safety.

“Measure room details” and “Measure walls” show lengths and directions in edge order. Angles start at positive X and increase toward positive Y. Choose “Measure” to use the tape, click two points, hold Shift for 15° steps and press Escape to clear it. “List floor summary” shows counts and areas for the active floor.

## Doors and windows

Try “Add a door to Bedroom 1” or “Add a window to the kitchen”. A unique room name on the active floor takes priority over the selection. Without a name, select a room or a free wall first, or choose **Target room** in the form. Change this field to work on another room or a free-standing wall.

Choose **Wall** or **Pick wall on plan** in 2D. Click away from corners. The orange line shows the selected wall piece. **Start** marks the origin of the distance along the full edge, including when a neighbor splits that edge. The position is the center of the opening. Adjust the suggested midpoint with the slider or type a distance in metres. If the midpoint is blocked, choose a valid position yourself.

Choose a type to see its catalog dimensions or use **Customize dimensions**. In an active opening task you can say “Use the wall facing the hallway”, “Put it in the middle”, “Make it 90 centimetres wide” or “Open it inside the bedroom”. Width and height follow-ups accept metres and centimetres. Review the result and approve to apply it.

Review door swings in plan and check window height and sill in the elevation. Choose **Locate** to see the proposed opening. Keep the full width on one wall piece. “Edit selection” supports shared width or height for doors and windows together. To rotate an opening, include its host. Use door properties for hinge and swing. Paste and duplicate select the new objects, with their openings attached.

## Local requests

- On Home, try “Rename project”, “Edit project description”, “Change theme” or “Change units”. Select the exact project when asked. A blank description clears the field. An open project has design undo for these metadata edits. Home edits and application preferences take effect outside that history.
- “Add floor with details” accepts a name, height and slab thickness. “Add floor” uses defaults. “Insert corner”, “Move edge” and “Delete corner” edit an existing room. Check the chosen point and any affected openings before approval.
- Choose a catalog card by name or ID. **Show selection** returns to a choice on another page. **Clear selection** removes it. **Retry previews** retries failed thumbnails. The footprint, scale and position appear in review. Leave an instance name blank to clear it.
- “Switch to 3D view” and “Switch to 2D view” change the camera immediately, even offline. “Top view”, “Front view” and “Isometric view” use the 3D camera. “Reset the camera” fits the active floor in the current view. “Fit selection” frames the selected objects. These commands preserve your design and undo history.
- Say “Cancel” to end a form or “Forget that, add a window instead” to replace it. “List history” shows the next undo and redo labels, including manual edits. “Walk” opens a control you choose yourself. Press Escape to return to the editor.

## Continue editing

You can draw while chatting. A change to the project or active floor can invalidate the brief or preview. Ask again against the updated plan. Stop a request to cancel pending work. In Walk mode, return to the editor before approving.

Desktop conversations persist locally. A compatible unfinished brief can reopen as a fresh form. Submitted forms and past proposals are history. A restored chat cannot approve an old proposal. See [privacy and backups](privacy.md).

## If editing pauses

If Smart Floor cannot verify a database change, it clears undo history and pauses editing and saving. Keep the app open. Choose **Recover database** on Home or **Recover project** in the editor. If recovery fails, access stays paused. Try again once the problem clears. After recovery, check the project list, current plan and save status before repeating an action. Smart Floor retries saving earlier successful changes. It does not replay the failed action.

During normal desktop close, Smart Floor waits for the save to finish. If a write fails, keep the window open, check storage and try again. If recovery returns to Home, check the project list before proceeding. Force quitting can lose changes still in memory.
