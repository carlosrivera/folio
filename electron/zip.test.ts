import { describe, expect, it } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { strFromU8, strToU8, unzipFiles, zipFiles } from './zip'

describe('Folio ZIP archives', () => {
  it('round-trips archives through an independent reader and the legacy writer', async () => {
    const files = { 'résumé.md': strToU8('# Document\n'.repeat(40)), 'images-empty': new Uint8Array() }
    expect(strFromU8(unzipSync(await zipFiles(files))['résumé.md'])).toBe(strFromU8(files['résumé.md']))
    expect(strFromU8(unzipFiles(zipSync(files))['résumé.md'])).toBe(strFromU8(files['résumé.md']))
  })

  it('checks stored member integrity and can skip a damaged image', () => {
    const name = 'images.png'
    const data = Buffer.from(zipSync({ [name]: strToU8('checksum'), 'document.md': strToU8('text') }, { level: 0 }))
    data[30 + name.length] ^= 0xff
    expect(() => unzipFiles(data)).toThrow('ZIP member "images.png" is damaged')
    expect(strFromU8(unzipFiles(data, { ignoreDamaged: member => member === name })['document.md'])).toBe('text')
  })
})
