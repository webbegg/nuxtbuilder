// Type-level test, checked by `nuxt typecheck` (nothing runs it). `window.desktop.invoke`
// accepts only the app's generated `DesktopChannel`; core ships no plugins, so that is
// `never` here and every channel must be rejected.
declare const desktop: NonNullable<Window['desktop']>

// @ts-expect-error no plugin channel is declared, so no string is a valid channel
void desktop.invoke('plugin:missing:channel')

// @ts-expect-error a core channel is not invokable through the plugin API either
void desktop.invoke('desktop:set-appearance', { colorMode: 'dark' })

export {}
