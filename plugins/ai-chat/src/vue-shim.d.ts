// For the component tests: a `.vue` import is a component. The app that installs the plugin
// type-checks the components themselves (`src/runtime`, with Nuxt's generated types).
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}
