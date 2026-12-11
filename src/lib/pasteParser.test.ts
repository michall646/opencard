import { describe, expect, it } from 'vitest'
import { parseOutlinePaste } from '@/lib/pasteParser'

describe('parseOutlinePaste', () => {
  it('parses indented outliner / Markdown bullets into clean tree depths', () => {
    const pasted = [
      '- Cell Biology',
      '  - Mitochondria :: Powerhouse of the cell',
      '    - Produces ATP via oxidative phosphorylation',
      '  - Ribosome :: Site of protein synthesis',
      '- Genetics',
      '  1. DNA replication is semiconservative',
    ].join('\n')

    expect(parseOutlinePaste(pasted)).toEqual([
      { depth: 0, content: 'Cell Biology' },
      { depth: 1, content: 'Mitochondria :: Powerhouse of the cell' },
      { depth: 2, content: 'Produces ATP via oxidative phosphorylation' },
      { depth: 1, content: 'Ribosome :: Site of protein synthesis' },
      { depth: 0, content: 'Genetics' },
      { depth: 1, content: 'DNA replication is semiconservative' },
    ])
  })

  it('parses tab-indented plain lines and ignores blank lines', () => {
    const pasted = 'Topic\n\tSubtopic 1\n\n\t\tDetail\n\tSubtopic 2'
    expect(parseOutlinePaste(pasted)).toEqual([
      { depth: 0, content: 'Topic' },
      { depth: 1, content: 'Subtopic 1' },
      { depth: 2, content: 'Detail' },
      { depth: 1, content: 'Subtopic 2' },
    ])
  })
})
