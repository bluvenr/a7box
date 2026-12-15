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
    // Only a plugin loading failure falls back to browser download; once the
    // native path is available, save/write errors must surface as failures
    // instead of silently reporting success through an unreliable blob download.
    let plugins: {
      save: (typeof import('@tauri-apps/plugin-dialog'))['save']
      writeFile: (typeof import('@tauri-apps/plugin-fs'))['writeFile']
    } | null = null
    try {
      const [{ save }, { writeFile }] = await Promise.all([
        import('@tauri-apps/plugin-dialog'),
        import('@tauri-apps/plugin-fs'),
      ])
      plugins = { save, writeFile }
    } catch { /* plugins unavailable — fall through */ }

    if (plugins) {
      const filePath = await plugins.save({ defaultPath: filename })
      if (!filePath) return // user cancelled the save dialog
      const data = new Uint8Array(await blob.arrayBuffer())
      await plugins.writeFile(filePath, data)
      toast(t('modules.imageCollage.ui.toastSaved', { defaultValue: 'Saved successfully' }))
      return
    }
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