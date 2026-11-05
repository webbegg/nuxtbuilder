declare module '#app' {
  interface PageMeta {
    /**
     * `false` renders the page without the app shell (no Settings modal), for windows such as
     * a plugin's alert. Defaults to the shell.
     */
    shell?: boolean
  }
}

export {}
