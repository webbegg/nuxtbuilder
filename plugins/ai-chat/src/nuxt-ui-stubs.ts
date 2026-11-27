// Plain stand-ins for the Nuxt UI components the chat's cards and surfaces use, for the component
// tests: each draws what it was given, so a test sees the props our components pass.
import { defineComponent, h, type Component } from 'vue'

/** A stub drawing `tag` with `data-<prop>` attributes for `props` and its default slot. */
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
    return () => h('a', { href: props.to, target: props.target }, slots.default?.())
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
          onInput: (event: Event) => emit('update:modelValue', (event.target as unknown as { value: string }).value)
        })
    }
  })

const UCheckbox = defineComponent({
  name: 'UCheckbox',
  props: ['modelValue', 'label'],
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h('label', [
        h('input', {
          type: 'checkbox',
          checked: Boolean(props.modelValue),
          onChange: (event: Event) => emit('update:modelValue', (event.target as unknown as { checked: boolean }).checked)
        }),
        props.label
      ])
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
  UCheckbox,
  USwitch: UCheckbox,
  UBadge: tagStub('UBadge', 'span', ['label', 'color']),
  UIcon: tagStub('UIcon', 'i', ['name']),
  UAlert: tagStub('UAlert', 'div', ['title', 'description', 'color']),
  UAvatar: tagStub('UAvatar', 'span', ['alt']),
  USeparator: tagStub('USeparator', 'hr', []),
  UProgress: tagStub('UProgress', 'progress', ['modelValue', 'max']),
  UTabs: tagStub('UTabs', 'div', []),
  UAccordion: tagStub('UAccordion', 'div', []),
  UTimeline: tagStub('UTimeline', 'ol', []),
  USelect: tagStub('USelect', 'select', ['modelValue']),
  URadioGroup: tagStub('URadioGroup', 'fieldset', ['modelValue', 'legend']),
  ChatMarkdown
}
