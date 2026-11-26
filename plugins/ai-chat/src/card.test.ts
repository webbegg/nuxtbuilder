import { describe, expect, it } from 'vitest'
import { cardLinkOf, cardOf, CARD_INPUT, SHOW_CARD_TOOL } from './card'

const card = {
  title: 'Today',
  subtitle: 'Thursday, 26 November',
  blocks: [
    { type: 'text', text: 'Two meetings and **one** deadline.' },
    { type: 'fields', fields: [{ label: 'Free', value: '14:00–16:00' }] },
    {
      type: 'list',
      items: [
        { title: 'Stand-up', subtitle: '09:30', badge: 'Meet', link: 'https://meet.example.com/abc' },
        { title: 'Ship the release', link: '/tasks' },
        { title: 'Lunch' }
      ]
    },
    { type: 'buttons', buttons: [{ label: 'Plan my afternoon' }, { label: 'Open tasks', open: '/tasks' }] }
  ]
}

describe('cardOf', () => {
  it('takes a card built from the catalog', () => {
    expect(cardOf(card)).toEqual(card)
  })

  it('drops fields the catalog does not have', () => {
    const parsed = cardOf({ ...card, html: '<b>x</b>', blocks: [{ type: 'text', text: 'Hi', style: 'x' }] })
    expect(parsed).toEqual({ title: 'Today', subtitle: card.subtitle, blocks: [{ type: 'text', text: 'Hi' }] })
  })

  it('refuses anything else', () => {
    for (const input of [
      null,
      'Today',
      { title: 'Today', blocks: [] },
      { title: '', blocks: card.blocks },
      { title: 'x'.repeat(121), blocks: card.blocks },
      { title: 'Today', blocks: [{ type: 'html', html: '<script></script>' }] },
      { title: 'Today', blocks: Array.from({ length: 21 }, () => ({ type: 'text', text: 'x' })) },
      { title: 'Today', blocks: [{ type: 'buttons', buttons: Array.from({ length: 6 }, () => ({ label: 'x' })) }] },
      { title: 'Today', blocks: [{ type: 'list', items: [{ title: 'x', link: 'javascript:alert(1)' }] }] },
      { title: 'Today', blocks: [{ type: 'buttons', buttons: [{ label: 'x', open: 'file:///etc/passwd' }] }] }
    ]) {
      expect(cardOf(input), JSON.stringify(input)).toBeUndefined()
    }
  })

  it('is the input of the show-card tool', () => {
    expect(SHOW_CARD_TOOL).toBe('mcp__app__ai-chat__show-card')
    expect(Object.keys(CARD_INPUT)).toEqual(['title', 'subtitle', 'blocks'])
  })
})

describe('cardLinkOf', () => {
  it('takes an app page or an https page', () => {
    expect(cardLinkOf('/')).toEqual({ kind: 'page', path: '/' })
    expect(cardLinkOf('/tasks/done')).toEqual({ kind: 'page', path: '/tasks/done' })
    expect(cardLinkOf('https://example.com/a?b=1#c')).toEqual({ kind: 'web', url: 'https://example.com/a?b=1#c' })
  })

  it('links to the URL the browser would open, not the text as written', () => {
    expect(cardLinkOf('https:///example.com')).toEqual({ kind: 'web', url: 'https://example.com/' })
    expect(cardLinkOf('https://%65xample.com')).toEqual({ kind: 'web', url: 'https://example.com/' })
  })

  it('refuses any other link', () => {
    for (const target of [
      '',
      'tasks',
      '//example.com',
      '/tasks?x=1',
      '/a/../b',
      '/a//b',
      'http://example.com',
      'javascript:alert(1)',
      'mailto:a@example.com',
      'https://user:secret@example.com',
      'https://',
      'https://ex\nample.com',
      'https://example.com/a b',
      'https://example.com\\@evil.com'
    ]) {
      expect(cardLinkOf(target), target).toBeUndefined()
    }
  })
})
