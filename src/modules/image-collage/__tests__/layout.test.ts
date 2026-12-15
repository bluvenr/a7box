/**
 * Image Collage — layout geometry unit tests
 * Covers auto grid, ratio presets, template partitions & capacity,
 * clamping, and seamless stitch normalization.
 */
import { describe, it, expect } from 'vitest'
import { computeLayout, TEMPLATES, isTemplateUsable, getTemplate } from '../utils/layout'
import type { CollageImage, CollageSettings } from '../types'
import { DEFAULT_SETTINGS } from '../types'

// Layout only reads width/height — no real bitmaps needed
const img = (width: number, height: number) => ({ width, height } as CollageImage)
const imgs = (n: number, w = 800, h = 600) => Array.from({ length: n }, () => img(w, h))
const s = (over: Partial<CollageSettings>): CollageSettings => ({ ...DEFAULT_SETTINGS, ...over })

describe('computeLayout guards', () => {
  it('returns null for an empty list', () => {
    expect(computeLayout([], s({}))).toBeNull()
  })

  it('returns null when any image has invalid dimensions', () => {
    expect(computeLayout([img(800, 600), img(0, 100)], s({}))).toBeNull()
    expect(computeLayout([img(100, -5)], s({}))).toBeNull()
  })
})

describe('auto grid', () => {
  it('n=5 cols=3 produces 2 rows with square cells and an empty last slot', () => {
    const layout = computeLayout(imgs(5), s({ cols: 3, gap: 0, margin: 0, longEdge: 300 }))!
    expect(layout.canvasW).toBe(300)
    expect(layout.canvasH).toBe(200)
    expect(layout.usedCount).toBe(5)
    expect(layout.cells).toHaveLength(5) // empty slot shows background, no phantom cell
    expect(layout.cells[0]).toEqual({ x: 0, y: 0, w: 100, h: 100, imageIndex: 0 })
    expect(layout.cells[3]).toEqual({ x: 0, y: 100, w: 100, h: 100, imageIndex: 3 })
    expect(layout.cells[4]).toEqual({ x: 100, y: 100, w: 100, h: 100, imageIndex: 4 })
  })

  it('applies gap and margin as gutters between cells', () => {
    const layout = computeLayout(imgs(4), s({ cols: 2, gap: 20, margin: 10, longEdge: 1000 }))!
    expect(layout.canvasW).toBe(1000)
    // square cells: (1000 - 20 - 20) / 2 = 480
    expect(layout.cells[0]).toEqual({ x: 10, y: 10, w: 480, h: 480, imageIndex: 0 })
    expect(layout.cells[1].x).toBe(510) // 10 + 480 + 20
    expect(layout.cells[2].y).toBe(510)
    expect(layout.canvasH).toBe(1000)
  })

  it('clamps cols to 1–6 and longEdge to 256–16384', () => {
    const one = computeLayout(imgs(4), s({ cols: 0, longEdge: 10 }))!
    expect(one.canvasH).toBe(256) // 1 column × 4 rows → portrait, long edge is height
    expect(one.canvasW).toBeLessThan(one.canvasH)
    expect(one.cells[1].y).toBeGreaterThan(one.cells[0].y) // 1 column → stacked
    const six = computeLayout(imgs(12), s({ cols: 99, gap: 0, margin: 0 }))!
    expect(six.cells[5].x).toBeGreaterThan(six.cells[4].x)
    expect(six.cells[6].y).toBeGreaterThan(six.cells[0].y) // 7th wraps to row 2
    expect(six.cells[6].x).toBe(six.cells[0].x)
  })

  it('clamps gap and margin to 0–100', () => {
    const layout = computeLayout(imgs(2), s({ gap: 500, margin: -20, longEdge: 1000 }))!
    expect(layout.cells[0].x).toBe(0) // margin clamped to 0
    expect(layout.cells[1].x).toBe(layout.cells[0].x + layout.cells[0].w + 100)
  })

  it('keeps every cell inside the canvas under extreme spacing', () => {
    // 256px canvas + margin 100 + gap 100 + 6 cols would push cells to x=605
    const layout = computeLayout(imgs(6), s({ longEdge: 256, margin: 100, gap: 100, cols: 6 }))!
    for (const c of layout.cells) {
      expect(c.w).toBeGreaterThanOrEqual(1)
      expect(c.h).toBeGreaterThanOrEqual(1)
      expect(c.x + c.w).toBeLessThanOrEqual(layout.canvasW)
      expect(c.y + c.h).toBeLessThanOrEqual(layout.canvasH)
    }
  })

  it('keeps cells inside the canvas with a ratio preset and many rows', () => {
    const layout = computeLayout(imgs(30), s({ ratio: '16:9', longEdge: 256, margin: 100, gap: 100, cols: 6 }))!
    for (const c of layout.cells) {
      expect(c.x + c.w).toBeLessThanOrEqual(layout.canvasW)
      expect(c.y + c.h).toBeLessThanOrEqual(layout.canvasH)
    }
  })
})

