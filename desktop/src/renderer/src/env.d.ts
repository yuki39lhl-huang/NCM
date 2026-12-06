import type { ConversionApi } from '../../shared/conversion'

declare global {
  interface Window {
    ncm: ConversionApi
  }
}
