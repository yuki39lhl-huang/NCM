import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'
import ffmpeg from '@ffmpeg-installer/ffmpeg'
import type { OutputFormat } from '../shared/conversion'

export interface DecodedAudio {
  audio: Buffer
  format: string
}

export function writeAudio(file: string, outputDir: string, decoded: DecodedAudio): string {
  mkdirSync(outputDir, { recursive: true })
  const output = join(outputDir, `${basename(file, extname(file))}.${decoded.format}`)
  writeFileSync(output, decoded.audio)
  return output
}

export async function exportAudio(
  file: string, outputDir: string, decoded: DecodedAudio, format: OutputFormat
): Promise<string> {
  if (format === 'original' || decoded.format === 'mp3') {
    return writeAudio(file, outputDir, decoded)
  }
  mkdirSync(outputDir, { recursive: true })
  const workDir = mkdtempSync(join(outputDir, '.ncm-tools-'))
  const source = join(workDir, `source.${decoded.format}`)
  const target = join(workDir, 'encoded.mp3')
  const output = join(outputDir, `${basename(file, extname(file))}.mp3`)
  try {
    writeFileSync(source, decoded.audio)
    const executable = ffmpeg.path.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2')
    try {
      await promisify(execFile)(executable, [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', source,
        '-map', '0:a:0', '-c:a', 'libmp3lame', '-q:a', '0', target
      ], { windowsHide: true })
    } catch {
      throw new Error('MP3 转码失败，请检查音频文件或选择保留原格式')
    }
    renameSync(target, output)
    return output
  } finally {
    if (existsSync(target)) unlinkSync(target)
    if (existsSync(source)) unlinkSync(source)
    rmdirSync(workDir)
  }
}
