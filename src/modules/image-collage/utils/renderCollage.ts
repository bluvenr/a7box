/**
 * Image Collage — Canvas renderer
 * Preview and export share the exact same geometry; only the scale differs.
 */

import type { CollageImage, CollageSettings } from '../types'
import type { CollageLayout } from './layout'
import { FORMAT_OPTIONS } from '../types'

/** Draw the collage onto a canvas at the given scale (1 = export resolution) */
export function renderCollage(
  images: CollageImage[],
  settings: CollageSettings,
  layout: CollageLayout,
  scale = 1,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(layout.canvasW * scale))
  canvas.height = Math.max(1, Math.round(layout.canvasH * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  ctx.scale(scale, scale)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  // Background — JPEG/WebP-to-JPEG have no alpha, so transparency falls back to bg
  const opaque = !settings.transparent || settings.format === 'jpeg'
  if (opaque) {
    ctx.fillStyle = settings.bg
    ctx.fillRect(0, 0, layout.canvasW, layout.canvasH)
  }

  for (const cell of layout.cells) {
    const img = images[cell.imageIndex]
    if (!img) continue
    // Stitch strips stay seamless — corner rounding only applies to grid cells
    const radius = settings.mode === 'stitch' ? 0 : settings.radius
    const r = Math.max(0, Math.min(radius, cell.w / 2, cell.h / 2))

    ctx.save()
    ctx.beginPath()
    if (r > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(cell.x, cell.y, cell.w, cell.h, r)
    } else {
      ctx.rect(cell.x, cell.y, cell.w, cell.h)
    }
    ctx.clip()

    // cover = fill & crop, contain = fit whole image with letterboxing
    const factor = settings.fit === 'cover'
      ? Math.max(cell.w / img.width, cell.h / img.height)
      : Math.min(cell.w / img.width, cell.h / img.height)
    const dw = img.width * factor
    const dh = img.height * factor
    ctx.drawImage(img.bitmap, cell.x + (cell.w - dw) / 2, cell.y + (cell.h - dh) / 2, dw, dh)
    ctx.restore()
  }

  return canvas
}

/** Render at full export resolution and encode to a blob */
export function renderToBlob(
  images: CollageImage[],
  settings: CollageSettings,
  layout: CollageLayout,
): Promise<Blob> {
  const canvas = renderCollage(images, settings, layout, 1)
  const opt = FORMAT_OPTIONS.find((f) => f.value === settings.format) ?? FORMAT_OPTIONS[0]
  const quality = settings.format === 'png' ? undefined : settings.quality / 100
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode collage'))),
      opt.mime,
      quality,
    )
  })
}

export function getOutputExt(settings: CollageSettings): string {
  return (FORMAT_OPTIONS.find((f) => f.value === settings.format) ?? FORMAT_OPTIONS[0]).ext
}

/** collage_{W}x{H}.{ext} — dimensions make the output self-describing */
export function buildFilename(layout: CollageLayout, settings: CollageSettings): string {
  return `collage_${layout.canvasW}x${layout.canvasH}.${getOutputExt(settings)}`
}