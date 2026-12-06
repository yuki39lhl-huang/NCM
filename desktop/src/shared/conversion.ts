export type InputFormat = 'ncm' | 'kgg'
export type OutputFormat = 'mp3' | 'original'

export interface ConvertStatus {
  path: string
  status: string
  output?: string
}

export interface ConversionApi {
  getOutputDir: () => Promise<string>
  setOutputDir: (outputDir: string) => Promise<void>
  pickFiles: (format: InputFormat) => Promise<string[]>
  pickFolder: (format: InputFormat) => Promise<string[]>
  pickOutputDir: () => Promise<string>
  pickKggKeys: () => Promise<string>
  collect: (paths: string[], format: InputFormat) => Promise<string[]>
  convert: (files: string[], outputDir: string, format: InputFormat, outputFormat: OutputFormat, keyFile?: string) => Promise<void>
  onStatus: (listener: (status: ConvertStatus) => void) => () => void
  pathForFile: (file: File) => string
}
