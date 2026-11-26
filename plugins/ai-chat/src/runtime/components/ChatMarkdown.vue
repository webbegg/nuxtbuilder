<script setup lang="ts">
// A reply's markdown (see `markdown.ts`): sanitized HTML, and code blocks with a copy button
// and highlighting. Web links open in the system browser.
import { createMarkdownRenderer } from '../../markdown'
import ChatCodeBlock from './ChatCodeBlock.vue'

const props = defineProps<{ text: string; streaming?: boolean }>()

// A streamed reply grows at its end: its renderer parses and sanitizes only the block that
// changed, and the others keep their HTML, so the page leaves their elements alone.
const render = createMarkdownRenderer()
const blocks = computed(() => render(props.text))
</script>

<template>
  <div class="min-w-0 break-words leading-relaxed [&>:first-child>:first-child]:mt-0 [&>:last-child>:last-child]:mb-0">
    <template
      v-for="(block, index) in blocks"
      :key="index"
    >
      <ChatCodeBlock
        v-if="block.kind === 'code'"
        :code="block.code"
        :lang="block.lang"
        :streaming="streaming"
      />
      <!-- A block's element is `contents`: its elements lay out as the container's own, so the
           margins between blocks collapse as within one block. -->
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized by DOMPurify in createMarkdownRenderer -->
      <div
        v-else
        class="contents
          [&_:is(p,ul,ol,pre,blockquote,table)]:my-3
          [&_h1]:mt-5 [&_h1]:mb-3 [&_h1]:text-xl [&_h1]:font-semibold
          [&_h2]:mt-5 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold
          [&_:is(h3,h4,h5,h6)]:mt-4 [&_:is(h3,h4,h5,h6)]:mb-2 [&_:is(h3,h4,h5,h6)]:font-semibold
          [&_strong]:font-semibold [&_ul]:list-disc [&_ol]:list-decimal [&_:is(ul,ol)]:ps-6 [&_li]:my-1
          [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2
          [&_blockquote]:border-s-4 [&_blockquote]:border-default [&_blockquote]:ps-4 [&_blockquote]:text-muted
          [&_hr]:my-4 [&_hr]:border-default
          [&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:bg-elevated [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:text-sm
          [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-elevated [&_pre]:p-3 [&_pre]:text-sm
          [&_table]:block [&_table]:overflow-x-auto [&_:is(th,td)]:border [&_:is(th,td)]:border-default [&_:is(th,td)]:px-2 [&_:is(th,td)]:py-1
          [&_th]:font-semibold [&_img]:max-w-full"
        v-html="block.html"
      />
    </template>
  </div>
</template>
