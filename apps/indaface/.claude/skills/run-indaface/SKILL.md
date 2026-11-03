---
name: run-indaface
description: Run and drive the Indaface desktop app, a background (tray) app with no window at start. Use when asked to run or start Indaface, check its tray or Dock behavior, open its main window, take a screenshot of its UI, or confirm a change works in the real Indaface app (not just tests).
---

Indaface uses the framework's run driver, `nuxtbuilder-run` (a bin of `@nuxtbuilder/electron`;
its [README](../../../../../packages/electron/README.md#run-driver-for-agents-nuxtbuilder-run)
documents every command, option and driver gotcha). It drives the app in the working directory,
so run everything from `apps/indaface/`:

```bash
cd apps/indaface
dr() { pnpm exec nuxtbuilder-run "$@"; }
dr ensure-electron   # after every `pnpm install` (Electron binary bug under Node 26)
dr up                # ~25s; "electron: running in the tray, 0 window(s)"
dr status            # "tray: registered", "renderer: no CDP page", main process pid
dr windows           # 0 window(s)
dr open              # second launch: the running copy opens its main window, the copy exits
dr ss 01-home        # renderer screenshot, $TMPDIR/indaface-shots/01-home.png
dr eval 'setTimeout(() => window.close(), 100)'   # close it: the app keeps running in the tray
dr down
```

Indaface declares `desktop.backgroundMode` in `nuxt.config.ts`, so `up` waits for the host's
`[tray] registered` log line instead of a mounted page. Every renderer command (`ss`, `goto`,
`click-text`, `eval`, `invoke`) needs a window, so run `open` first.

## Seeing a meeting alert

The `google-calendar` plugin seeds two due meetings when the framework's development seed variable
lists it, `NUXTBUILDER_DEV_SEED=google-calendar`, in the environment of `up` (never in a packaged
build). The alert window is then the only window, and `PAGE` picks it once the main window is
open too:

```bash
NUXTBUILDER_DEV_SEED=google-calendar dr up   # "running in the tray, 1 window(s)": the alert
PAGE=/google-calendar/alert dr ss alert
PAGE=/google-calendar/alert dr eval 'document.querySelector("[data-test=alert-dismiss]").click()'
dr windows                                   # 0 window(s): Dismiss closed it, the tray stays
```

Clicking Join opens the meeting link in the real default browser. The renderer screenshot does not
show where the window is or what is above it; the window server does (layer 1000 is the
`screen-saver` level):

```bash
osascript -l JavaScript -e 'ObjC.import("CoreGraphics"); JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject(
  $.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0))).filter(w => w.kCGWindowOwnerPID == <pid>)
  .map(w => [w.kCGWindowLayer, w.kCGWindowBounds]))'
```

## OS-level checks (macOS)

The driver sees the renderer only. For the tray and the Dock, ask macOS (the shell running these
needs the Accessibility permission for System Events):

```bash
pid=<the "electron main process" pid from `dr status`>
lsappinfo list | grep "pid = $pid "                          # type="UIElement": no Dock icon
osascript -e "tell application \"System Events\" to tell (first process whose unix id is $pid)
  click menu bar item 1 of menu bar 2
  delay 1
  get name of every menu item of menu 1 of menu bar item 1 of menu bar 2
end tell"                                                     # Open, Quit (the menu stays open)
```

Clicking `menu item "Quit"` the same way quits through the usual shutdown. `screencapture` of the
menu bar is unreliable (the menu bar may be hidden or on another display); prefer the queries above.

## Gotchas

- In dev the process is the stock Electron binary (System Events names it `Electron`), started
  in its own process group, so find it with `dr status` rather than `pgrep` on the app path.
- The tray tooltip is not exposed to System Events; check it by hovering, or trust
  `[tray] registered build/trayTemplate.png` in `dr logs electron`.
- Electron's user data folder is `~/Library/Application Support/Indaface/` (`productName`). The
  single-instance lock and the appearance settings (`appearance.json`, written on the first
  change) live there, shared by dev and packaged runs.
