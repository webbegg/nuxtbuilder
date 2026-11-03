<script setup lang="ts">
// The files a turn of a linked chat changed: a tree of them with their added and removed
// lines, and the diff of the file picked (or of the whole turn) below it.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import type { ChangesData } from '../../conversation'
import { buildFileTree, treeKey, type FileTreeNode } from '../../file-tree'
import DiffView from './DiffView.vue'

const props = defineProps<{
  changes: ChangesData
  /** Answers the diff between the turn's snapshots: of the file at `path`, or of every file. */
  loadDiff: (from: string, to: string, path?: string) => Promise<string>
}>()

const tree = computed(() => buildFileTree(props.changes.files))

// The diff shown: `null` for the whole turn's, `undefined` for none.
const diffPath = ref<string | null>()
const diffText = ref('')
const diffError = ref<string>()
const loading = ref(false)

async function showDiff(path: string | null): Promise<void> {
  if (diffPath.value === path) {
    diffPath.value = undefined
    return
  }
  diffPath.value = path
  diffText.value = ''
  diffError.value = undefined
  loading.value = true
  try {
    const text = await props.loadDiff(props.changes.from, props.changes.to, path ?? undefined)
    if (diffPath.value === path) diffText.value = text
  } catch (cause) {
    if (diffPath.value === path) diffError.value = errorMessage(cause)
  } finally {
    if (diffPath.value === path) loading.value = false
  }
}

/** The file whose diff is shown, highlighted in the tree. */
const selected = computed(() => {
  const find = (nodes: FileTreeNode[]): FileTreeNode | undefined => {
    for (const node of nodes) {
      const found = node.children ? find(node.children) : node.path === diffPath.value ? node : undefined
      if (found) return found
    }
    return undefined
  }
  return find(tree.value.children)
})

/**
 * A file's row shows its diff (or hides it); a folder's row only opens or closes it. The tree
 * selects nothing itself: the selection is the file whose diff is shown.
 */
function onSelect(event: Event, node: FileTreeNode): void {
  event.preventDefault()
  if (!node.children) void showDiff(node.path)
}
</script>

<template>
  <div
    class="overflow-hidden rounded-md border border-default bg-elevated/50"
    data-test="ai-chat-changed-files"
  >
    <div class="flex items-center justify-between gap-2 py-2 ps-3 pe-2">
      <span class="text-xs font-medium uppercase tracking-wide text-muted">
        Changed files ({{ tree.totals.files }})
        <span class="mx-0.5">•</span>
        <span class="text-success">+{{ tree.totals.additions }}</span>
        <span class="mx-0.5">/</span>
        <span class="text-error">-{{ tree.totals.deletions }}</span>
      </span>
      <UButton
        :label="diffPath === null ? 'Hide diff' : 'View diff'"
        icon="i-lucide-file-diff"
        size="xs"
        color="neutral"
        :variant="diffPath === null ? 'soft' : 'outline'"
        data-test="ai-chat-view-diff"
        @click="showDiff(null)"
      />
    </div>

    <UTree
      :items="tree.children"
      label-key="name"
      :get-key="treeKey"
      :model-value="selected"
      color="neutral"
      size="sm"
      class="px-1 pb-1.5 font-mono"
      @select="onSelect"
    >
      <template #item-trailing="{ item, ui }">
        <span class="shrink-0 text-xs">
          <span
            v-if="item.binary"
            class="text-muted"
          >binary</span>
          <template v-else>
            <span class="text-success">+{{ item.additions }}</span>
            <span class="text-muted">/</span>
            <span class="text-error">-{{ item.deletions }}</span>
          </template>
        </span>
        <UIcon
          v-if="item.children"
          name="i-lucide-chevron-down"
          :class="ui.linkTrailingIcon()"
        />
      </template>
    </UTree>

    <template v-if="diffPath !== undefined">
      <div
        v-if="diffError"
        class="border-t border-default px-3 py-2 text-xs text-error"
        data-test="ai-chat-diff-error"
      >
        {{ diffError }}
      </div>
      <div
        v-else-if="loading"
        class="border-t border-default px-3 py-2 text-xs text-muted"
      >
        Loading the diff…
      </div>
      <DiffView
        v-else
        :text="diffText"
      />
    </template>
  </div>
</template>
