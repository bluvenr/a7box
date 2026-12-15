/**
 * Image Compress — resolveTargetSize unit tests
 */
import { describe, it, expect } from 'vitest'
import { resolveTargetSize, deltaBadge, mimeLabel, type ResizeSettings } from '../utils'

const base: ResizeSettings = {
  mode: 'max',
  maxW: 1920,
  maxH: 1920,
  exactW: 800,
  exactH: 600,
  aspectLock: true,
  percent: 50,
  allowUpscale: false,
}

const s = (over: Partial<ResizeSettings>): ResizeSettings => ({ ...base, ...over })

describe('resolveTargetSize', () => {
  it('returns null when mode is off', () => {
    expect(resolveTargetSize(4000, 3000, s({ mode: 'off' }))).toBeNull()
  })

  it('returns null for invalid source dimensions', () => {
    expect(resolveTargetSize(0, 100, s({}))).toBeNull()
    expect(resolveTargetSize(100, -1, s({}))).toBeNull()
  })

  it('max mode: fits a landscape image into the box by width', () => {
    expect(resolveTargetSize(4000, 2000, s({ maxW: 1920, maxH: 1080 }))).toEqual({ w: 1920, h: 960 })
  })

  it('max mode: fits a portrait image into the box by height', () => {
    expect(resolveTargetSize(2000, 4000, s({ maxW: 1920, maxH: 1080 }))).toEqual({ w: 540, h: 1080 })
  })

  it('max mode: 0 means unlimited for that dimension', () => {
    expect(resolveTargetSize(4000, 2000, s({ maxW: 0, maxH: 1000 }))).toEqual({ w: 2000, h: 1000 })
    expect(resolveTargetSize(4000, 2000, s({ maxW: 1000, maxH: 0 }))).toEqual({ w: 1000, h: 500 })
  })

  it('max mode: returns null when the image already fits', () => {
    expect(resolveTargetSize(800, 600, s({ maxW: 1920, maxH: 1920 }))).toBeNull()
  })

  it('max mode: default 1920x1920 equals the legacy longest-edge constraint', () => {
    expect(resolveTargetSize(3840, 2160, s({}))).toEqual({ w: 1920, h: 1080 })
    expect(resolveTargetSize(2160, 3840, s({}))).toEqual({ w: 1080, h: 1920 })
  })

  it('max mode without aspect lock caps each dimension independently', () => {
    expect(resolveTargetSize(4000, 2000, s({ maxW: 1920, maxH: 1080, aspectLock: false })))
      .toEqual({ w: 1920, h: 1080 })
  })

  it('max mode without aspect lock: 0 leaves that dimension untouched', () => {
    expect(resolveTargetSize(4000, 2000, s({ maxW: 0, maxH: 1000, aspectLock: false })))
      .toEqual({ w: 4000, h: 1000 })
    expect(resolveTargetSize(4000, 2000, s({ maxW: 1000, maxH: 0, aspectLock: false })))
      .toEqual({ w: 1000, h: 2000 })
  })

  it('max mode without aspect lock respects the upscale clamp', () => {
    expect(resolveTargetSize(400, 300, s({ maxW: 1920, maxH: 1080, aspectLock: false }))).toBeNull()
    expect(resolveTargetSize(400, 300, s({ maxW: 1920, maxH: 1080, aspectLock: false, allowUpscale: true })))
      .toEqual({ w: 1920, h: 1080 })
  })

  it('exact mode with aspect lock derives height per image', () => {
    expect(resolveTargetSize(4000, 3000, s({ mode: 'exact', exactW: 800 }))).toEqual({ w: 800, h: 600 })
    expect(resolveTargetSize(4000, 2000, s({ mode: 'exact', exactW: 800 }))).toEqual({ w: 800, h: 400 })
  })

  it('exact mode without aspect lock forces the given size (stretch)', () => {
    expect(resolveTargetSize(4000, 3000, s({ mode: 'exact', exactW: 800, exactH: 600, aspectLock: false })))
      .toEqual({ w: 800, h: 600 })
  })

  it('exact mode: invalid width returns null', () => {
    expect(resolveTargetSize(1000, 1000, s({ mode: 'exact', exactW: 0 }))).toBeNull()
    expect(resolveTargetSize(1000, 1000, s({ mode: 'exact', exactW: 800, exactH: 0, aspectLock: false }))).toBeNull()
  })

  it('percent mode scales both dimensions', () => {
    expect(resolveTargetSize(1000, 500, s({ mode: 'percent', percent: 50 }))).toEqual({ w: 500, h: 250 })
    expect(resolveTargetSize(999, 999, s({ mode: 'percent', percent: 25 }))).toEqual({ w: 250, h: 250 })
  })

  it('upscale is clamped by default in all modes', () => {
    expect(resolveTargetSize(400, 300, s({ maxW: 1920, maxH: 1920 }))).toBeNull()
    expect(resolveTargetSize(400, 300, s({ mode: 'exact', exactW: 800 }))).toBeNull()
    expect(resolveTargetSize(400, 300, s({ mode: 'percent', percent: 200 }))).toBeNull()
  })

  it('allowUpscale enables enlarging', () => {
    expect(resolveTargetSize(400, 300, s({ mode: 'exact', exactW: 800, allowUpscale: true }))).toEqual({ w: 800, h: 600 })
    expect(resolveTargetSize(400, 300, s({ mode: 'percent', percent: 200, allowUpscale: true }))).toEqual({ w: 800, h: 600 })
    expect(resolveTargetSize(400, 300, s({ mode: 'exact', exactW: 800, exactH: 100, aspectLock: false, allowUpscale: true })))
      .toEqual({ w: 800, h: 100 })
  })

  it('never produces zero-pixel dimensions', () => {
    expect(resolveTargetSize(1000, 10, s({ mode: 'percent', percent: 1 }))).toEqual({ w: 10, h: 1 })
  })
})

describe('deltaBadge', () => {
  it('renders a minus sign when the output shrank', () => {
    expect(deltaBadge(1000, 400)).toEqual({ text: '-60.0%', saved: true })
  })

  it('renders a plus sign (no double negative) when the output grew', () => {
    expect(deltaBadge(1000, 1500)).toEqual({ text: '+50.0%', saved: false })
  })

  it('handles zero original size safely', () => {
    expect(deltaBadge(0, 100)).toEqual({ text: '-0.0%', saved: true })
  })
})

describe('mimeLabel', () => {
  it('maps known image MIME types to short labels', () => {
    expect(mimeLabel('image/jpeg')).toBe('JPEG')
    expect(mimeLabel('image/png')).toBe('PNG')
    expect(mimeLabel('image/webp')).toBe('WebP')
  })

  it('falls back to an uppercased subtype for unknown types', () => {
    expect(mimeLabel('image/avif')).toBe('AVIF')
  })
})