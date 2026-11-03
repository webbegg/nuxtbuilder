import tailwindColors from 'tailwindcss/colors'
import { describe, expect, it } from 'vitest'
import { THEME_PRESETS, themePreset, themeSwatch } from '.'

const tailwind = (palette: string, shade: number) =>
  `var(--color-${palette}-${shade}, ${(tailwindColors as unknown as Record<string, Record<number, string>>)[palette]![shade]})`

describe('themeSwatch', () => {
  it('previews the Default theme with the library tokens on its stock palettes', () => {
    const { doc } = themePreset('default')
    expect(themeSwatch(doc, 'light')).toEqual({
      background: 'white',
      text: tailwind('slate', 900),
      dots: [tailwind('green', 500), tailwind('blue', 500), tailwind('green', 500), tailwind('yellow', 500), tailwind('red', 500)]
    })
    expect(themeSwatch(doc, 'dark')).toEqual({
      background: tailwind('slate', 900),
      text: 'white',
      dots: [tailwind('green', 400), tailwind('blue', 400), tailwind('green', 400), tailwind('yellow', 400), tailwind('red', 400)]
    })
  })

  it('uses a preset\'s own palette shades as literals', () => {
    const { doc } = themePreset('parchment')
    const swatch = themeSwatch(doc, 'light')
    expect(swatch.background).toBe(doc.palettes!.parchment!.shades[100])
    expect(swatch.dots[0]).toBe(doc.palettes!.clay!.shades[500])
  })

  it('follows the preset\'s token shades and black-as-primary', () => {
    expect(themeSwatch(themePreset('crimson').doc, 'light').dots[0]).toBe(tailwind('red', 600))
    expect(themeSwatch(themePreset('mono').doc, 'light').dots[0]).toBe('black')
    expect(themeSwatch(themePreset('mono').doc, 'dark').dots[0]).toBe('white')
    expect(themeSwatch(themePreset('mono').doc, 'dark').background).toBe(tailwind('neutral', 950))
  })

  it.each(THEME_PRESETS.flatMap(preset => (['light', 'dark'] as const).map(mode => [preset.id, mode] as const)))(
    'resolves every colour of %s in %s mode',
    (id, mode) => {
      const swatch = themeSwatch(themePreset(id).doc, mode)
      const values = [swatch.background, swatch.text, ...swatch.dots]
      expect(swatch.dots).toHaveLength(5)
      for (const value of values) {
        expect(value).toBeTruthy()
        expect(value).not.toContain('--ui-')
        expect(value).not.toContain('undefined')
      }
    }
  )
})
