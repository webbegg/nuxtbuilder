// Pure module (no `#imports`): runs under plain node vitest.
// The framework's own `app.config` `ui` overrides: polish every theme inherits. Theme presets
// merge their overrides after these (app/utils/appearance.ts), so a preset's radius, color,
// shadow or density still wins; nothing here picks a color, a radius or a size.
// The classes are scanned by Tailwind (the layer's app dir is a source).

/**
 * Popups and overlays, by component and slot. Each opts out of the window drag region:
 * Electron's app-region hit-testing ignores z-index, so a menu, dialog or toast drawn over
 * the navbar (a drag region) would move the window instead of taking the click.
 */
export const FLOATING_SURFACES = {
  popover: ['content'],
  dropdownMenu: ['content'],
  contextMenu: ['content'],
  select: ['content'],
  selectMenu: ['content'],
  inputMenu: ['content'],
  tooltip: ['content'],
  toast: ['root'],
  navigationMenu: ['viewport'],
  modal: ['overlay', 'content'],
  slideover: ['overlay', 'content'],
  drawer: ['overlay', 'content']
} as const satisfies Record<string, readonly string[]>

/**
 * Frosted menu surface: the page shows through, blurred and slightly saturated, under a soft
 * drop shadow that reads in both modes (`--app-shadow-floating`, main.css).
 */
const GLASS = 'no-drag bg-default/85 backdrop-blur-xl backdrop-saturate-150 shadow-(--app-shadow-floating)'

export const UI_DEFAULTS = {
  // A short press-in, the motion physical buttons have. Not on disabled buttons, and only when
  // the system allows motion. The transition list is `transition-colors`' plus the scale, since
  // it replaces it.
  button: {
    slots: {
      base: 'transition-[color,background-color,border-color,outline-color,text-decoration-color,fill,stroke,--tw-gradient-from,--tw-gradient-via,--tw-gradient-to,box-shadow,scale] motion-safe:not-disabled:not-aria-disabled:active:scale-[0.97]'
    }
  },
  popover: { slots: { content: GLASS } },
  dropdownMenu: { slots: { content: GLASS } },
  contextMenu: { slots: { content: GLASS } },
  select: { slots: { content: GLASS } },
  selectMenu: { slots: { content: GLASS } },
  inputMenu: { slots: { content: GLASS } },
  tooltip: { slots: { content: 'no-drag' } },
  toast: { slots: { root: 'no-drag' } },
  navigationMenu: { slots: { viewport: 'no-drag' } },
  // Nuxt UI hides a command's keys below `lg` (1024px), where a desktop window often is.
  commandPalette: { slots: { itemTrailingKbds: 'inline-flex' } },
  modal: {
    slots: {
      overlay: 'no-drag backdrop-blur-[2px]',
      content: 'no-drag'
    },
    variants: {
      fullscreen: {
        false: { content: 'shadow-(--app-shadow-dialog)' }
      }
    }
  },
  slideover: {
    slots: {
      overlay: 'no-drag backdrop-blur-[2px]',
      content: 'no-drag'
    }
  },
  drawer: {
    slots: {
      overlay: 'no-drag backdrop-blur-[2px]',
      content: 'no-drag'
    }
  },
  // Stepped instead of a smooth pulse: a handful of frames per cycle instead of one per
  // display refresh, so a screen full of placeholders costs next to nothing.
  skeleton: {
    base: 'animate-skeleton motion-reduce:animate-none'
  }
}
