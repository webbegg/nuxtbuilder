<script setup lang="ts">
// One component of an A2UI surface (ADR 0012), drawn with its Nuxt UI counterpart, then its
// children. `scope` is the template item it reads relative paths from.
import { computed, inject } from 'vue'
import {
  absolutePath,
  actionOf,
  actionPrompt,
  childScopes,
  copyJson,
  failingChecks,
  readPointer,
  resolveValue,
  writePointer,
  type A2uiCheck,
  type ButtonComponent
} from '../../a2ui'
import { cardLinkView } from '../../card'
import { A2UI_CONTEXT } from './a2ui-context'
import ChatMarkdown from './ChatMarkdown.vue'

const props = defineProps<{ id: string; scope: string; depth: number }>()

const context = inject(A2UI_CONTEXT)!
const node = computed(() => (props.depth <= 12 ? context.surface.components[props.id] : undefined))
const prop = <T = unknown>(name: string): T | undefined => node.value?.[name] as T | undefined

/** A prop's value: a literal, or read from the data model. */
const value = (name: string): unknown => resolveValue(prop(name), context.model.value, props.scope)
/** A value as text: what the model holds, never markup. */
const text = (raw: unknown): string =>
  raw === undefined || raw === null ? '' : typeof raw === 'string' ? raw : typeof raw === 'object' ? JSON.stringify(raw) : String(raw)
const textOf = (name: string): string => text(value(name))
const resolved = (raw: unknown): string => text(resolveValue(raw, context.model.value, props.scope))

const children = computed(() => childScopes(prop('children'), context.model.value, props.scope))
const panels = computed(() =>
  (prop<Array<{ title: unknown; child: string }>>('items') ?? []).map((item, index) => ({
    label: resolved(item.title),
    value: String(index),
    child: item.child
  }))
)

// Inputs: `value` is a `{"@path"}` the user's typing writes to.
const key = computed(() => `${props.id}@${props.scope}`)
const boundPath = computed(() => absolutePath(prop<{ '@path': string }>('value')?.['@path'] ?? '/', props.scope))
const bound = computed({
  get: () => readPointer(context.model.value, boundPath.value),
  set: (next: unknown) => {
    context.touched.add(key.value)
    const typed = prop('type') === 'number' && typeof next === 'string' && next !== '' ? Number(next) : next
    // An input never adds array items: a template draws only the rows the host checked.
    writePointer(context.model.value, boundPath.value, typed ?? null, { grow: false })
  }
})
const failing = computed(() => failingChecks(prop<A2uiCheck[]>('@checks'), context.model.value, props.scope))
const fieldError = computed(() => (context.touched.has(key.value) ? failing.value[0] : undefined))

const COLORS: Record<string, 'neutral' | 'primary' | 'info' | 'success' | 'warning' | 'error'> = {
  neutral: 'neutral',
  primary: 'primary',
  info: 'info',
  success: 'success',
  warning: 'warning',
  error: 'error'
}
const color = (fallback: 'neutral' | 'info') => COLORS[String(prop('color'))] ?? fallback

const columns = computed(() => prop<Array<{ key: string; label: string }>>('columns') ?? [])
const rows = computed(() => {
  const list = value('rows')
  return Array.isArray(list) ? (list.slice(0, 100) as Array<Record<string, unknown>>) : []
})
const timeline = computed(() =>
  (prop<Array<Record<string, unknown>>>('items') ?? []).map((item) => ({
    title: resolved(item.title),
    description: item.description === undefined ? undefined : resolved(item.description),
    date: item.date === undefined ? undefined : resolved(item.date),
    icon: 'i-lucide-circle'
  }))
)

const link = computed(() => cardLinkView(prop<string>('to')))

const send = computed(() => context.send())
function press(): void {
  const button = node.value as ButtonComponent
  const action = actionOf({
    surfaceId: context.surface.surfaceId,
    button,
    model: copyJson(context.model.value),
    scope: props.scope,
    at: Date.now()
  })
  void send.value?.(actionPrompt(action, textOf('label')))
}

const GAPS: Record<string, string> = { sm: 'gap-1', md: 'gap-2', lg: 'gap-4' }
const ALIGN: Record<string, string> = { start: 'items-start', center: 'items-center', end: 'items-end' }
const layoutClass = computed(() => [GAPS[String(prop('gap'))] ?? 'gap-2', ALIGN[String(prop('align'))] ?? ''])
</script>

