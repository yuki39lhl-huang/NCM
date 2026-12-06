import { readFileSync } from 'fs'
import { writeAudio, type DecodedAudio } from './audio-output'

const MAGIC = Buffer.from('7cd532eb86027f4ba8afa68e0fff9914', 'hex')
const KEY_ID_OFFSET = 72
const ENC_V2_PREFIX = Buffer.from('QQMusic EncV2,Key:')
const TEA_DELTA = 0x9e3779b9

export function readKggKeys(path: string): ReadonlyMap<string, string> {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('KGG 密钥表必须是密钥 ID 到 eKey 的 JSON 对象')
  }
  const keys = new Map<string, string>()
  for (const [id, key] of Object.entries(value)) {
    if (!/^[a-f\d]{32}$/i.test(id) || typeof key !== 'string' || !key.trim()) {
      throw new Error('KGG 密钥表包含无效的密钥 ID 或 eKey')
    }
    keys.set(id.toLowerCase(), key.trim())
  }
  return keys
}

export function convertKgg(file: string, outputDir: string, keys: ReadonlyMap<string, string>): string {
  return writeAudio(file, outputDir, decodeKgg(file, keys))
}

export function decodeKgg(file: string, keys: ReadonlyMap<string, string>): DecodedAudio {
  const data = readFileSync(file)
  if (data.length < KEY_ID_OFFSET || !data.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('不是有效的 KGG 文件')
  }
  const version = data.readUInt32LE(20)
  if (version !== 5) {
    throw new Error(`不支持 KGG v${version}`)
  }
  const audioOffset = data.readUInt32LE(16)
  const keyIdEnd = KEY_ID_OFFSET + data.readUInt32LE(68)
  if (audioOffset >= data.length || keyIdEnd > audioOffset) {
    throw new Error('KGG 文件头长度无效')
  }
  const keyId = data.toString('latin1', KEY_ID_OFFSET, keyIdEnd).toLowerCase()
  if (!/^[a-f\d]{32}$/.test(keyId)) {
    throw new Error('KGG 文件的密钥 ID 无效')
  }
  const ekey = keys.get(keyId)
  if (!ekey) {
    throw new Error(`未找到 KGG eKey（${keyId}），请确认该歌曲已在本机酷狗下载，或选择对应的数据库`)
  }

  const audio = data.subarray(audioOffset)
  const key = decodeEkey(ekey)
  if (key.length <= 300) {
    applyMapCipher(audio, key)
  } else {
    applyRc4Cipher(audio, key)
  }
  const format = audioFormat(audio)
  if (!format) {
    throw new Error('无法识别解密后的音频格式，请核对 eKey')
  }
  return { audio, format }
}

function audioFormat(audio: Buffer): string | undefined {
  const header = audio.toString('latin1', 0, 4)
  if (header === 'fLaC') return 'flac'
  if (header === 'OggS') return 'ogg'
  if (header === 'RIFF' && audio.toString('latin1', 8, 12) === 'WAVE') return 'wav'
  if (audio.toString('latin1', 4, 8) === 'ftyp') return 'm4a'
  if (header.startsWith('ID3') || isMp3Frame(audio)) return 'mp3'
}

function isMp3Frame(audio: Buffer): boolean {
  return audio.length >= 4 &&
    audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0 &&
    (audio[1] & 0x18) !== 0x08 && (audio[1] & 0x06) !== 0 &&
    (audio[2] & 0xf0) !== 0xf0 && (audio[2] & 0x0c) !== 0x0c
}

// KGG v5 uses the QMC2 eKey envelope and payload ciphers.
function decodeEkey(ekey: string): Buffer {
  let wrapped = Buffer.from(ekey, 'base64')
  if (wrapped.subarray(0, ENC_V2_PREFIX.length).equals(ENC_V2_PREFIX)) {
    const outer = decryptTea(wrapped.subarray(ENC_V2_PREFIX.length), Buffer.from('386ZJY!@#*$%^&)('))
    const inner = decryptTea(outer, Buffer.from('**#!(#$%&^a1cZ,T'))
    wrapped = Buffer.from(inner.toString('ascii'), 'base64')
  }
  if (wrapped.length < 24) {
    throw new Error('KGG eKey 长度无效')
  }
  const seed = Buffer.from([0x69, 0x56, 0x46, 0x38, 0x2b, 0x20, 0x15, 0x0b])
  const teaKey = Buffer.alloc(16)
  for (let i = 0; i < seed.length; i++) {
    teaKey[i * 2] = seed[i]
    teaKey[i * 2 + 1] = wrapped[i]
  }
  return Buffer.concat([wrapped.subarray(0, 8), decryptTea(wrapped.subarray(8), teaKey)])
}

