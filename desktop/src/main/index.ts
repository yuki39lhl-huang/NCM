import { app, BrowserWindow, dialog, ipcMain, nativeImage, type NativeImage } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'fs'
import { extname, join } from 'path'
import type { InputFormat, OutputFormat } from '../shared/conversion'
import { exportAudio } from './audio-output'
import { decodeKgg, readKggKeys } from './kgg'
import { findKggDatabases, readKggDatabase } from './kgg-database'
import { decodeNcm } from './ncm'

const iconFile = 'maid in 彦斋.png'

function windowIcon(): NativeImage | undefined {
  const candidates = [
    join(app.getAppPath(), 'icon', iconFile),
    join(__dirname, '../../icon', iconFile)
  ]
  const iconPath = candidates.find((candidate) => existsSync(candidate))
  if (!iconPath) {
    return undefined
  }
  const image = nativeImage.createFromPath(iconPath)
  return image.isEmpty() ? undefined : image
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function readOutputDir(): string {
  try {
    const raw = readFileSync(settingsFile(), 'utf8')
    const parsed = JSON.parse(raw) as { outputDir?: string }
    return parsed.outputDir ?? ''
  } catch {
    return ''
  }
}

function writeOutputDir(outputDir: string): void {
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(settingsFile(), JSON.stringify({ outputDir }), 'utf8')
}

function inputFormat(format: InputFormat): InputFormat {
  if (format !== 'ncm' && format !== 'kgg') {
    throw new Error('不支持的输入格式')
  }
  return format
}

function collectFiles(paths: string[], format: InputFormat): string[] {
  const found: string[] = []
  const visit = (target: string): void => {
    if (!existsSync(target)) {
      return
    }
    const info = statSync(target)
    if (info.isDirectory()) {
      for (const name of readdirSync(target)) {
        visit(join(target, name))
      }
      return
    }
    if (info.isFile() && extname(target).toLowerCase() === `.${format}`) {
      found.push(target)
    }
  }
  for (const target of paths) {
    visit(target)
  }
  return found
}

function loadKggKeys(files: string[], keyFile?: string): Map<string, string> {
  const keys = new Map<string, string>()
  for (const path of findKggDatabases(files)) {
    try {
      for (const [id, key] of readKggDatabase(path)) {
        if (!keys.has(id)) keys.set(id, key)
      }
    } catch {
      // Another database or the explicit key source may contain the needed entry.
    }
  }
  if (keyFile) {
    const manualKeys = extname(keyFile).toLowerCase() === '.json'
      ? readKggKeys(keyFile)
      : readKggDatabase(keyFile)
    for (const [id, key] of manualKeys) keys.set(id, key)
  }
  return keys
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 920,
    height: 680,
    minWidth: 760,
    minHeight: 560,
    title: 'maid in 彦斋',
    backgroundColor: '#1A1A1A',
    autoHideMenuBar: true,
    icon: windowIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.yukimomo.ncm-client')
}

app.whenReady().then(() => {
  ipcMain.handle('output-dir:get', () => readOutputDir())
  ipcMain.handle('output-dir:set', (_event, outputDir: string) => {
    writeOutputDir(outputDir)
  })
  ipcMain.handle('files:pick', async (_event, format: InputFormat = 'ncm') => {
    const extension = inputFormat(format)
    const name = extension.toUpperCase()
    const result = await dialog.showOpenDialog({
      title: `添加 ${name} 文件`,
      filters: [{ name: `${name} 文件`, extensions: [extension] }],
      properties: ['openFile', 'multiSelections']
    })
    return result.canceled ? [] : result.filePaths
  })
  ipcMain.handle('folder:pick', async (_event, format: InputFormat = 'ncm') => {
    const extension = inputFormat(format)
    const result = await dialog.showOpenDialog({
      title: '添加文件夹',
      properties: ['openDirectory']
    })
    return result.canceled ? [] : collectFiles(result.filePaths, extension)
  })
  ipcMain.handle('kgg:pick-keys', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择酷狗数据库或 KGG 密钥表',
      filters: [{ name: '酷狗数据库或密钥表', extensions: ['db', 'json'] }],
      properties: ['openFile']
    })
    return result.canceled ? '' : (result.filePaths[0] ?? '')
  })
  ipcMain.handle('output:pick', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择输出目录',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return ''
    }
    writeOutputDir(result.filePaths[0])
    return result.filePaths[0]
  })
  ipcMain.handle('paths:collect', (_event, paths: string[], format: InputFormat = 'ncm') =>
    collectFiles(paths, inputFormat(format))
  )
  ipcMain.handle('convert', async (
    event, files: string[], outputDir: string, format: InputFormat = 'ncm',
    outputFormat: OutputFormat = 'mp3', keyFile?: string
  ) => {
    const extension = inputFormat(format)
    if (outputFormat !== 'mp3' && outputFormat !== 'original') {
      throw new Error('不支持的输出格式')
    }
    const keys = extension === 'kgg' ? loadKggKeys(files, keyFile) : new Map<string, string>()
    writeOutputDir(outputDir)
    for (const file of files) {
      event.sender.send('convert-status', { path: file, status: '转换中' })
      try {
        if (extname(file).toLowerCase() !== `.${extension}`) {
          throw new Error(`请选择 .${extension} 文件`)
        }
        const decoded = extension === 'ncm' ? decodeNcm(file) : decodeKgg(file, keys)
        const output = await exportAudio(file, outputDir, decoded, outputFormat)
        event.sender.send('convert-status', { path: file, status: '完成', output })
      } catch (error) {
        const message = error instanceof Error && error.message ? error.message : '转换失败'
        event.sender.send('convert-status', { path: file, status: `失败：${message}` })
      }
    }
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
