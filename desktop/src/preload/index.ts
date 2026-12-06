import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ConversionApi } from '../shared/conversion'

const ncm: ConversionApi = {
  getOutputDir: (): Promise<string> => ipcRenderer.invoke('output-dir:get'),
  setOutputDir: (outputDir: string): Promise<void> => ipcRenderer.invoke('output-dir:set', outputDir),
  pickFiles: (format) => ipcRenderer.invoke('files:pick', format),
  pickFolder: (format) => ipcRenderer.invoke('folder:pick', format),
  pickOutputDir: (): Promise<string> => ipcRenderer.invoke('output:pick'),
  pickKggKeys: () => ipcRenderer.invoke('kgg:pick-keys'),
  collect: (paths, format) => ipcRenderer.invoke('paths:collect', paths, format),
  convert: (files, outputDir, format, outputFormat, keyFile) =>
    ipcRenderer.invoke('convert', files, outputDir, format, outputFormat, keyFile),
  onStatus: (listener) => {
    const channel = 'convert-status'
    const handler = (_event: Electron.IpcRendererEvent, status: Parameters<typeof listener>[0]): void => {
      listener(status)
    }
    ipcRenderer.on(channel, handler)
    return () => ipcRenderer.removeListener(channel, handler)
  },
  pathForFile: (file: File): string => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('ncm', ncm)
