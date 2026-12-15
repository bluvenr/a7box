/**
 * Image Collage — Pure layout geometry engine
 * All coordinates are in export pixels; the preview renders the same
 * geometry at a reduced scale so preview and export always agree.
 */

import type { CollageImage, CollageSettings, GridRatio, TemplateId } from '../types'

export interface Cell {
  x: number
  y: number
  w: number
  h: number
  imageIndex: number
}

export interface CollageLayout {
  canvasW: number
  canvasH: number
  cells: Cell[]
  /** How many images (in order) actually land on the canvas */
  usedCount: number
}

/** Normalized [x, y, w, h] partitions of the content box, in cell order */
export const TEMPLATES: { id: TemplateId; capacity: number; rects: [number, number, number, number][] }[] = [
  { id: '2-cols', capacity: 2, rects: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] },
  { id: '2-rows', capacity: 2, rects: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
  { id: '3-left', capacity: 3, rects: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 0.5], [0.6, 0.5, 0.4, 0.5]] },
  { id: '3-top', capacity: 3, rects: [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { id: '3-cols', capacity: 3, rects: [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]] },
  { id: '4-grid', capacity: 4, rects: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { id: '4-left', capacity: 4, rects: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 1 / 3], [0.6, 1 / 3, 0.4, 1 / 3], [0.6, 2 / 3, 0.4, 1 / 3]] },
  { id: '4-top', capacity: 4, rects: [[0, 0, 1, 0.5], [0, 0.5, 1 / 3, 0.5], [1 / 3, 0.5, 1 / 3, 0.5], [2 / 3, 0.5, 1 / 3, 0.5]] },
  { id: '4-cols', capacity: 4, rects: [[0, 0, 0.25, 1], [0.25, 0, 0.25, 1], [0.5, 0, 0.25, 1], [0.75, 0, 0.25, 1]] },
]

export const RATIO_VALUES: Record<Exclude<GridRatio, 'auto'>, number> = {
  '1:1': 1,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
}

export function getTemplate(id: TemplateId) {
  return TEMPLATES.find((t) => t.id === id) ?? null
}

/** A template is usable when there are enough images to fill its slots */
export function isTemplateUsable(id: TemplateId, imageCount: number): boolean {
  const tpl = getTemplate(id)
  return tpl ? imageCount >= tpl.capacity : true
}

const clampInt = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)))

/** Grid mode: auto column grid or a classic template, with ratio presets */
function computeGridLayout(images: CollageImage[], s: CollageSettings): CollageLayout {
  const n = images.length
  const tpl = s.template !== 'auto' ? getTemplate(s.template) : null
  const usable = tpl && n >= tpl.capacity

  const cols = usable ? 0 : clampInt(s.cols, 1, 6)
  const rows = usable ? 0 : Math.ceil(n / cols)
  const usedCount = usable ? tpl!.capacity : n

  const gap = clampInt(s.gap, 0, 100)
  const margin = clampInt(s.margin, 0, 100)
  const L = clampInt(s.longEdge, 256, 16384)

  // Canvas dimensions from the ratio preset (auto = square cells)
  let canvasW: number
  let canvasH: number
  if (s.ratio === 'auto') {
    const c = usable ? 1 : cols
    const r = usable ? 1 : rows
    // Templates define their own shape; auto ratio falls back to a square canvas
    if (usable) {
      canvasW = L
      canvasH = L
    } else if (c >= r) {
      const cell = Math.max(1, (L - 2 * margin - (c - 1) * gap) / c)
      canvasW = L
      canvasH = Math.round(r * cell + (r - 1) * gap + 2 * margin)
    } else {
      const cell = Math.max(1, (L - 2 * margin - (r - 1) * gap) / r)
      canvasH = L
      canvasW = Math.round(c * cell + (c - 1) * gap + 2 * margin)
    }
  } else {
    const ratio = RATIO_VALUES[s.ratio]
    if (ratio >= 1) {
      canvasW = L
      canvasH = Math.max(1, Math.round(L / ratio))
    } else {
      canvasH = L
      canvasW = Math.max(1, Math.round(L * ratio))
    }
  }

  const x0 = margin
  const y0 = margin
  const cw = Math.max(1, canvasW - 2 * margin)
  const ch = Math.max(1, canvasH - 2 * margin)

  const cells: Cell[] = []
  if (usable) {
    // Normalized partition, then inset every cell by gap/2 for uniform gutters
    const half = gap / 2
    tpl!.rects.forEach(([rx, ry, rw, rh], i) => {
      cells.push({
        x: Math.round(x0 + rx * cw + half),
        y: Math.round(y0 + ry * ch + half),
        w: Math.max(1, Math.round(rw * cw - gap)),
        h: Math.max(1, Math.round(rh * ch - gap)),
        imageIndex: i,
      })
    })
  } else {
    const cellW = Math.max(1, (cw - (cols - 1) * gap) / cols)
    const cellH = Math.max(1, (ch - (rows - 1) * gap) / rows)
    for (let i = 0; i < n; i++) {
      const col = i % cols
      const row = Math.floor(i / cols)
      cells.push({
        x: Math.round(x0 + col * (cellW + gap)),
        y: Math.round(y0 + row * (cellH + gap)),
        w: Math.round(cellW),
        h: Math.round(cellH),
        imageIndex: i,
      })
    }
  }

  return { canvasW, canvasH, cells, usedCount }
}

