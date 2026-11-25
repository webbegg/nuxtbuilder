# 3. Deep links that only show a page

Date: 2026-11-25. Status: accepted.

## Context

An app could not be opened at a page from outside, such as from a link in a browser, an email or
another app. The reference app (t3code) registers a URL scheme. A deep link is untrusted input:
any web page can make the user open one, so a link that did something (deleted a chat, signed in,
sent a message) would let any page make the app do it.

## Decision

- An app opts in with `desktop.protocol: '<scheme>'` (`DesktopAppConfig`). The core module checks
  the scheme when the app builds, and the host checks it again at start with `checkProtocolScheme`.
  A scheme the system or the web owns is refused.
- A link only shows something the user could open by hand: `<scheme>://<page path>` shows that
  page of the app in the shell, and `<scheme>://settings[/<section>]` opens Settings. The query and
  the fragment are dropped, and the path must be plain segments, checked on the raw text. The
  preload checks each link's shape again. The page shows only a static route of the shell: a route
  with params (`/chat/:id`, a catch-all) would let the link choose a record, so it shows nothing.
- Plugins get no link handler (`onDeepLink`). A plugin page reached by a link sees only its own
  path. Passing data to plugins (such as `?chat=<id>`) would be a separate decision with its own
  validation contract.

## Consequences

- `settings` is not usable as a top-level page path for deep links. It always means Settings.
- A link can neither select a chat or record nor prefill a form. That needs the decision above.
- In dev the scheme is not registered (it would register the Electron binary), so links are
  tested with a second launch: `electron . '<scheme>://…'`.
