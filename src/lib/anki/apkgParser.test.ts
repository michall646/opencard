import { strToU8, zipSync } from 'fflate'
import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { isZstdFrame, parseAnki21bProtobufMedia, parseApkgBytes } from '@/lib/anki/apkgParser'

/** Wraps raw bytes in a valid uncompressed Zstandard frame for testing fzstd decompression. */
function wrapRawZstdFrame(payload: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [
    new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x40]),
  ]
  const maxBlock = 32768
  let offset = 0
  while (offset < payload.length || offset === 0) {
    const slice = payload.subarray(offset, offset + maxBlock)
    offset += slice.length
    const isLast = offset >= payload.length ? 1 : 0
    const headerVal = isLast | (0 << 1) | (slice.length << 3)
    chunks.push(
      new Uint8Array([
        headerVal & 0xff,
        (headerVal >>> 8) & 0xff,
        (headerVal >>> 16) & 0xff,
      ]),
    )
    chunks.push(slice)
    if (offset >= payload.length) break
  }
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0)
  const out = new Uint8Array(totalLen)
  let pos = 0
  for (const c of chunks) {
    out.set(c, pos)
    pos += c.length
  }
  return out
}

function encodeVarint(val: number): number[] {
  const out: number[] = []
  let v = val >>> 0
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  out.push(v)
  return out
}

function encodeProtobufMediaList(filenames: string[]): Uint8Array {
  const bytes: number[] = []
  for (const name of filenames) {
    const nameBytes = strToU8(name)
    const entry = [0x0a, ...encodeVarint(nameBytes.length), ...nameBytes]
    bytes.push(0x0a, ...encodeVarint(entry.length), ...entry)
  }
  return new Uint8Array(bytes)
}

