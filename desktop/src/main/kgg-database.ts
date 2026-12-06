import { createDecipheriv, createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const DATABASE_NAME = 'KGMusicV3.db'
const SQLITE_HEADER = Buffer.from('SQLite format 3\0')
const KUGOU_DATABASE_KEY = Buffer.from('1d613145b247bf7f3d189672144fe4bf', 'hex')

export function findKggDatabases(files: string[]): string[] {
  const candidates = new Set<string>()
  for (const file of files) {
    const folder = dirname(file)
    candidates.add(join(folder, DATABASE_NAME))
    candidates.add(join(dirname(folder), DATABASE_NAME))
  }
  for (const base of [process.env.APPDATA, process.env.LOCALAPPDATA, process.env.ProgramData]) {
    if (!base) continue
    for (const name of ['KuGou8', 'KuGou', 'KuGouMusic']) {
      candidates.add(join(base, name, DATABASE_NAME))
    }
  }
  return [...candidates].filter((path) => existsSync(path))
}

export function readKggDatabase(path: string): ReadonlyMap<string, string> {
  const data = readFileSync(path)
  if (data.subarray(0, 16).equals(SQLITE_HEADER)) {
    return queryKeys(path)
  }
  const decrypted = decryptDatabase(data)
  const temporary = mkdtempSync(join(tmpdir(), 'kgg-db-'))
  const copy = join(temporary, DATABASE_NAME)
  try {
    writeFileSync(copy, decrypted, { flag: 'wx', mode: 0o600 })
    return queryKeys(copy)
  } finally {
    if (existsSync(copy)) unlinkSync(copy)
    rmdirSync(temporary)
  }
}

function queryKeys(path: string): ReadonlyMap<string, string> {
  const database = new DatabaseSync(path, { readOnly: true })
  try {
    const keys = new Map<string, string>()
    const tables = new Set(database.prepare(
      "SELECT lower(name) AS name FROM sqlite_schema WHERE type = 'table'"
    ).all().map(({ name }) => name))
    // Match the local tool: downloads supply missing keys and shared files take precedence.
    const sources = [
      { table: 'downloaditem', query: 'SELECT EnHash AS id, EnKey AS ekey FROM DownloadItem' },
      { table: 'sharefileitems', query: 'SELECT EncryptionKeyId AS id, EncryptionKey AS ekey FROM ShareFileItems' }
    ]
    for (const { table, query } of sources) {
      if (!tables.has(table)) continue
      for (const { id, ekey } of database.prepare(query).iterate()) {
        const value = ekey instanceof Uint8Array ? Buffer.from(ekey).toString('ascii') : ekey
        if (typeof id === 'string' && /^[a-f\d]{32}$/i.test(id) && id !== '0'.repeat(32) &&
            typeof value === 'string' && value.trim()) {
          keys.set(id.toLowerCase(), value.trim())
        }
      }
    }
    return keys
  } finally {
    database.close()
  }
}

// Kugou's encrypted SQLite layout keeps bytes 16–23 of the first page in plaintext.
function decryptDatabase(data: Buffer): Buffer {
  const pageSize = data.length >= 24 ? data.readUInt16BE(16) : 0
  if (pageSize !== 1024 || data.length % pageSize !== 0 || data.readUInt32LE(20) !== 0x20204000) {
    throw new Error('不支持此酷狗数据库格式')
  }
  const header = Buffer.from(data.subarray(16, 24))
  data.copy(data, 16, 8, 16)
  for (let offset = 0; offset < data.length; offset += pageSize) {
    const page = offset / pageSize + 1
    const keyInput = Buffer.alloc(24)
    KUGOU_DATABASE_KEY.copy(keyInput)
    keyInput.writeUInt32LE(page, 16)
    keyInput.writeUInt32LE(0x546c4173, 20)
    const ivInput = Buffer.alloc(16)
    let state = page + 1
    for (let i = 0; i < ivInput.length; i += 4) {
      state = (0x9ef4 * state - Math.floor(state / 0xce26) * 0x7fffff07) >>> 0
      if (state >= 0x80000000) state = (state + 0x7fffff07) >>> 0
      ivInput.writeUInt32LE(state, i)
    }
    const key = createHash('md5').update(keyInput).digest()
    const iv = createHash('md5').update(ivInput).digest()
    const cipher = createDecipheriv('aes-128-cbc', key, iv)
    cipher.setAutoPadding(false)
    const start = offset === 0 ? 16 : offset
    cipher.update(data.subarray(start, offset + pageSize)).copy(data, start)
    cipher.final()
    if (offset === 0 && !data.subarray(16, 24).equals(header)) {
      throw new Error('酷狗数据库解密校验失败')
    }
  }
  SQLITE_HEADER.copy(data)
  return data
}
