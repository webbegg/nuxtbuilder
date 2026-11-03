declare module '#app' {
  interface PageMeta {
    /**
     * `false` renders the page without the app shell (no sidebar), for windows such as
     * a plugin's alert. Defaults to the shell.
     */
    shell?: boolean
  }
}

export {}
