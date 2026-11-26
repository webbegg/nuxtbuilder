# 4. An update notice, not an auto-updater

Date: 2026-11-26. Status: accepted.

## Context

Users of a packaged app had no way to learn a newer version was out. The reference app (t3code)
downloads and installs updates with electron-updater. On macOS that needs a Developer ID signed
and notarized app, and published releases carrying `latest-mac.yml`. The release workflow today
makes ad-hoc signed builds attached to draft releases, so an installer could never apply an update.

## Decision

The user chose "Notify only":

- An app opts in with `desktop.updates: { github: 'owner/name' }`. The core module checks it when
  the app builds, and the host checks it again at start (`checkUpdatesConfig`).
- The packaged app asks GitHub for the repository's latest published release, without a token: a
  little after it starts, then every 6 hours. A newer version shows a navbar pill that opens the
  release page.
- The host builds the release page address from the configured repository and the tag. The tag
  must be a plain version. The page only asks to open "the update", so no address comes from the
  page or from GitHub's answer.
- There is no new dependency, no download and no install.

## Consequences

- Updating stays manual: download, replace the app. Moving to electron-updater later needs a
  Developer ID certificate, notarization and published releases. The pill could then become the
  "Restart to update" step.
- The repository must be public, and each running app makes about 4 anonymous GitHub API calls a
  day, well under the 60 per hour limit.
- There are no checks in dev.
