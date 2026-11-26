import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_PANEL_DEFAULT_WIDTH,
  ASSISTANT_PANEL_MAX_WIDTH,
  ASSISTANT_PANEL_MIN_WIDTH,
  readAssistantPanelState,
  resizedAssistantPanelWidth
} from './assistant-panel'

describe('readAssistantPanelState', () => {
  it('reads the saved open state and width', () => {
    expect(readAssistantPanelState('{"open":true,"width":30}')).toEqual({ open: true, width: 30 })
    expect(readAssistantPanelState('{"open":false,"width":20}')).toEqual({ open: false, width: 20 })
  })

  it('starts closed at the default width with nothing saved, or something it cannot read', () => {
    for (const raw of [null, '', 'not json', '42', '{"open":"yes","width":"wide"}']) {
      expect(readAssistantPanelState(raw)).toEqual({ open: false, width: ASSISTANT_PANEL_DEFAULT_WIDTH })
    }
  })

  it('keeps a saved width within the bounds', () => {
    expect(readAssistantPanelState('{"open":true,"width":2}').width).toBe(ASSISTANT_PANEL_MIN_WIDTH)
    expect(readAssistantPanelState('{"open":true,"width":900}').width).toBe(ASSISTANT_PANEL_MAX_WIDTH)
  })
})

describe('resizedAssistantPanelWidth', () => {
  // The handle is on the panel's left edge: dragging left widens it.
  it('widens as the handle moves left, in rem', () => {
    expect(resizedAssistantPanelWidth({ startWidth: 24, startX: 1000, x: 840, remPx: 16 })).toBe(34)
    expect(resizedAssistantPanelWidth({ startWidth: 24, startX: 1000, x: 1080, remPx: 16 })).toBe(19)
  })

  it('stays within the bounds', () => {
    expect(resizedAssistantPanelWidth({ startWidth: 24, startX: 1000, x: 0, remPx: 16 })).toBe(ASSISTANT_PANEL_MAX_WIDTH)
    expect(resizedAssistantPanelWidth({ startWidth: 24, startX: 0, x: 1000, remPx: 16 })).toBe(ASSISTANT_PANEL_MIN_WIDTH)
  })
})