describe('canvas ratio presets', () => {
  it('landscape ratio: long edge is width', () => {
    const layout = computeLayout(imgs(2), s({ ratio: '4:3', longEdge: 2048 }))!
    expect(layout.canvasW).toBe(2048)
    expect(layout.canvasH).toBe(1536)
  })

  it('portrait ratio: long edge is height', () => {
    const layout = computeLayout(imgs(2), s({ ratio: '9:16', longEdge: 2048 }))!
    expect(layout.canvasH).toBe(2048)
    expect(layout.canvasW).toBe(1152)
  })

  it('1:1 keeps a square canvas', () => {
    const layout = computeLayout(imgs(3), s({ ratio: '1:1', longEdge: 1200 }))!
    expect(layout.canvasW).toBe(1200)
    expect(layout.canvasH).toBe(1200)
  })
})

describe('classic templates', () => {
  it('every template partitions the unit content box exactly', () => {
    for (const tpl of TEMPLATES) {
      const area = tpl.rects.reduce((sum, [, , w, h]) => sum + w * h, 0)
      expect(area).toBeCloseTo(1, 10)
      expect(tpl.rects).toHaveLength(tpl.capacity)
      for (const [x, y, w, h] of tpl.rects) {
        expect(x).toBeGreaterThanOrEqual(0)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(x + w).toBeLessThanOrEqual(1 + 1e-9)
        expect(y + h).toBeLessThanOrEqual(1 + 1e-9)
      }
    }
  })

  it('4-grid splits a square canvas into quadrants', () => {
    const layout = computeLayout(imgs(4), s({ template: '4-grid', gap: 0, margin: 0, longEdge: 1000 }))!
    expect(layout.canvasW).toBe(1000)
    expect(layout.canvasH).toBe(1000)
    expect(layout.usedCount).toBe(4)
    expect(layout.cells[0]).toEqual({ x: 0, y: 0, w: 500, h: 500, imageIndex: 0 })
    expect(layout.cells[3]).toEqual({ x: 500, y: 500, w: 500, h: 500, imageIndex: 3 })
  })

  it('3-left gives the first image a 60% full-height feature cell', () => {
    const layout = computeLayout(imgs(3), s({ template: '3-left', gap: 0, margin: 0, longEdge: 1000 }))!
    expect(layout.cells[0]).toEqual({ x: 0, y: 0, w: 600, h: 1000, imageIndex: 0 })
    expect(layout.cells[1]).toEqual({ x: 600, y: 0, w: 400, h: 500, imageIndex: 1 })
    expect(layout.cells[2]).toEqual({ x: 600, y: 500, w: 400, h: 500, imageIndex: 2 })
  })

  it('template gutters inset every cell by gap/2', () => {
    const layout = computeLayout(imgs(2), s({ template: '2-cols', gap: 20, margin: 10, longEdge: 1000 }))!
    expect(layout.cells[0]).toEqual({ x: 20, y: 20, w: 470, h: 960, imageIndex: 0 })
    expect(layout.cells[1].x).toBe(510)
  })

  it('extra images beyond capacity are kept but unused', () => {
    const layout = computeLayout(imgs(6), s({ template: '4-grid' }))!
    expect(layout.cells).toHaveLength(4)
    expect(layout.usedCount).toBe(4)
  })

  it('falls back to auto grid when the template lacks images', () => {
    expect(isTemplateUsable('4-grid', 3)).toBe(false)
    expect(isTemplateUsable('4-grid', 4)).toBe(true)
    expect(isTemplateUsable('auto', 1)).toBe(true)
    const layout = computeLayout(imgs(2), s({ template: '4-grid', gap: 0, margin: 0, longEdge: 1000 }))!
    expect(layout.cells).toHaveLength(2)
    expect(layout.usedCount).toBe(2)
  })

  it('getTemplate resolves known ids and rejects unknown ones', () => {
    expect(getTemplate('2-rows')?.capacity).toBe(2)
    expect(getTemplate('nope' as never)).toBeNull()
  })

  it('template cells never overlap or escape under extreme gap', () => {
    const layout = computeLayout(imgs(4), s({ template: '4-cols', longEdge: 256, margin: 100, gap: 100 }))!
    for (const c of layout.cells) {
      expect(c.w).toBeGreaterThanOrEqual(1)
      expect(c.x + c.w).toBeLessThanOrEqual(layout.canvasW)
    }
    const sorted = [...layout.cells].sort((a, b) => a.x - b.x)
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].x).toBeGreaterThanOrEqual(sorted[i - 1].x + sorted[i - 1].w)
    }
  })
})