<template>
  <template v-if="node">
    <ChatMarkdown
      v-if="node.component === 'Text'"
      :text="textOf('text')"
      :class="prop('variant') === 'caption' ? 'text-xs text-muted' : undefined"
    />

    <div
      v-else-if="node.component === 'Card'"
      class="rounded-lg border border-default bg-elevated/40 p-3"
    >
      <p
        v-if="prop('title') !== undefined"
        class="font-semibold text-highlighted"
      >
        {{ textOf('title') }}
      </p>
      <p
        v-if="prop('description') !== undefined"
        class="text-muted"
      >
        {{ textOf('description') }}
      </p>
      <div
        class="flex flex-col gap-3"
        :class="{ 'mt-3': prop('title') !== undefined || prop('description') !== undefined }"
      >
        <A2uiNode
          v-for="child in children"
          :id="child.id"
          :key="`${child.id}@${child.scope}`"
          :scope="child.scope"
          :depth="depth + 1"
        />
      </div>
    </div>

    <div
      v-else-if="node.component === 'Row' || node.component === 'Column'"
      class="flex min-w-0"
      :class="[node.component === 'Row' ? 'flex-row flex-wrap' : 'flex-col', ...layoutClass]"
    >
      <A2uiNode
        v-for="child in children"
        :id="child.id"
        :key="`${child.id}@${child.scope}`"
        :scope="child.scope"
        :depth="depth + 1"
      />
    </div>

    <UTabs
      v-else-if="node.component === 'Tabs'"
      :items="panels"
      size="sm"
      variant="link"
    >
      <template #content="{ item }">
        <div class="pt-2">
          <A2uiNode
            :id="item.child"
            :scope="scope"
            :depth="depth + 1"
          />
        </div>
      </template>
    </UTabs>

    <UAccordion
      v-else-if="node.component === 'Accordion'"
      :items="panels"
    >
      <template #body="{ item }">
        <A2uiNode
          :id="item.child"
          :scope="scope"
          :depth="depth + 1"
        />
      </template>
    </UAccordion>

    <USeparator v-else-if="node.component === 'Separator'" />

    <UAlert
      v-else-if="node.component === 'Alert'"
      :title="textOf('title')"
      :description="prop('description') === undefined ? undefined : textOf('description')"
      :color="color('info')"
      variant="subtle"
    />

    <UBadge
      v-else-if="node.component === 'Badge'"
      :label="textOf('label')"
      :color="color('neutral')"
      variant="subtle"
      class="self-start"
    />

    <UAvatar
      v-else-if="node.component === 'Avatar'"
      :alt="textOf('name')"
      size="sm"
    />

    <div
      v-else-if="node.component === 'Table'"
      class="overflow-x-auto rounded-md border border-default"
    >
      <table class="w-full text-left">
        <thead class="bg-elevated/60 text-xs text-muted">
          <tr>
            <th
              v-for="column in columns"
              :key="column.key"
              class="px-2.5 py-1.5 font-medium"
            >
              {{ column.label }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr
            v-for="(row, rowIndex) in rows"
            :key="rowIndex"
          >
            <td
              v-for="column in columns"
              :key="column.key"
              class="max-w-64 truncate px-2.5 py-1.5"
            >
              {{ text(Object.hasOwn(row, column.key) ? row[column.key] : undefined) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-else-if="node.component === 'Progress'"
      class="flex flex-col gap-1"
    >
      <span
        v-if="prop('label') !== undefined"
        class="text-xs text-muted"
      >{{ textOf('label') }}</span>
      <UProgress
        :model-value="Number(value('value')) || 0"
        :max="prop<number>('max') ?? 100"
        size="sm"
      />
    </div>

    <UTimeline
      v-else-if="node.component === 'Timeline'"
      :items="timeline"
      size="xs"
    />

    <UFormField
      v-else-if="node.component === 'Input' || node.component === 'Textarea' || node.component === 'Select'"
      :label="textOf('label')"
      :error="fieldError"
    >
      <UInput
        v-if="node.component === 'Input'"
        v-model="bound as string"
        :type="prop<string>('type') ?? 'text'"
        :placeholder="prop<string>('placeholder')"
        class="w-full"
      />
      <UTextarea
        v-else-if="node.component === 'Textarea'"
        v-model="bound as string"
        :placeholder="prop<string>('placeholder')"
        autoresize
        class="w-full"
      />
      <USelect
        v-else
        v-model="bound as string"
        :items="prop<Array<{ label: string; value: string }>>('items') ?? []"
        :placeholder="prop<string>('placeholder')"
        class="w-full"
      />
    </UFormField>

    <UFormField
      v-else-if="node.component === 'Checkbox' || node.component === 'Switch' || node.component === 'RadioGroup'"
      :error="fieldError"
    >
      <UCheckbox
        v-if="node.component === 'Checkbox'"
        v-model="bound as boolean"
        :label="textOf('label')"
      />
      <USwitch
        v-else-if="node.component === 'Switch'"
        v-model="bound as boolean"
        :label="textOf('label')"
      />
      <URadioGroup
        v-else
        v-model="bound as string"
        :legend="textOf('label')"
        :items="prop<Array<{ label: string; value: string }>>('items') ?? []"
      />
    </UFormField>

    <UButton
      v-else-if="node.component === 'Button'"
      :label="textOf('label')"
      size="sm"
      :color="prop('variant') === 'primary' ? 'primary' : 'neutral'"
      :variant="prop('variant') === 'primary' ? 'solid' : 'outline'"
      :disabled="!send || failing.length > 0"
      :title="failing[0]"
      class="self-start"
      data-test="ai-chat-surface-button"
      @click="press"
    />

    <UButton
      v-else-if="node.component === 'Link' && link"
      :label="'host' in link ? `${prop('label')} · ${link.host}` : String(prop('label'))"
      :to="link.to"
      :target="'host' in link ? link.target : undefined"
      :external="'host' in link ? true : undefined"
      :trailing-icon="'host' in link ? 'i-lucide-external-link' : undefined"
      size="sm"
      color="neutral"
      variant="link"
      class="self-start px-0"
      data-test="ai-chat-surface-link"
    />
  </template>
</template>
