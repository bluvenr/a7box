/**
 * Image Collage — Export utility
 * Tauri save dialog with browser download fallback (watermark module pattern).
 */

import type { CollageImage, CollageSettings } from '../types'
import type { CollageLayout } from './layout'
import { renderToBlob, buildFilename } from './renderCollage'
import { isTauri } from '../../../shared/utils'

export async function exportCollage(
  images: CollageImage[],
  settings: CollageSettings,
  layout: CollageLayout,
  toast: (msg: string) => void,
  t: (key: string, opts?: Record<string, unknown>) => string,
): Promise<void> {
  const blob = await renderToBlob(images, settings, layout)
  const filename = buildFilename(layout, settings)

  if (isTauri()) {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const { writeFile } = await import('@tauri-apps/plugin-fs')
      const filePath = await save({ defaultPath: filename })
      if (filePath) {
        const data = new Uint8Array(await blob.arrayBuffer())
        await writeFile(filePath, data)
        toast(t('modules.imageCollage.ui.toastSaved', { defaultValue: 'Saved successfully' }))
      }
      return
    } catch { /* fallback to browser download */ }
  }

  // Browser fallback
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
  toast(t('modules.imageCollage.ui.toastExported', { defaultValue: 'Collage exported' }))
}