describe('seamless stitch', () => {
  const pair = [img(800, 600), img(400, 800)]

  it('vertical: normalizes to the smallest width without upscaling', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', direction: 'vertical' }))!
    expect(layout.canvasW).toBe(400)
    expect(layout.canvasH).toBe(1100) // 300 + 800, gap 0 margin 0 → truly seamless
    expect(layout.cells[0]).toEqual({ x: 0, y: 0, w: 400, h: 300, imageIndex: 0 })
    expect(layout.cells[1]).toEqual({ x: 0, y: 300, w: 400, h: 800, imageIndex: 1 })
    expect(layout.usedCount).toBe(2)
  })

  it('vertical: gap and margin extend the canvas', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', stitchGap: 10, stitchMargin: 5 }))!
    expect(layout.canvasW).toBe(410)
    expect(layout.canvasH).toBe(1120) // 5 + 300 + 10 + 800 + 5
    expect(layout.cells[0].y).toBe(5)
    expect(layout.cells[1].y).toBe(315)
  })

  it('horizontal: mirrors normalization to the smallest height', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', direction: 'horizontal' }))!
    expect(layout.canvasH).toBe(600)
    expect(layout.canvasW).toBe(1100) // 800 + 300
    expect(layout.cells[0]).toEqual({ x: 0, y: 0, w: 800, h: 600, imageIndex: 0 })
    expect(layout.cells[1]).toEqual({ x: 800, y: 0, w: 300, h: 600, imageIndex: 1 })
  })

  it('equal-width images keep full resolution (no scaling at all)', () => {
    const layout = computeLayout([img(500, 100), img(500, 200)], s({ mode: 'stitch' }))!
    expect(layout.canvasW).toBe(500)
    expect(layout.canvasH).toBe(300)
  })
})

describe('stitch output limit', () => {
  const pair = [img(800, 600), img(400, 800)] // base strip: 400 × 1100

  it('caps the long edge by shrinking the whole strip seamlessly', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', stitchLimit: true, longEdge: 550 }))!
    expect(layout.canvasW).toBe(200)
    expect(layout.canvasH).toBe(550)
    expect(layout.cells[0]).toEqual({ x: 0, y: 0, w: 200, h: 150, imageIndex: 0 })
    expect(layout.cells[1]).toEqual({ x: 0, y: 150, w: 200, h: 400, imageIndex: 1 })
  })

  it('never upscales when the cap exceeds the base size', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', stitchLimit: true, longEdge: 4096 }))!
    expect(layout.canvasW).toBe(400)
    expect(layout.canvasH).toBe(1100)
  })

  it('is opt-in: full resolution by default even with a small longEdge', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', stitchLimit: false, longEdge: 550 }))!
    expect(layout.canvasH).toBe(1100)
  })

  it('horizontal mirrors the cap', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', direction: 'horizontal', stitchLimit: true, longEdge: 550 }))!
    expect(layout.canvasW).toBe(550)
    expect(layout.canvasH).toBe(300)
    expect(layout.cells[0]).toEqual({ x: 0, y: 0, w: 400, h: 300, imageIndex: 0 })
    expect(layout.cells[1]).toEqual({ x: 400, y: 0, w: 150, h: 300, imageIndex: 1 })
  })

  it('scales gap and margin with the strip and keeps cells seamlessly tiled', () => {
    const layout = computeLayout(pair, s({ mode: 'stitch', stitchLimit: true, longEdge: 550, stitchGap: 10, stitchMargin: 5 }))!
    // base long edge 1120 → scale 550/1120; edge 196, gap 5, margin 2
    expect(layout.canvasW).toBe(200)
    expect(layout.cells[0]).toEqual({ x: 2, y: 2, w: 196, h: 147, imageIndex: 0 })
    expect(layout.cells[1].y).toBe(layout.cells[0].y + layout.cells[0].h + 5) // exact tiling, no rounding seam
    expect(layout.canvasH).toBe(layout.cells[1].y + layout.cells[1].h + 2)
  })

  it('never exceeds the cap even when per-cell rounding would drift', () => {
    // 3 × (100×333): per-cell rounding gives 3×167=501 > 500
    const layout = computeLayout(imgs(3, 100, 333), s({ mode: 'stitch', stitchLimit: true, longEdge: 500 }))!
    expect(layout.canvasH).toBe(500)
    expect(layout.cells[1].y).toBe(layout.cells[0].y + layout.cells[0].h) // still seamless
    expect(layout.cells[2].y).toBe(layout.cells[1].y + layout.cells[1].h)
  })

  it('caps long strips of many images without cumulative drift', () => {
    const layout = computeLayout(imgs(40, 100, 333), s({ mode: 'stitch', stitchLimit: true, longEdge: 2048 }))!
    expect(layout.canvasH).toBeLessThanOrEqual(2048)
    for (let i = 1; i < layout.cells.length; i++) {
      expect(layout.cells[i].y).toBe(layout.cells[i - 1].y + layout.cells[i - 1].h)
    }
  })
})