function decryptTea(cipher: Buffer, key: Buffer): Buffer {
  if (cipher.length < 16 || cipher.length % 8 !== 0) {
    throw new Error('KGG eKey 加密数据长度无效')
  }
  const words = [0, 4, 8, 12].map((offset) => key.readUInt32BE(offset))
  const plaintext = Buffer.alloc(cipher.length)
  let previousCipherHigh = 0
  let previousCipherLow = 0
  let previousBlockHigh = 0
  let previousBlockLow = 0

  for (let offset = 0; offset < cipher.length; offset += 8) {
    const high = cipher.readUInt32BE(offset)
    const low = cipher.readUInt32BE(offset + 4)
    let left = (high ^ previousBlockHigh) >>> 0
    let right = (low ^ previousBlockLow) >>> 0
    let sum = Math.imul(TEA_DELTA, 16) >>> 0
    for (let round = 0; round < 16; round++) {
      right = (right - (((left << 4) + words[2]) ^ (left + sum) ^ ((left >>> 5) + words[3]))) >>> 0
      left = (left - (((right << 4) + words[0]) ^ (right + sum) ^ ((right >>> 5) + words[1]))) >>> 0
      sum = (sum - TEA_DELTA) >>> 0
    }
    plaintext.writeUInt32BE((left ^ previousCipherHigh) >>> 0, offset)
    plaintext.writeUInt32BE((right ^ previousCipherLow) >>> 0, offset + 4)
    previousCipherHigh = high
    previousCipherLow = low
    previousBlockHigh = left
    previousBlockLow = right
  }

  const start = 3 + (plaintext[0] & 7)
  const end = plaintext.length - 7
  if (start > end || plaintext.subarray(end).some((byte) => byte !== 0)) {
    throw new Error('KGG eKey 校验失败')
  }
  return plaintext.subarray(start, end)
}

function applyMapCipher(audio: Buffer, key: Buffer): void {
  const boundary = 0x7fff
  const mask = Buffer.alloc(boundary + 1)
  for (let offset = 0; offset < mask.length; offset++) {
    const index = (offset * offset + 71214) % key.length
    const shift = (index + 4) & 7
    mask[offset] = (key[index] << shift) | (key[index] >>> shift)
  }
  for (let offset = 0; offset < audio.length; offset++) {
    audio[offset] ^= mask[offset <= boundary ? offset : offset % boundary]
  }
}

function applyRc4Cipher(audio: Buffer, key: Buffer): void {
  let hash = 1
  for (const byte of key) {
    if (byte === 0) continue
    const next = Math.imul(hash, byte) >>> 0
    if (next <= hash) break
    hash = next
  }
  const segmentKey = (id: number): number => {
    const seed = key[id % key.length]
    return seed === 0 ? 0 : Math.floor(hash / (seed * (id + 1)) * 100)
  }
  const firstEnd = Math.min(audio.length, 128)
  for (let offset = 0; offset < firstEnd; offset++) {
    audio[offset] ^= key[segmentKey(offset) % key.length]
  }

  // All segments reuse the same stream with a different starting offset.
  const segmentSize = 5120
  const stream = Buffer.alloc(segmentSize + key.length - 1)
  const box = Buffer.from(Array.from({ length: key.length }, (_, i) => i & 255))
  let j = 0
  for (let i = 0; i < box.length; i++) {
    j = (j + box[i] + key[i]) % box.length
    const value = box[i]
    box[i] = box[j]
    box[j] = value
  }
  let i = 0
  j = 0
  for (let offset = 0; offset < stream.length; offset++) {
    i = (i + 1) % box.length
    j = (j + box[i]) % box.length
    const value = box[i]
    box[i] = box[j]
    box[j] = value
    stream[offset] = box[(box[i] + box[j]) % box.length]
  }
  for (let offset = firstEnd; offset < audio.length;) {
    const segment = Math.floor(offset / segmentSize)
    const end = Math.min(audio.length, (segment + 1) * segmentSize)
    let streamIndex = segmentKey(segment) % key.length + offset % segmentSize
    while (offset < end) {
      audio[offset++] ^= stream[streamIndex++]
    }
  }
}
