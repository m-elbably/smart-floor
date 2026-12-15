# Privacy and data sharing

You can use the editor, catalog, walk-through and exports without connecting an AI provider. There is no automatic switch from local inference to a cloud service.

## On this device

The desktop stores designs, settings and conversations in a [local SQLite database](../README.md#install). Treat it and its daily backups as sensitive. Messages can include room details, model identifiers, tool activity, proposals and receipts. Archiving a conversation hides it from the active list. Prior backups can retain older data. Project duplication and `.smartfloor` export omit the chat history, but the design itself may identify a property.

The last checked provider, an eligible model ID and local server address can be remembered. Startup does not automatically contact a provider. API keys stay in session memory. Closing the panel alone does not clear a key. Switching keeps checked connections in memory. Use **Disconnect** for each provider or quit to clear them. Never enter secrets in messages, room names or model identifiers.

## Local inference

LM Studio receives requests at a loopback address on this device. Use a server and model you trust. The application cannot control how that process logs or forwards requests. See [local setup](ai-setup.md#lm-studio-on-this-computer). Local requests may include recent exchanges and the project context described below.

Project transfer validates the SQLite file, its references and every project before importing the designs together. A failed import leaves the destination unchanged. Only design data crosses the transfer boundary. Conversation history, settings and credentials stay outside exported projects. Older files with unsupported schemas or invalid design data can be rejected.

## Cloud requests

When a checked model is available, free-form requests that local shortcuts cannot resolve may go to that model for intent selection. The workflow list contains action names. The initial routing request includes only the open-project flag as workspace context, alongside the message and any permitted history. A requested inspection can still include the project details described below. Targets, catalog cards and form choices are resolved locally. The selection ends inference for that turn.

Cloud inference is opt-in. The only cloud API hosts are `api.openai.com`, `api.anthropic.com` and `generativelanguage.googleapis.com`. Discovery sends credentials to the selected host. The API key authenticates requests. **Check connection** sends a synthetic tool probe without your project and may incur charges. For a chat turn, review the disclosure before choosing **Send once**. Choose **Stay local** to keep the draft without transmitting that turn. Restored native forms, garden choices, catalog thumbnails, local readers, deterministic edits and handoffs work without provider requests, even with a cloud model selected. A completed edit ends the turn with an application receipt. Smart Floor sends no additional request to summarize the edit. OpenAI requests set `store: false`. This does not guarantee zero service retention. Check the [provider policies](../specs/ai/provider-contracts.md), especially before using unpaid Gemini services. Native tool continuation may include private provider reasoning data returned unchanged to the same provider during the authorized turn. It is excluded from conversation storage.

- The request can contain your message, confirmed room details, project and active floor IDs, project name, units, floors and room summaries across the project.
- A project inspection can include room IDs, names, types, floor associations, areas, side lengths and polygon coordinates. This can reveal the layout of your home. Review the full inspection even if you are editing just one floor.
- Recent chat history is off by default for cloud requests. Opting in can include up to three completed exchanges from the current conversation. Previously confirmed room values can be sent even when history is off.
- Consent covers the disclosed turn, including requested inspections, corrections and their pre-approval follow-ups. A changed scope or request can require a new review. Sending data and approving a design edit are separate decisions.

A cancelled turn can stop local processing after a request has already left the app. Cancellation cannot retract a transmission. Check the provider’s terms and your authority to share a design before using a cloud model.

## Sharing a bug report

Reproduce the issue with a synthetic project. Remove credentials, private plans, transcripts, personal paths and identifying screenshots. Avoid attaching the database or its backups. See [contribution guidance](../CONTRIBUTING.md).
