// @vitest-environment jsdom
// The chat's cards (ADR 0011) and A2UI surfaces (ADR 0012) as they draw, with Nuxt UI stubbed.
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { A2UI_CATALOG_ID, actionOfPrompt, surfaceOf, type Surface } from './a2ui'
import type { Card } from './card'
import { NUXT_UI_STUBS } from './nuxt-ui-stubs'
import A2uiSurface from './runtime/components/A2uiSurface.vue'
import ChatCard from './runtime/components/ChatCard.vue'

const global = { stubs: NUXT_UI_STUBS }

const CARD: Card = {
  title: 'Today',
  subtitle: 'Thursday',
  blocks: [
    { type: 'fields', fields: [{ label: 'Free', value: '<b>14:00</b>' }] },
    {
      type: 'list',
      items: [
        { title: 'Stand-up', badge: 'Meet', link: 'https://meet.example.com/abc' },
        { title: 'Ship the release', link: '/tasks' },
        { title: 'Lunch' }
      ]
    },
    {
      type: 'buttons',
      buttons: [{ label: 'Open docs', open: 'https://docs.example.com/x' }, { label: 'Plan my afternoon' }, { label: 'Later' }]
    }
  ]
}

describe('ChatCard', () => {
  it('draws the title and fields as text, never markup', () => {
    const card = mount(ChatCard, { props: { card: CARD }, global })
    expect(card.text()).toContain('Today')
    expect(card.text()).toContain('Thursday')
    expect(card.find('dd').text()).toBe('<b>14:00</b>')
    expect(card.find('dd b').exists()).toBe(false)
  })

  it('opens a web link in the browser and shows its host; an app page stays in the app', () => {
    const items = mount(ChatCard, { props: { card: CARD }, global }).findAll('[data-test="ai-chat-card-item"]')
    expect(items[0]!.element.tagName).toBe('A')
    expect(items[0]!.attributes()).toMatchObject({ href: 'https://meet.example.com/abc', target: '_blank', 'data-external': 'true' })
    expect(items[0]!.find('[data-test="ai-chat-card-host"]').text()).toBe('meet.example.com')
    expect(items[1]!.attributes('href')).toBe('/tasks')
    expect(items[1]!.attributes('target')).toBeUndefined()
    expect(items[1]!.attributes('data-external')).toBeUndefined()
    expect(items[1]!.find('[data-test="ai-chat-card-host"]').exists()).toBe(false)
    expect(items[2]!.element.tagName).toBe('DIV')
  })

  it('sends a reply button\'s label, the first one primary; a web button names its host', async () => {
    const reply = vi.fn(async () => {})
    const buttons = mount(ChatCard, { props: { card: CARD, reply }, global }).findAll('[data-test="ai-chat-card-button"]')
    expect(buttons.map((button) => button.text())).toEqual(['Open docs · docs.example.com', 'Plan my afternoon', 'Later'])
    expect(buttons[0]!.attributes()).toMatchObject({ 'data-to': 'https://docs.example.com/x', 'data-target': '_blank', 'data-external': 'true' })
    expect(buttons.map((button) => button.attributes('data-color'))).toEqual(['neutral', 'primary', 'neutral'])
    await buttons[1]!.trigger('click')
    expect(reply).toHaveBeenCalledWith('Plan my afternoon')
  })

  it('disables the reply buttons while it may not reply', async () => {
    const buttons = mount(ChatCard, { props: { card: CARD }, global }).findAll('[data-test="ai-chat-card-button"]')
    expect(buttons[1]!.attributes('disabled')).toBeDefined()
    expect(buttons[0]!.attributes('disabled')).toBeUndefined()
  })

  it('leaves out a subtitle it was not given', () => {
    const card = mount(ChatCard, { props: { card: { ...CARD, subtitle: undefined } }, global })
    expect(card.findAll('p').map((line) => line.text())).toEqual(['Today'])
  })
})

/** The surface of one `createSurface` with `components` and `dataModel`, checked by the host. */
function surface(components: unknown[], dataModel: unknown = {}): Surface {
  const result = surfaceOf({
    messages: [{ version: '1.0', createSurface: { surfaceId: 'leave', catalogId: A2UI_CATALOG_ID, components, dataModel } }]
  })
  if (!('surface' in result)) throw new Error(JSON.stringify(result.errors))
  return result.surface
}

