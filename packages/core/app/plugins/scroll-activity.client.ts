import { trackScrollActivity } from '../utils/scroll-activity'

// Shows the minimal scrollbar (main.css) of every native scroller only while it scrolls.
export default defineNuxtPlugin(() => {
  trackScrollActivity(document, { root: document.documentElement })
})
