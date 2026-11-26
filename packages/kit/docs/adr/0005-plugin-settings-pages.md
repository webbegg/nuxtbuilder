# 5. Plugins get their own Settings section

Date: 2026-11-26. Status: accepted.

## Context

Plugins could add Settings UI only as blocks inside the built-in sections: `addGeneralSettingsSection`
and `addSettingsSection('general' | 'integrations' | 'notifications', …)`. ai-chat, hello and
google-calendar all stacked into General, below the app's own settings, so a user had to scroll
General to find a plugin's settings. Step 3 of the UI polish deferred an open Settings registry;
the user chose "own sections + commands + shortcuts".

## Decision

- `ctx.addSettingsPage({ label, icon? }, component)` adds the plugin's own section: an entry after
  the built-in sections, below a separator, in plugin order. It is also in the ⌘K palette.
- Its id is the plugin id. A plugin has at most one page, so `useSettings().open('<id>')` and the
  deep link `<scheme>://settings/<id>` name it without a second namespace. The page has no free
  id that a deep link could use to pick something else.
- Core fails the build when a plugin id is a built-in section's id, because the page would hide
  that section.
- `addSettingsSection` and `addGeneralSettingsSection` stay: a block that belongs with the app's
  own settings (a notification switch in Notifications, an account in Integrations) keeps going
  there.
- ai-chat moves its API key to its own page, Claude.
- `SettingsSectionId` in core becomes `string`. The built-in ids are `BuiltInSettingsSectionId`.

## Consequences

- An unknown section, such as one whose plugin was removed, opens Settings at General.
- The Settings list grows with each plugin that adds a page. The modal's list scrolls, but many
  pages would want grouping later.
- The page renders in an error boundary, as the built-in sections' plugin blocks do.
