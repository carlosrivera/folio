import { deflateRaw, inflateRawSync } from 'node:zlib'
import { promisify } from 'node:util'

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const ZIP64_END = 0x06064b50
const ZIP64_LOCATOR = 0x07064b50
const UTF8 = 0x800
const MAX_UINT16 = 0xffff
const MAX_UINT32 = 0xffffffff
const deflate = promisify(deflateRaw)
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

export const strToU8 = (value: string) => Buffer.from(value, 'utf8')
export const strFromU8 = (value: Uint8Array) => Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('utf8')

function crc32(bytes: Uint8Array): number {
  let crc = -1
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]
  return (crc ^ -1) >>> 0
}

function writeEntry(header: Buffer, at: number, method: number, checksum: number, compressed: number, original: number, nameLength: number) {
  header.writeUInt16LE(20, at)
  header.writeUInt16LE(UTF8, at + 2)
  header.writeUInt16LE(method, at + 4)
  const now = new Date()
  header.writeUInt16LE((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), at + 6)
  header.writeUInt16LE(((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), at + 8)
  header.writeUInt32LE(checksum, at + 10)
  header.writeUInt32LE(compressed, at + 14)
  header.writeUInt32LE(original, at + 18)
  header.writeUInt16LE(nameLength, at + 22)
}

/** Produce a ZIP archive using Node's native deflate for compressible members. */
export async function zipFiles(files: Record<string, Uint8Array>): Promise<Uint8Array> {
  const entries = Object.entries(files)
  if (entries.length >= MAX_UINT16) throw new Error('Too many files in ZIP archive')
  const body: Uint8Array[] = []
  const index: Buffer[] = []
  let offset = 0
  let indexBytes = 0
  for (const [name, bytes] of entries) {
    const filename = strToU8(name)
    if (!filename.length || filename.length >= MAX_UINT16 || bytes.length >= MAX_UINT32) throw new Error(`Cannot archive ${name}`)
    const encoded = bytes.length ? await deflate(bytes, { level: 6 }) : bytes
    const data = encoded.length < bytes.length ? encoded : bytes
    const method = data === bytes ? 0 : 8
    const checksum = crc32(bytes)
    const local = Buffer.alloc(30)
    const central = Buffer.alloc(46)
    local.writeUInt32LE(LOCAL)
    central.writeUInt32LE(CENTRAL)
    central.writeUInt16LE(20, 4)
    writeEntry(local, 4, method, checksum, data.length, bytes.length, filename.length)
    writeEntry(central, 6, method, checksum, data.length, bytes.length, filename.length)
    if (offset + local.length + filename.length + data.length >= MAX_UINT32) throw new Error('ZIP output is too large')
    central.writeUInt32LE(offset, 42)
    body.push(local, filename, data)
    index.push(central, filename)
    offset += local.length + filename.length + data.length
    indexBytes += central.length + filename.length
  }
  const footer = Buffer.alloc(22)
  footer.writeUInt32LE(END)
  footer.writeUInt16LE(entries.length, 8)
  footer.writeUInt16LE(entries.length, 10)
  footer.writeUInt32LE(indexBytes, 12)
  footer.writeUInt32LE(offset, 16)
  return Buffer.concat([...body, ...index, footer])
}

function readWide(buffer: Buffer, offset: number): number {
  const value = Number(buffer.readBigUInt64LE(offset))
  if (!Number.isSafeInteger(value)) throw new Error('ZIP64 value exceeds supported size')
  return value
}

function findDirectory(buffer: Buffer) {
  const endMin = Math.max(0, buffer.length - 22 - MAX_UINT16)
  let end = buffer.length - 22
  while (end >= endMin && !(buffer.readUInt32LE(end) === END && end + 22 + buffer.readUInt16LE(end + 20) === buffer.length)) end--
  if (end < endMin) throw new Error('Missing ZIP directory')
  if (buffer.readUInt16LE(end + 4) !== 0 || buffer.readUInt16LE(end + 6) !== 0) throw new Error('Multi-disk ZIP files are unsupported')
  const count = buffer.readUInt16LE(end + 10)
  const size = buffer.readUInt32LE(end + 12)
  const offset = buffer.readUInt32LE(end + 16)
  if (count !== MAX_UINT16 && size !== MAX_UINT32 && offset !== MAX_UINT32) return { count, size, offset, end }
  if (end < 20 || buffer.readUInt32LE(end - 20) !== ZIP64_LOCATOR) throw new Error('Missing ZIP64 directory')
  const wide = readWide(buffer, end - 12)
  if (wide + 56 > end || buffer.readUInt32LE(wide) !== ZIP64_END) throw new Error('Invalid ZIP64 directory')
  if (buffer.readUInt32LE(wide + 16) !== 0 || buffer.readUInt32LE(wide + 20) !== 0) throw new Error('Multi-disk ZIP64 files are unsupported')
  return { count: readWide(buffer, wide + 32), size: readWide(buffer, wide + 40), offset: readWide(buffer, wide + 48), end: wide }
}

type UnzipOptions = {
  filter?: (entry: { name: string; originalSize: number; size: number }) => boolean
  ignoreDamaged?: (name: string) => boolean
}

/** Read stored and deflated entries from classic ZIP or ZIP64 central records. */
export function unzipFiles(bytes: Uint8Array, options: UnzipOptions = {}): Record<string, Uint8Array> {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const directory = findDirectory(buffer)
  const limit = directory.offset + directory.size
  if (limit > directory.end || directory.count > Math.floor(directory.size / 46)) throw new Error('Invalid ZIP directory')
  const result: Record<string, Uint8Array> = Object.create(null)
  const names = new Set<string>()
  let cursor = directory.offset
  for (let index = 0; index < directory.count; index++) {
    if (cursor + 46 > limit || buffer.readUInt32LE(cursor) !== CENTRAL) throw new Error('Malformed ZIP entry')
    const flags = buffer.readUInt16LE(cursor + 8)
    const method = buffer.readUInt16LE(cursor + 10)
    const checksum = buffer.readUInt32LE(cursor + 16)
    let size = buffer.readUInt32LE(cursor + 20)
    let originalSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    let local = buffer.readUInt32LE(cursor + 42)
    const start = cursor + 46
    const name = buffer.toString('utf8', start, start + nameLength)
    const extraEnd = start + nameLength + extraLength
    cursor = extraEnd + commentLength
    if (!nameLength || cursor > limit || names.has(name) || name.includes('\0')) throw new Error('Invalid ZIP member name')
    names.add(name)

    if ([size, originalSize, local].includes(MAX_UINT32)) {
      for (let extra = start + nameLength; extra + 4 <= extraEnd;) {
        const id = buffer.readUInt16LE(extra)
        const length = buffer.readUInt16LE(extra + 2)
        let value = extra + 4
        const fieldEnd = value + length
        if (fieldEnd > extraEnd) throw new Error('Malformed ZIP extra field')
        if (id === 1) {
          const required = [originalSize, size, local].filter(item => item === MAX_UINT32).length * 8
          if (length < required) throw new Error('Missing ZIP64 member size')
          if (originalSize === MAX_UINT32) { originalSize = readWide(buffer, value); value += 8 }
          if (size === MAX_UINT32) { size = readWide(buffer, value); value += 8 }
          if (local === MAX_UINT32) local = readWide(buffer, value)
          break
        }
        extra = fieldEnd
      }
    }
    if (options.filter && !options.filter({ name, originalSize, size })) continue
    try {
      if (flags & 1 || (method !== 0 && method !== 8)) throw new Error('Unsupported compression')
      if (local + 30 > directory.offset || buffer.readUInt32LE(local) !== LOCAL) throw new Error('Missing local header')
      const from = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
      if (from + size > directory.offset || originalSize > 250 * 1024 * 1024) throw new Error('Invalid member size')
      const packed = buffer.subarray(from, from + size)
      const data = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: Math.max(1, originalSize) })
      if (data.length !== originalSize || crc32(data) !== checksum) throw new Error('Checksum mismatch')
      result[name] = data
    } catch (error) {
      if (!options.ignoreDamaged?.(name)) throw new Error(`ZIP member "${name}" is damaged or unsupported`, { cause: error })
    }
  }
  return result
}
