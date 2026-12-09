import { describe, expect, it } from 'vitest'
import { filterSlashCommands, getActiveSlashQuery } from '@/lib/slashCommands'

describe('slashCommands', () => {
  it('detects active slash command queries at start or after whitespace', () => {
    expect(getActiveSlashQuery('/h1', 3)).toEqual({
      query: 'h1',
      startIndex: 0,
      endIndex: 3,
    })
    expect(getActiveSlashQuery('Some text /blu', 14)).toEqual({
      query: 'blu',
      startIndex: 10,
      endIndex: 14,
    })
    expect(getActiveSlashQuery('https://example.com', 19)).toBeNull()
    expect(getActiveSlashQuery('/done next', 10)).toBeNull()
  })

  it('filters commands by label, id, or keyword', () => {
    const headings = filterSlashCommands('h2')
    expect(headings.some((c) => c.id === 'h2')).toBe(true)

    const blue = filterSlashCommands('blue')
    expect(blue.some((c) => c.id === 'color-blue')).toBe(true)

    const all = filterSlashCommands('')
    expect(all.length).toBeGreaterThan(15)
    expect(filterSlashCommands('reverse').some((c) => c.id === 'card-reverse')).toBe(
      true,
    )
  })

  it('hides /ai-cards when AI is not configured and exposes it when configured', () => {
    expect(filterSlashCommands('ai-cards').some((c) => c.id === 'ai-cards')).toBe(
      false,
    )
    expect(
      filterSlashCommands('ai-cards', { aiConfigured: false }).some(
        (c) => c.id === 'ai-cards',
      ),
    ).toBe(false)
    expect(
      filterSlashCommands('ai-cards', { aiConfigured: true }).some(
        (c) => c.id === 'ai-cards',
      ),
    ).toBe(true)
  })
})
