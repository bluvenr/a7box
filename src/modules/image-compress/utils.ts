/**
 * Image Compress — types, constants, utility functions, and file buffer
 */

export type OutputFormat = 'original' | 'jpeg' | 'png' | 'webp'

export type ResizeMode = 'off' | 'max' | 'exact' | 'percent'

export interface ResizeSettings {
  mode: ResizeMode
  /** Max width in px, 0 = unlimited */
  maxW: number
  /** Max height in px, 0 = unlimited */
  maxH: number
  exactW: number
  exactH: number
  aspectLock: boolean
  percent: number
  allowUpscale: boolean
}

export const RESIZE_MODES: { value: ResizeMode; labelKey: string }[] = [
  { value: 'off', labelKey: 'modules.imageCompress.ui.resizeOff' },
  { value: 'max', labelKey: 'modules.imageCompress.ui.resizeMax' },
  { value: 'exact', labelKey: 'modules.imageCompress.ui.resizeExact' },
  { value: 'percent', labelKey: 'modules.imageCompress.ui.resizePercent' },
]

/**
 * Resolve the target pixel size for one image under the given resize settings.
 * Returns null when no resize is needed (off / invalid input / already fits).
 */
export function resolveTargetSize(
  srcW: number,
  srcH: number,
  s: ResizeSettings
): { w: number; h: number } | null {
  if (srcW <= 0 || srcH <= 0) return null

  let w: number
  let h: number

  switch (s.mode) {
    case 'off':
      return null
    case 'max': {
      if (s.aspectLock) {
        // Fit inside the box keeping the aspect ratio; an empty (0) dimension
        // is derived automatically from the other one.
        const sw = s.maxW > 0 ? s.maxW / srcW : Infinity
        const sh = s.maxH > 0 ? s.maxH / srcH : Infinity
        let scale = Math.min(sw, sh)
        if (!s.allowUpscale) scale = Math.min(scale, 1)
        if (scale === 1) return null
        w = Math.max(1, Math.round(srcW * scale))
        h = Math.max(1, Math.round(srcH * scale))
      } else {
        // Cap each dimension independently (may change the aspect ratio);
        // an empty (0) dimension leaves that side untouched.
        w = s.maxW > 0 ? (s.allowUpscale ? s.maxW : Math.min(s.maxW, srcW)) : srcW
        h = s.maxH > 0 ? (s.allowUpscale ? s.maxH : Math.min(s.maxH, srcH)) : srcH
      }
      break
    }
    case 'exact': {
      if (s.exactW <= 0) return null
      if (s.aspectLock) {
        let scale = s.exactW / srcW
        if (!s.allowUpscale) scale = Math.min(scale, 1)
        w = Math.max(1, Math.round(srcW * scale))
        h = Math.max(1, Math.round(srcH * scale))
      } else {
        if (s.exactH <= 0) return null
        w = s.allowUpscale ? s.exactW : Math.min(s.exactW, srcW)
        h = s.allowUpscale ? s.exactH : Math.min(s.exactH, srcH)
      }
      break
    }
    case 'percent': {
      if (s.percent <= 0) return null
      let scale = s.percent / 100
      if (!s.allowUpscale) scale = Math.min(scale, 1)
      if (scale === 1) return null
      w = Math.max(1, Math.round(srcW * scale))
      h = Math.max(1, Math.round(srcH * scale))
      break
    }
  }

  if (w === srcW && h === srcH) return null
  return { w, h }
}

export interface CompressedImage {
  id: string
  originalFile: File
  originalUrl: string
  originalSize: number
  /** Natural pixel size of the source image (used to link locked max inputs) */
  srcWidth?: number
  srcHeight?: number
  compressedBlob: Blob | null
  compressedUrl: string | null
  compressedSize: number | null
  /** Output pixel size when a resize was applied */
  outWidth?: number
  outHeight?: number
  status: 'pending' | 'compressing' | 'done' | 'error'
  error?: string
}

export const FORMAT_OPTIONS: { value: OutputFormat; label: string; labelKey?: string }[] = [
  { value: 'original', label: 'Original', labelKey: 'modules.imageCompress.ui.formatOriginal' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WebP' },
]

export const MAX_SIZE_OPTIONS = [
  { value: 9999, labelKey: 'modules.imageCompress.ui.maxSizeUnlimited' },
  { value: 5, label: '5 MB' },
  { value: 2, label: '2 MB' },
  { value: 1, label: '1 MB' },
  { value: 0.5, label: '500 KB' },
]

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

/** Sign-aware delta badge text: "-66.6%" when reduced, "+5.2%" when grown */
export function deltaBadge(orig: number, comp: number): { text: string; saved: boolean } {
  const delta = orig > 0 ? (1 - comp / orig) * 100 : 0
  return delta >= 0
    ? { text: `-${delta.toFixed(1)}%`, saved: true }
    : { text: `+${Math.abs(delta).toFixed(1)}%`, saved: false }
}

/** Short output-format label derived from a blob MIME type */
export function mimeLabel(mime: string): string {
  if (mime === 'image/jpeg') return 'JPEG'
  if (mime === 'image/png') return 'PNG'
  if (mime === 'image/webp') return 'WebP'
  return mime.replace('image/', '').toUpperCase()
}

// ── Right-click context menu: single-channel poll architecture ─────────
// Rust stores the file path in PendingImageFile state (both cold & warm start)
// and emits an event for navigation only. This module polls the Rust state
// via get_pending_image_file (which atomically reads + clears the path).

export const _POLL_MS = 300
const _DEDUP_MS = 2000
const _consumedPathTimes = new Map<string, number>()

// Cross-poll file buffer: collects files from multiple polls into one batch
const _FILE_BUFFER_MS = 600
let _fileBuffer: File[] = []
let _fileBufferTimer: ReturnType<typeof setTimeout> | null = null
let _fileBufferFlushFn: ((files: File[]) => void) | null = null

export function _enqueueFiles(files: File[]) {
  _fileBuffer.push(...files)
  if (_fileBufferFlushFn) {
    if (_fileBufferTimer) clearTimeout(_fileBufferTimer)
    _fileBufferTimer = setTimeout(() => {
      const batch = _fileBuffer.splice(0)
      _fileBufferTimer = null
      _fileBufferFlushFn?.(batch)
    }, _FILE_BUFFER_MS)
  }
}

export function _setFileBufferFlushFn(fn: ((files: File[]) => void) | null) {
  _fileBufferFlushFn = fn
}

export function _cleanupFileBuffer(flushFn: ((files: File[]) => void) | null) {
  if (_fileBuffer.length > 0 && flushFn) {
    const batch = _fileBuffer.splice(0)
    flushFn(batch)
  }
  if (_fileBufferTimer) { clearTimeout(_fileBufferTimer); _fileBufferTimer = null }
  _fileBufferFlushFn = null
}

export function isRecentlyConsumed(path: string): boolean {
  const now = Date.now()
  const last = _consumedPathTimes.get(path)
  if (last && now - last < _DEDUP_MS) return true
  _consumedPathTimes.set(path, now)
  for (const [p, t] of _consumedPathTimes) {
    if (now - t > 5000) _consumedPathTimes.delete(p)
  }
  return false
}
