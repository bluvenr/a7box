/**
 * Image Collage Module — Type definitions
 */

export type CollageMode = 'grid' | 'stitch'
export type GridRatio = 'auto' | '1:1' | '4:3' | '3:4' | '16:9' | '9:16'
export type FitMode = 'cover' | 'contain'
export type StitchDirection = 'vertical' | 'horizontal'
export type CollageFormat = 'png' | 'jpeg' | 'webp'

/** 'auto' = column-count grid; the rest are classic fixed-capacity templates */
export type TemplateId =
  | 'auto'
  | '2-cols' | '2-rows'
  | '3-left' | '3-top' | '3-cols'
  | '4-grid' | '4-left' | '4-top' | '4-cols'

export interface CollageImage {
  id: string
  file: File
  url: string
  bitmap: ImageBitmap
  width: number
  height: number
}

export interface CollageSettings {
  mode: CollageMode
  // Grid layout
  template: TemplateId
  cols: number
  ratio: GridRatio
  longEdge: number
  // Grid spacing (export pixels)
  gap: number
  margin: number
  radius: number
  fit: FitMode
  // Stitch layout
  direction: StitchDirection
  stitchGap: number
  stitchMargin: number
  /** Optional output cap: shrink the strip to longEdge, never upscale */
  stitchLimit: boolean
  // Shared style
  bg: string
  transparent: boolean
  // Export
  format: CollageFormat
  quality: number
}

export const DEFAULT_SETTINGS: CollageSettings = {
  mode: 'grid',
  template: 'auto',
  cols: 2,
  ratio: 'auto',
  longEdge: 2048,
  gap: 16,
  margin: 16,
  radius: 0,
  fit: 'cover',
  direction: 'vertical',
  stitchGap: 0,
  stitchMargin: 0,
  stitchLimit: false,
  bg: '#ffffff',
  transparent: false,
  format: 'png',
  quality: 90,
}

export const FORMAT_OPTIONS: { value: CollageFormat; label: string; mime: string; ext: string }[] = [
  { value: 'png', label: 'PNG', mime: 'image/png', ext: 'png' },
  { value: 'jpeg', label: 'JPEG', mime: 'image/jpeg', ext: 'jpg' },
  { value: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp' },
]