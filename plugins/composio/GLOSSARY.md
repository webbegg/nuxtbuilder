# Composio glossary

Framework terms (plugin, channel, main module, action) are defined in
[`packages/kit/GLOSSARY.md`](../../packages/kit/GLOSSARY.md).

- **Composio key**: the user's own Composio project API key, pasted in Settings. Kept in the
  plugin's secrets; never shipped in an app, never answered to a page.
- **Toolkit**: an app Composio connects, by its slug, such as `linear` or `google_calendar`. The UI
  says "app".
- **Connected account**: one sign-in to a toolkit, made through a Connect Link and kept by
  Composio. Belongs to this install's user id.
- **Connect Link**: Composio's hosted sign-in page for a toolkit, opened in the browser.
- **User id**: the id this install uses with Composio, made once per install.
- **Session**: the Composio session the plugin runs search, links and tools in, one per key.
- **Tool**: one thing a toolkit can do, by its slug, such as `LINEAR_LIST_LINEAR_ISSUES`.
- **Read-only list**: the tools the user said only read. The assistant runs them without asking,
  and pages may run only these.