const FORM = [
  { id: 'root', component: 'Card', title: 'Request leave', children: ['email', 'notify', 'send'] },
  {
    id: 'email',
    component: 'Input',
    label: 'Email',
    value: { '@path': '/form/email' },
    '@checks': [{ condition: { '@call': 'email', args: { value: { '@path': '/form/email' } } }, message: 'Not an email.' }]
  },
  { id: 'notify', component: 'Checkbox', label: 'Notify team', value: { '@path': '/form/notify' } },
  {
    id: 'send',
    component: 'Button',
    label: 'Send',
    variant: 'primary',
    // A button is held by its own checks.
    '@checks': [{ condition: { '@call': 'email', args: { value: { '@path': '/form/email' } } }, message: 'Enter your email first.' }],
    action: { event: { name: 'submit', context: { email: { '@path': '/form/email' }, notify: { '@path': '/form/notify' } } } }
  }
]

describe('A2uiSurface', () => {
  it('writes what the user types to the data model and sends it with the button\'s action', async () => {
    const reply = vi.fn<(text: string) => Promise<void>>(async () => {})
    const view = mount(A2uiSurface, { props: { surface: surface(FORM, { form: { email: '' } }), reply }, global })
    await view.find('input:not([type="checkbox"])').setValue('dana@example.com')
    await view.find('input[type="checkbox"]').setValue(true)
    await view.find('[data-test="ai-chat-surface-button"]').trigger('click')

    const sent = actionOfPrompt(reply.mock.calls[0]![0])!
    expect(sent.text).toBe('Send')
    expect(sent.action.action).toMatchObject({
      name: 'submit',
      surfaceId: 'leave',
      sourceComponentId: 'send',
      context: { email: 'dana@example.com', notify: true }
    })
    expect(Date.parse(sent.action.action.timestamp)).not.toBeNaN()
  })

  it('shows a failing check only once the user changed the field, and holds the button', async () => {
    // An empty field passes the email check; the value Claude filled in does not.
    const reply = vi.fn<(text: string) => Promise<void>>(async () => {})
    const view = mount(A2uiSurface, { props: { surface: surface(FORM, { form: { email: 'dana' } }), reply }, global })
    const button = (): ReturnType<typeof view.find> => view.find('[data-test="ai-chat-surface-button"]')
    expect(view.find('[data-error]').exists()).toBe(false)
    expect(button().attributes('disabled')).toBeDefined()
    expect(button().attributes('title')).toBe('Enter your email first.')
    await button().trigger('click')
    expect(reply).not.toHaveBeenCalled()

    await view.find('input:not([type="checkbox"])').setValue('nope')
    expect(view.find('[data-error]').text()).toBe('Not an email.')
    await view.find('input:not([type="checkbox"])').setValue('dana@example.com')
    expect(view.find('[data-error]').exists()).toBe(false)
    expect(button().attributes('disabled')).toBeUndefined()
  })

  it('holds the button of a reply that may not send', () => {
    const view = mount(A2uiSurface, { props: { surface: surface(FORM, { form: { email: 'dana@example.com' } }) }, global })
    expect(view.find('[data-test="ai-chat-surface-button"]').attributes('disabled')).toBeDefined()
  })

  it('writes a pick from a select, a radio group, a switch and a textarea to the data model', async () => {
    const items = [
      { label: 'Low', value: 'low' },
      { label: 'High', value: 'high' }
    ]
    const components = [
      { id: 'root', component: 'Column', children: ['size', 'pace', 'urgent', 'note', 'send'] },
      { id: 'size', component: 'Select', label: 'Size', value: { '@path': '/size' }, items },
      { id: 'pace', component: 'RadioGroup', label: 'Pace', value: { '@path': '/pace' }, items },
      { id: 'urgent', component: 'Switch', label: 'Urgent', value: { '@path': '/urgent' } },
      { id: 'note', component: 'Textarea', label: 'Note', value: { '@path': '/note' } },
      {
        id: 'send',
        component: 'Button',
        label: 'Send',
        action: {
          event: {
            name: 'pick',
            context: { size: { '@path': '/size' }, pace: { '@path': '/pace' }, urgent: { '@path': '/urgent' }, note: { '@path': '/note' } }
          }
        }
      }
    ]
    const reply = vi.fn<(text: string) => Promise<void>>(async () => {})
    const model = { size: 'low', pace: 'low', urgent: false, note: '' }
    const view = mount(A2uiSurface, { props: { surface: surface(components, model), reply }, global })
    expect(view.findAll('option').map((option) => option.text())).toEqual(['Low', 'High'])
    expect(view.find('legend').text()).toBe('Pace')

    await view.find('select').setValue('high')
    await view.find('input[type="radio"][value="high"]').setValue(true)
    await view.find('input[role="switch"]').setValue(true)
    await view.find('textarea').setValue('Before Friday')
    await view.find('[data-test="ai-chat-surface-button"]').trigger('click')
    expect(actionOfPrompt(reply.mock.calls[0]![0])!.action.action.context).toEqual({
      size: 'high',
      pace: 'high',
      urgent: true,
      note: 'Before Friday'
    })
  })

  it('draws each tab and accordion panel with its title and child', () => {
    const components = [
      { id: 'root', component: 'Column', children: ['tabs', 'more'] },
      { id: 'tabs', component: 'Tabs', items: [{ title: 'One', child: 'a' }, { title: { '@path': '/second' }, child: 'b' }] },
      { id: 'more', component: 'Accordion', items: [{ title: 'Details', child: 'c' }] },
      { id: 'a', component: 'Text', text: 'First' },
      { id: 'b', component: 'Text', text: 'Second' },
      { id: 'c', component: 'Text', text: 'Hidden' }
    ]
    const view = mount(A2uiSurface, { props: { surface: surface(components, { second: 'Two' }) }, global })
    expect(view.findAll('[data-panel]').map((panel) => [panel.attributes('data-panel'), panel.text()])).toEqual([
      ['One', 'First'],
      ['Two', 'Second'],
      ['Details', 'Hidden']
    ])
  })

  it('draws a timeline\'s items with their dates and descriptions', () => {
    const components = [
      {
        id: 'root',
        component: 'Timeline',
        items: [{ title: 'Shipped', date: { '@path': '/when' }, description: 'v1.0' }, { title: 'Planned' }]
      }
    ]
    const view = mount(A2uiSurface, { props: { surface: surface(components, { when: 'Monday' }) }, global })
    expect(view.findAll('li').map((item) => item.text())).toEqual(['Monday|Shipped|v1.0', '|Planned|'])
  })

  it('draws a template\'s rows from the data model, reading relative paths per row', () => {
    const components = [
      { id: 'root', component: 'Column', children: { componentId: 'row', path: '/tasks' } },
      { id: 'row', component: 'Text', text: { '@path': 'title' } }
    ]
    const view = mount(A2uiSurface, { props: { surface: surface(components, { tasks: [{ title: 'Ship' }, { title: 'Test' }] }) }, global })
    expect(view.findAll('[data-markdown]').map((text) => text.text())).toEqual(['Ship', 'Test'])
  })

  it('draws a table\'s cells from each row\'s own fields only', () => {
    const components = [
      {
        id: 'root',
        component: 'Table',
        columns: [{ key: 'title', label: 'Title' }, { key: 'constructor', label: 'Inherited' }],
        rows: { '@path': '/rows' }
      }
    ]
    const view = mount(A2uiSurface, { props: { surface: surface(components, { rows: [{ title: 'Ship' }] }) }, global })
    expect(view.findAll('th').map((cell) => cell.text())).toEqual(['Title', 'Inherited'])
    expect(view.findAll('td').map((cell) => cell.text())).toEqual(['Ship', ''])
  })

  it('shows a web link\'s host and opens it in the browser', () => {
    const components = [{ id: 'root', component: 'Link', label: 'Docs', to: 'https://docs.example.com/x' }]
    const link = mount(A2uiSurface, { props: { surface: surface(components) }, global }).find('[data-test="ai-chat-surface-link"]')
    expect(link.text()).toBe('Docs · docs.example.com')
    expect(link.attributes()).toMatchObject({ 'data-to': 'https://docs.example.com/x', 'data-target': '_blank', 'data-external': 'true' })
  })
})