/** Stitch mode: seamless vertical/horizontal strip, normalized to the min edge */
function computeStitchLayout(images: CollageImage[], s: CollageSettings): CollageLayout {
  const n = images.length
  const gap0 = clampInt(s.stitchGap, 0, 100)
  const margin0 = clampInt(s.stitchMargin, 0, 100)
  const vertical = s.direction === 'vertical'

  // Scale every image to the smallest edge — never upscale, keep quality
  const baseEdge = vertical
    ? Math.min(...images.map((i) => i.width))
    : Math.min(...images.map((i) => i.height))
  const baseSizes = images.map((img) =>
    vertical
      ? Math.max(1, Math.round(img.height * (baseEdge / img.width)))
      : Math.max(1, Math.round(img.width * (baseEdge / img.height))))
  const baseLong = Math.max(
    baseEdge + 2 * margin0,
    baseSizes.reduce((a, b) => a + b, 0) + (n - 1) * gap0 + 2 * margin0,
  )

  // Optional output cap: shrink the whole strip to fit longEdge, never enlarge
  const scale = s.stitchLimit ? Math.min(1, clampInt(s.longEdge, 256, 16384) / baseLong) : 1
  const edge = Math.max(1, Math.round(baseEdge * scale))
  const gap = Math.round(gap0 * scale)
  const margin = Math.round(margin0 * scale)

  // Accumulate rounded lengths so cells tile exactly — no seams from rounding
  const cells: Cell[] = []
  let pos = margin
  for (let i = 0; i < n; i++) {
    const len = Math.max(1, Math.round(vertical
      ? images[i].height * (edge / images[i].width)
      : images[i].width * (edge / images[i].height)))
    cells.push(vertical
      ? { x: margin, y: pos, w: edge, h: len, imageIndex: i }
      : { x: pos, y: margin, w: len, h: edge, imageIndex: i })
    pos += len + gap
  }
  const total = pos - gap + margin
  return vertical
    ? { canvasW: edge + 2 * margin, canvasH: total, cells, usedCount: n }
    : { canvasW: total, canvasH: edge + 2 * margin, cells, usedCount: n }
}

/** Single entry point — returns null when there is nothing to lay out */
export function computeLayout(images: CollageImage[], settings: CollageSettings): CollageLayout | null {
  if (images.length === 0) return null
  if (images.some((i) => i.width <= 0 || i.height <= 0)) return null
  return settings.mode === 'grid'
    ? computeGridLayout(images, settings)
    : computeStitchLayout(images, settings)
}