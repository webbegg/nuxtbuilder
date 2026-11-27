// Plain stand-ins for the Nuxt UI components the chat's cards and surfaces use, for the component
// tests: each draws what it was given (props as `data-*`, items as elements, `v-model` both ways),
// so a test sees what our components pass.
import { defineComponent, h, type Component, type PropType } from 'vue'

interface Item {
  label: string
  value: string
}

/** The value of an input event's element: what the user typed or picked. */
const valueOf = (event: Event): string => (event.target as unknown as { value: string }).value

/** A stub drawing `tag` with `data-<prop>` attributes for `props`, its label and its default slot. */
const tagStub = (name: string, tag: string, props: string[]): Component =>
  defineComponent({
    name,
    props,
    setup(props_, { slots }) {
      const given = props_ as Record<string, unknown>
      return () =>
        h(
          tag,
          Object.fromEntries(
            props.filter((prop) => given[prop] !== undefined).map((prop) => [`data-${prop.toLowerCase()}`, String(given[prop])])
          ),
          [typeof given.label === 'string' ? given.label : '', slots.default?.()]
        )
    }
  })

const UButton = defineComponent({
  name: 'UButton',
  props: ['label', 'disabled', 'title', 'to', 'target', 'external', 'trailingIcon', 'color', 'variant'],
  setup(props) {
    return () =>
      h(
        'button',
        {
          disabled: Boolean(props.disabled),
          title: props.title,
          'data-to': props.to,
          'data-target': props.target,
          'data-external': props.external,
          'data-color': props.color
        },
        props.label
      )
  }
})

const ULink = defineComponent({
  name: 'ULink',
  props: ['to', 'target', 'external'],
  setup(props, { slots }) {
    return () => h('a', { href: props.to, target: props.target, 'data-external': props.external }, slots.default?.())
  }
})

const UFormField = defineComponent({
  name: 'UFormField',
  props: ['label', 'error'],
  setup(props, { slots }) {
    return () =>
      h('div', [
        props.label ? h('label', props.label) : null,
        slots.default?.(),
        props.error ? h('p', { 'data-error': '' }, props.error) : null
      ])
  }
})

/** An input stub writing its typed text to `modelValue`. */
const textInput = (name: string, tag: 'input' | 'textarea'): Component =>
  defineComponent({
    name,
    props: ['modelValue', 'type', 'placeholder'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h(tag, {
          value: props.modelValue ?? '',
          type: tag === 'input' ? props.type : undefined,
          onInput: (event: Event) => emit('update:modelValue', valueOf(event))
        })
    }
  })

/** A checkbox stub writing its tick to `modelValue`; a switch is one with `role="switch"`. */
const toggle = (name: string, role?: 'switch'): Component =>
  defineComponent({
    name,
    props: ['modelValue', 'label'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('label', [
          h('input', {
            type: 'checkbox',
            role,
            checked: Boolean(props.modelValue),
            onChange: (event: Event) => emit('update:modelValue', (event.target as unknown as { checked: boolean }).checked)
          }),
          props.label
        ])
    }
  })

const USelect = defineComponent({
  name: 'USelect',
  props: { modelValue: { type: null }, items: { type: Array as PropType<Item[]>, default: () => [] } },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h(
        'select',
        { value: props.modelValue ?? '', onChange: (event: Event) => emit('update:modelValue', valueOf(event)) },
        props.items.map((item) => h('option', { value: item.value }, item.label))
      )
  }
})

const URadioGroup = defineComponent({
  name: 'URadioGroup',
  props: { modelValue: { type: null }, legend: String, items: { type: Array as PropType<Item[]>, default: () => [] } },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h('fieldset', [
        h('legend', props.legend),
        ...props.items.map((item) =>
          h('label', [
            h('input', {
              type: 'radio',
              value: item.value,
              checked: props.modelValue === item.value,
              onChange: () => emit('update:modelValue', item.value)
            }),
            item.label
          ])
        )
      ])
  }
})

/** A stub for tabs and accordions: every panel's label, then its `slot` with the item. */
const panels = (name: string, slot: 'content' | 'body'): Component =>
  defineComponent({
    name,
    props: { items: { type: Array as PropType<Array<{ label: string }>>, default: () => [] } },
    setup(props, { slots }) {
      return () =>
        h(
          'div',
          props.items.map((item) => h('section', { 'data-panel': item.label }, slots[slot]?.({ item })))
        )
    }
  })

const UTimeline = defineComponent({
  name: 'UTimeline',
  props: {
    items: { type: Array as PropType<Array<{ title: string; description?: string; date?: string }>>, default: () => [] }
  },
  setup(props) {
    return () =>
      h(
        'ol',
        props.items.map((item) => h('li', [item.date ?? '', '|', item.title, '|', item.description ?? '']))
      )
  }
})

/** A stub for markdown: its text, as text. */
const ChatMarkdown = defineComponent({
  name: 'ChatMarkdown',
  props: ['text'],
  setup(props) {
    return () => h('div', { 'data-markdown': '' }, props.text)
  }
})

export const NUXT_UI_STUBS: Record<string, Component> = {
  UButton,
  ULink,
  UFormField,
  UInput: textInput('UInput', 'input'),
  UTextarea: textInput('UTextarea', 'textarea'),
  UCheckbox: toggle('UCheckbox'),
  USwitch: toggle('USwitch', 'switch'),
  USelect,
  URadioGroup,
  UTabs: panels('UTabs', 'content'),
  UAccordion: panels('UAccordion', 'body'),
  UTimeline,
  UBadge: tagStub('UBadge', 'span', ['label', 'color']),
  UIcon: tagStub('UIcon', 'i', ['name']),
  UAlert: tagStub('UAlert', 'div', ['title', 'description', 'color']),
  UAvatar: tagStub('UAvatar', 'span', ['alt']),
  USeparator: tagStub('USeparator', 'hr', []),
  UProgress: tagStub('UProgress', 'progress', ['modelValue', 'max']),
  ChatMarkdown
}