describe('anki apkgParser', () => {
  it('parses collection.anki21 packages with nested decks, note types, media, MathJax, and FSRS scheduling', async () => {
    const SQL = await initSqlJs()
    const db = new SQL.Database()

    const models = {
      '101': { name: 'Basic', type: 0, tmpls: [{ name: 'Card 1' }] },
      '102': { name: 'Basic (and reversed card)', type: 0, tmpls: [{ name: 'Card 1' }, { name: 'Card 2' }] },
      '103': { name: 'Cloze', type: 1, tmpls: [{ name: 'Cloze' }] },
    }
    const decks = {
      '201': { name: 'Medicine::Anatomy' },
      '202': { name: 'Physics' },
    }
    const crt = 1_700_000_000

    db.run(`
      CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER, models TEXT, decks TEXT);
      CREATE TABLE notes (id INTEGER PRIMARY KEY, mid INTEGER, tags TEXT, flds TEXT);
      CREATE TABLE cards (
        id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER,
        type INTEGER, queue INTEGER, due INTEGER, ivl INTEGER,
        factor INTEGER, reps INTEGER, lapses INTEGER, data TEXT
      );
    `)
    db.run('INSERT INTO col VALUES (?, ?, ?, ?)', [
      1,
      crt,
      JSON.stringify(models),
      JSON.stringify(decks),
    ])

    db.run('INSERT INTO notes VALUES (?, ?, ?, ?)', [
      1001,
      101,
      ' neuro exam ',
      '<b>Axon</b><img src="axon.png">\x1fCarries \\(action\\) potential',
    ])
    db.run('INSERT INTO notes VALUES (?, ?, ?, ?)', [
      1002,
      102,
      '',
      'Sodium\x1fNa',
    ])
    db.run('INSERT INTO notes VALUES (?, ?, ?, ?)', [
      1003,
      103,
      'formula',
      '{{c1::F = ma::Newton 2nd}}',
    ])

    db.run('INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      5001,
      1001,
      201,
      0,
      2,
      2,
      10,
      14,
      2500,
      4,
      1,
      JSON.stringify({ s: 14.5, d: 4.2 }),
    ])
    db.run('INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      5002,
      1002,
      201,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      '',
    ])
    db.run('INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      5003,
      1002,
      201,
      1,
      0,
      -1,
      2,
      0,
      0,
      0,
      0,
      '',
    ])
    db.run('INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      5004,
      1003,
      202,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      '',
    ])

    const sqliteBytes = db.export()
    db.close()

    const pngStub = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    const apkgBytes = zipSync({
      'collection.anki21': sqliteBytes,
      media: strToU8(JSON.stringify({ '0': 'axon.png' })),
      '0': pngStub,
    })

    const parsed = await parseApkgBytes('med_deck.apkg', apkgBytes)
    expect(parsed.sourceKind).toBe('apkg')
    expect(parsed.decks).toEqual(['Medicine::Anatomy', 'Physics'])
    expect(parsed.hasSchedulingData).toBe(true)
    expect(parsed.mediaFiles.get('axon.png')).toEqual(pngStub)
    expect(parsed.notes).toHaveLength(3)

    expect(parsed.notes[0]).toMatchObject({
      deckPath: ['Medicine', 'Anatomy'],
      kind: 'basic',
      front: '**Axon**![axon.png](anki-media://axon.png)',
      back: 'Carries $action$ potential',
      tags: ['neuro', 'exam'],
      mediaFilenames: ['axon.png'],
    })
    expect(parsed.notes[0].schedules[0]).toMatchObject({
      fsrsState: 'review',
      scheduledDays: 14,
      stability: 14.5,
      difficulty: 4.2,
      reps: 4,
      lapses: 1,
      dueAt: (crt + 10 * 86400) * 1000,
    })

    expect(parsed.notes[1]).toMatchObject({
      kind: 'reversed',
      front: 'Sodium',
      back: 'Na',
    })
    expect(parsed.notes[1].schedules[1].suspended).toBe(true)

    expect(parsed.notes[2]).toMatchObject({
      deckPath: ['Physics'],
      kind: 'cloze',
      front: '{{c1::F = ma}}',
      tags: ['formula'],
    })
  })

  it('parses zstd-compressed collection.anki21b modern schema and protobuf media index', async () => {
    const SQL = await initSqlJs()
    const db = new SQL.Database()

    db.run(`
      CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER, models TEXT, decks TEXT);
      CREATE TABLE decks (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE notetypes (id INTEGER PRIMARY KEY, name TEXT, config TEXT);
      CREATE TABLE templates (ntid INTEGER, ord INTEGER, name TEXT);
      CREATE TABLE notes (id INTEGER PRIMARY KEY, mid INTEGER, tags TEXT, flds TEXT);
      CREATE TABLE cards (
        id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER,
        type INTEGER, queue INTEGER, due INTEGER, ivl INTEGER,
        factor INTEGER, reps INTEGER, lapses INTEGER
      );
    `)
    db.run('INSERT INTO col VALUES (1, 1700000000, "{}", "{}")')
    db.run('INSERT INTO decks VALUES (10, ?)', ['Languages\x1fPolish'])
    db.run('INSERT INTO notetypes VALUES (20, ?, ?)', ['Basic', '{"kind":0}'])
    db.run('INSERT INTO templates VALUES (20, 0, ?)', ['Card 1'])
    db.run('INSERT INTO notes VALUES (30, 20, "", ?)', [
      'Cześć <img src="wave.png">\x1fHello',
    ])
    db.run('INSERT INTO cards VALUES (40, 30, 10, 0, 0, 0, 1, 0, 0, 0, 0)')

    const rawDb = db.export()
    db.close()

    const zstdDb = wrapRawZstdFrame(rawDb)
    expect(isZstdFrame(zstdDb)).toBe(true)

    const protoMedia = encodeProtobufMediaList(['wave.png'])
    expect(parseAnki21bProtobufMedia(protoMedia).get('0')).toBe('wave.png')

    const imgBytes = new Uint8Array([1, 2, 3, 4])
    const apkgBytes = zipSync({
      'collection.anki21b': zstdDb,
      media: wrapRawZstdFrame(protoMedia),
      '0': wrapRawZstdFrame(imgBytes),
    })

    const parsed = await parseApkgBytes('modern.apkg', apkgBytes)
    expect(parsed.decks).toEqual(['Languages::Polish'])
    expect(parsed.mediaFiles.get('wave.png')).toEqual(imgBytes)
    expect(parsed.notes[0]).toMatchObject({
      deckPath: ['Languages', 'Polish'],
      kind: 'basic',
      front: 'Cześć ![wave.png](anki-media://wave.png)',
      back: 'Hello',
    })
  })
})
