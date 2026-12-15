# Connect an AI provider

The editor needs no model. Local forms, catalog searches and deterministic edits work disconnected. To enable model proposals, [run the desktop app](../README.md#development), open **Assistant** on Home or in a project, and choose **Connect model**. If a model is already shown, open its settings from the provider row.

Before upgrading an existing installation, close Smart Floor and back up the [database](../README.md#install). Conversations use schema version 2. Older builds may reject a newer database.

## LM Studio on this computer

1. Install a chat model with function calling in LM Studio. Start with 8,192 tokens of context. Check the loaded settings with `lms ps` if the CLI is installed. See [model comparisons](../specs/ai/evaluation.md) for tested configurations.
2. Start the local server in the Developer tab on loopback port 1234. With the CLI you can use `lms server start --bind 127.0.0.1 --port 1234`. Keep network exposure and CORS disabled. Use a trusted local server that does not require a key.
3. Select **LM Studio · Local** and keep `http://127.0.0.1:1234/v1`. Choose **Refresh models**, then select the installed chat model. Discovery can list models that are not currently loaded.
4. Choose **Check connection**. Smart Floor sends a synthetic request for a tool call with empty arguments. It sends no project data in this check. A successful check verifies one tool call. Review every real proposal.

After downloading the model, local inference can work offline. Verify the server is using a local model. The desktop uses Neutralino for loopback requests. A browser launched with Vite can be blocked by CORS. Use the desktop app and leave browser security enabled.

## OpenAI

Choose **OpenAI · Cloud**. Start with **Auto** for new connections. This prefers Responses unless only Chat Completions has passed the probe for this key, exact model and effort. Select either API explicitly under **Advanced**. Verify the exact model, endpoint and reasoning option with the synthetic tool check. A failed request never switches endpoints.

## Claude and Gemini

Choose **Claude** for Messages or **Gemini** for GenerateContent. Supply a developer API key for that provider. Consumer subscription access alone is insufficient. Google Antigravity is a separate, disabled agent integration.

## Check and switch

1. Review [cloud sharing and costs](privacy.md#cloud-requests). Enter the key only in the password field. **Refresh models** authenticates against the selected service. Search the dropdown or enter an exact cloud ID under **Advanced**. Gemini IDs omit the `models/` prefix.
2. Start with provider default reasoning. Optional low, medium or high settings depend on the model. Claude uses adaptive thinking with effort, Gemini uses thinking level. **Check connection** sends a synthetic tool probe which can incur charges. A listing alone says nothing about tool support.
3. Use the composer menu to switch between checked combinations. **Disconnect** removes the selected provider’s checked connections and key from this session. Recheck after a restart. Live cloud acceptance is pending. If a web view blocks access, keep security enabled and use a local model.

## If connection fails

- Check that the server is running and the local API base ends in `/v1`. Use a loopback host without credentials, query strings or redirects. Refresh after changing the loaded model.
- If discovery succeeds but the check fails, verify the model can return tool calls. For cloud use, check key permissions, quota and model access.
- Discovery times out after 10 seconds and chat after 90 seconds. Cancel a slow turn before retrying. Native inference can continue on the server after cancellation.
- After restarting, check the connection again. The app can remember the last eligible checked selection. It does not restore authorization.

Continue with the [room walkthrough](ai-user-guide.md).
