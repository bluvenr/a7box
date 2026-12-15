/**
 * Image Compress Main Component
 * Drag & drop image compression with resize modes, quality slider and format conversion
 */

import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Upload, Download, X, ImageDown, RotateCcw, AlertCircle, Shield, Layers, RefreshCw, SlidersHorizontal, MousePointerClick } from 'lucide-react'
import imageCompression from 'browser-image-compression'
import { useToast } from '../../components/Toast'
import { usePageActive } from '../../app/layouts/CachedOutlet'
import { isTauri } from '../../shared/utils'
import {
  type OutputFormat, type CompressedImage, type ResizeMode, type ResizeSettings,
  FORMAT_OPTIONS, MAX_SIZE_OPTIONS, RESIZE_MODES,
  formatBytes, deltaBadge, resolveTargetSize,
  _POLL_MS, _enqueueFiles, _setFileBufferFlushFn, _cleanupFileBuffer,
  isRecentlyConsumed,
} from './utils'
import { PreviewModal } from './components/PreviewModal'
import { ImageCard } from './components/ImageCard'

export type { OutputFormat } from './utils'

export default function ImageCompress() {
  const { t } = useTranslation()
  const pageActive = usePageActive()
  const pageActiveRef = useRef(pageActive)
  pageActiveRef.current = pageActive
  const [images, setImages] = useState<CompressedImage[]>([])
  const [quality, setQuality] = useState(70)
  const [resizeMode, setResizeMode] = useState<ResizeMode>('max')
  const [maxW, setMaxW] = useState(1920)
  const [maxH, setMaxH] = useState(1920)
  const [exactW, setExactW] = useState(800)
  const [exactH, setExactH] = useState(600)
  const [aspectLock, setAspectLock] = useState(true)
  const [percent, setPercent] = useState(50)
  const [allowUpscale, setAllowUpscale] = useState(false)
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('original')
  const [isDragging, setIsDragging] = useState(false)
  const [maxSizeMB, setMaxSizeMB] = useState(9999)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const addFilesRef = useRef<(files: FileList | File[]) => void>(() => {})
  const toast = useToast()
  const [previewImage, setPreviewImage] = useState<CompressedImage | null>(null)

  // ── Detect parameter changes ──
  const resizeSettings = useMemo<ResizeSettings>(
    () => ({ mode: resizeMode, maxW, maxH, exactW, exactH, aspectLock, percent, allowUpscale }),
    [resizeMode, maxW, maxH, exactW, exactH, aspectLock, percent, allowUpscale]
  )
  const paramsSnapshot = JSON.stringify({ quality, resizeSettings, maxSizeMB, outputFormat })
  const lastCompressedParamsRef = useRef<string | null>(null)
  const paramsChanged = images.some((i) => i.status === 'done') && lastCompressedParamsRef.current !== null && lastCompressedParamsRef.current !== paramsSnapshot

  const imagesRef = useRef<CompressedImage[]>([])
  imagesRef.current = images

  // Cleanup all Object URLs on unmount
  useEffect(() => {
    return () => {
      imagesRef.current.forEach((img) => {
        if (img.originalUrl) URL.revokeObjectURL(img.originalUrl)
        if (img.compressedUrl) URL.revokeObjectURL(img.compressedUrl)
      })
    }
  }, [])

  /** Compress (and optionally resize) a single image */
  const compressImage = useCallback(
    async (img: CompressedImage): Promise<CompressedImage> => {
      try {
        const mimeMap: Record<string, string> = {
          jpeg: 'image/jpeg',
          png: 'image/png',
          webp: 'image/webp',
        }
        const fileType = outputFormat !== 'original' ? mimeMap[outputFormat] : undefined

        // Decode once for source dimensions; reuse as the draw source when resizing.
        // Fall back to the library-only path if decoding fails (e.g. unsupported SVG).
        let bitmap: ImageBitmap | null = null
        if (resizeSettings.mode !== 'off') {
          try { bitmap = await createImageBitmap(img.originalFile) } catch { bitmap = null }
        }
        const srcWidth = bitmap?.width ?? img.srcWidth
        const srcHeight = bitmap?.height ?? img.srcHeight
        const target = bitmap ? resolveTargetSize(bitmap.width, bitmap.height, resizeSettings) : null

        let blob: Blob
        let outWidth: number | undefined
        let outHeight: number | undefined

        if (bitmap && target) {
          // Canvas resize stage (the library only supports a single max-edge constraint)
          const canvas = document.createElement('canvas')
          canvas.width = target.w
          canvas.height = target.h
          const ctx = canvas.getContext('2d')!
          const mime = fileType ?? (img.originalFile.type || 'image/png')
          if (mime === 'image/jpeg') {
            // JPEG has no alpha — fill white before drawing
            ctx.fillStyle = '#ffffff'
            ctx.fillRect(0, 0, target.w, target.h)
          }
          ctx.imageSmoothingEnabled = true
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(bitmap, 0, 0, target.w, target.h)
          bitmap.close()
          bitmap = null

          const resized = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))),
              mime,
              mime === 'image/png' ? undefined : quality / 100
            )
          })

          if (maxSizeMB < 9999) {
            // Size target set: let the library iterate quality on the resized blob
            const resizedFile = new File([resized], img.originalFile.name, { type: mime })
            blob = await imageCompression(resizedFile, {
              maxSizeMB,
              maxWidthOrHeight: 99999,
              useWebWorker: true,
              initialQuality: quality / 100,
              ...(fileType ? { fileType } : {}),
            })
          } else {
            // No size target: use the canvas blob directly to avoid double encoding
            blob = resized
          }
          outWidth = target.w
          outHeight = target.h
        } else {
          bitmap?.close()
          // No resize needed — existing library path
          blob = await imageCompression(img.originalFile, {
            maxSizeMB,
            maxWidthOrHeight: 99999,
            useWebWorker: true,
            initialQuality: quality / 100,
            ...(fileType ? { fileType } : {}),
          })
        }

        const compressedUrl = URL.createObjectURL(blob)
        return {
          ...img,
          srcWidth,
          srcHeight,
          compressedBlob: blob,
          compressedUrl,
          compressedSize: blob.size,
          outWidth,
          outHeight,
          status: 'done',
        }
      } catch (e) {
        return {
          ...img,
          status: 'error',
          error: (e as Error).message,
        }
      }
    },
    [quality, resizeSettings, outputFormat, maxSizeMB]
  )

  /** Add files and start compression */
  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'))
      if (imageFiles.length === 0) return

      const newImages: CompressedImage[] = imageFiles.map((file) => ({
        id: crypto.randomUUID(),
        originalFile: file,
        originalUrl: URL.createObjectURL(file),
        originalSize: file.size,
        compressedBlob: null,
        compressedUrl: null,
        compressedSize: null,
        status: 'pending' as const,
      }))

      // Decode natural sizes up front so the locked max inputs can link
      // against the real aspect ratio immediately.
      await Promise.all(newImages.map(async (img) => {
        try {
          const bm = await createImageBitmap(img.originalFile)
          img.srcWidth = bm.width
          img.srcHeight = bm.height
          bm.close()
        } catch { /* unsupported format — ratio falls back to 1:1 */ }
      }))

      setImages((prev) => [...newImages, ...prev])

      // Compress each
      const compressed = await Promise.all(
        newImages.map(async (img) => {
          const result = await compressImage({ ...img, status: 'compressing' })
          setImages((prev) => prev.map((p) => (p.id === img.id ? result : p)))
          return result
        })
      )

      const successCount = compressed.filter((c) => c.status === 'done').length
      toast(t('modules.imageCompress.ui.toastCompressed', { success: successCount, total: compressed.length }))
      lastCompressedParamsRef.current = paramsSnapshot
    },
    [compressImage, toast, paramsSnapshot]
  )

  addFilesRef.current = addFiles

  // ── Tauri native drag-drop ──
  useEffect(() => {
    if (!isTauri()) return
    let unlistenFn: (() => void) | undefined
    let cleanedUp = false
    ;(async () => {
      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview')
        if (cleanedUp) return
        unlistenFn = await getCurrentWebview().onDragDropEvent(async (event) => {
          if (cleanedUp || !pageActiveRef.current) return
          if (event.payload.type === 'over') {
            setIsDragging(true)
          } else if (event.payload.type === 'drop') {
            setIsDragging(false)
            const paths = event.payload.paths
            if (paths.length > 0) {
              const files: File[] = []
              const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'])
              const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif' }
              const { readFile } = await import('@tauri-apps/plugin-fs')
              for (const p of paths) {
                try {
                  const name = p.split(/[\\/]/).pop() || ''
                  const ext = name.split('.').pop()?.toLowerCase() || ''
                  if (!IMAGE_EXTS.has(ext)) continue
                  const data = await readFile(p)
                  const blob = new Blob([data], { type: MIME[ext] })
                  files.push(new File([blob], name, { type: blob.type }))
                } catch { /* skip unreadable files */ }
              }
              if (files.length > 0) addFilesRef.current(files)
            }
          } else if (event.payload.type === 'leave') {
            setIsDragging(false)
          }
        })
        if (cleanedUp) {
          unlistenFn?.()
          unlistenFn = undefined
        }
      } catch { /* not supported */ }
    })()
    return () => {
      cleanedUp = true
      if (unlistenFn) {
        unlistenFn()
        unlistenFn = undefined
      }
    }
  }, [])

  // ── Right-click context menu: poll Rust state for pending images ──
  useEffect(() => {
    if (!isTauri() || !pageActive) return

    _setFileBufferFlushFn((files) => { addFilesRef.current(files) })

    const MIME_MAP: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp' }

    const pollAndLoad = async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        const paths = await invoke<string[]>('get_pending_image_file')
        if (!paths || paths.length === 0) return

        const fresh = paths.filter((p) => !isRecentlyConsumed(p))
        if (fresh.length === 0) return

        const files: File[] = []
        for (const path of fresh) {
          try {
            const data = await invoke<number[]>('read_local_image', { path })
            const name = path.split(/[\\/]/).pop() || 'image'
            const ext = name.split('.').pop()?.toLowerCase() || ''
            const mime = MIME_MAP[ext] || 'image/png'
            const blob = new Blob([new Uint8Array(data)], { type: mime })
            files.push(new File([blob], name, { type: mime }))
          } catch (err) {
            console.error('[ImageCompress] Failed to load image:', path, err)
          }
        }
        if (files.length > 0) {
          _enqueueFiles(files)
        }
      } catch { /* no pending file or read error */ }
    }

    pollAndLoad()
    const onFocus = () => { pollAndLoad() }
    window.addEventListener('focus', onFocus)
    const timer = setInterval(pollAndLoad, _POLL_MS)

    return () => {
      window.removeEventListener('focus', onFocus)
      clearInterval(timer)
      _cleanupFileBuffer(addFilesRef.current)
    }
  }, [pageActive])

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragging(false)
      if (isTauri()) return
      addFiles(e.dataTransfer.files)
    },
    [addFiles]
  )

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files) addFiles(e.target.files)
      e.target.value = ''
    },
    [addFiles]
  )

  const removeImage = useCallback((id: string) => {
    setImages((prev) => {
      const img = prev.find((i) => i.id === id)
      if (img?.originalUrl) URL.revokeObjectURL(img.originalUrl)
      if (img?.compressedUrl) URL.revokeObjectURL(img.compressedUrl)
      return prev.filter((i) => i.id !== id)
    })
  }, [])

  /** Export filename: dimension suffix when resized, otherwise "_compressed" */
  const outputName = useCallback((img: CompressedImage) => {
    const ext = outputFormat === 'original'
      ? img.originalFile.name.split('.').pop() ?? 'png'
      : outputFormat
    const baseName = img.originalFile.name.replace(/\.[^.]+$/, '')
    const suffix = img.outWidth && img.outHeight ? `${img.outWidth}x${img.outHeight}` : 'compressed'
    return `${baseName}_${suffix}.${ext}`
  }, [outputFormat])

  const downloadImage = useCallback(async (img: CompressedImage) => {
    if (!img.compressedBlob) return
    const defaultFilename = outputName(img)

    if (isTauri()) {
      try {
        const { save } = await import('@tauri-apps/plugin-dialog')
        const { writeFile } = await import('@tauri-apps/plugin-fs')
        const filePath = await save({ defaultPath: defaultFilename })
        if (filePath) {
          const data = new Uint8Array(await img.compressedBlob.arrayBuffer())
          await writeFile(filePath, data)
          toast(t('modules.imageCompress.ui.toastDownloaded'))
        }
        return
      } catch { /* fallback to browser */ }
    }

    if (!img.compressedUrl) return
    const a = document.createElement('a')
    a.href = img.compressedUrl
    a.download = defaultFilename
    a.click()
  }, [outputName, toast, t])

  const downloadAll = useCallback(async () => {
    const doneImgs = images.filter((i) => i.status === 'done')
    if (doneImgs.length === 0) return

    if (isTauri()) {
      try {
        const { open } = await import('@tauri-apps/plugin-dialog')
        const { writeFile } = await import('@tauri-apps/plugin-fs')
        const dir = await open({ directory: true, multiple: false })
        if (!dir) return
        for (const img of doneImgs) {
          if (!img.compressedBlob) continue
          const data = new Uint8Array(await img.compressedBlob.arrayBuffer())
          await writeFile(`${dir}/${outputName(img)}`, data)
        }
        toast(t('modules.imageCompress.ui.toastDownloading'))
        return
      } catch { /* fallback to browser */ }
    }

    doneImgs.forEach((img) => downloadImage(img))
    toast(t('modules.imageCompress.ui.toastDownloading'))
  }, [images, outputName, downloadImage, toast, t])

  const clearAll = useCallback(() => {
    images.forEach((img) => {
      if (img.originalUrl) URL.revokeObjectURL(img.originalUrl)
      if (img.compressedUrl) URL.revokeObjectURL(img.compressedUrl)
    })
    setImages([])
  }, [images])

  const recompressAll = useCallback(async () => {
    lastCompressedParamsRef.current = paramsSnapshot

    const pending = images.filter((i) => i.status !== 'pending' && i.status !== 'compressing')
    const reset = pending.map((img) => {
      if (img.compressedUrl) URL.revokeObjectURL(img.compressedUrl)
      return { ...img, compressedBlob: null, compressedUrl: null, compressedSize: null, outWidth: undefined, outHeight: undefined, status: 'compressing' as const }
    })
    setImages((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]))
      reset.forEach((r) => map.set(r.id, r))
      return Array.from(map.values())
    })

    await Promise.all(
      reset.map(async (img) => {
        const result = await compressImage(img)
        setImages((prev) => prev.map((p) => (p.id === img.id ? result : p)))
      })
    )
    toast(t('modules.imageCompress.ui.toastRecompressed'))
  }, [images, compressImage, toast, paramsSnapshot])

  // Auto-apply settings shortly after the user stops editing (debounced),
  // so changes take effect without clicking the re-compress button.
  useEffect(() => {
    if (!paramsChanged) return
    const timer = setTimeout(() => { recompressAll() }, 500)
    return () => clearTimeout(timer)
  }, [paramsChanged, paramsSnapshot, recompressAll])

  const doneImages = images.filter((i) => i.status === 'done')
  const activeImages = images.filter((i) => i.status === 'pending' || i.status === 'compressing')
  const totalOriginal = doneImages.reduce((acc, img) => acc + img.originalSize, 0)
  const totalCompressed = doneImages.reduce((acc, img) => acc + (img.compressedSize ?? 0), 0)
  const totalDelta = deltaBadge(totalOriginal, totalCompressed)
  // PNG output is lossless — the quality slider has no effect on it
  const qualityDisabled = outputFormat === 'png'

  // ── Linked max inputs: under aspect lock, editing one dimension derives the
  // other from the first loaded image's natural ratio (1:1 when none yet). ──
  const linkRatio = useMemo(() => {
    const first = images.find((i) => i.srcWidth && i.srcHeight)
    return first ? first.srcWidth! / first.srcHeight! : 1
  }, [images])

  const changeMaxW = useCallback((v: number) => {
    setMaxW(v)
    if (aspectLock && v > 0) setMaxH(Math.max(1, Math.round(v / linkRatio)))
  }, [aspectLock, linkRatio])

  const changeMaxH = useCallback((v: number) => {
    setMaxH(v)
    if (aspectLock && v > 0) setMaxW(Math.max(1, Math.round(v * linkRatio)))
  }, [aspectLock, linkRatio])

  const batchTotal = activeImages.length + doneImages.length
  const isBatchCompressing = activeImages.length > 1

  // Compact resize summary for the empty-state default settings hint
  const resizeSummary = resizeMode === 'off'
    ? t('modules.imageCompress.ui.resizeOff')
    : resizeMode === 'max'
      ? `${maxW > 0 ? maxW : '∞'}×${maxH > 0 ? maxH : '∞'}px`
      : resizeMode === 'exact'
        ? `${exactW}×${aspectLock ? t('modules.imageCompress.ui.auto') : exactH}px`
        : `${percent}%`

  return (
    <div className="relative flex h-full flex-col">
      {/* Header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <ImageDown size={20} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-text-primary">
            {t('modules.imageCompress.name')}
          </h1>
          <p className="text-sm text-text-secondary">
            {t('modules.imageCompress.description')}
          </p>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {/* Upload area */}
        <div
          className={`mb-4 flex min-h-[180px] flex-col items-center justify-center rounded-xl border-2 border-dashed bg-bg-elevated/30 p-8 transition-colors cursor-pointer ${
            isDragging ? 'border-primary bg-primary/5' : 'border-border-subtle hover:border-border-base hover:bg-bg-elevated/50'
          }`}
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="mb-3 h-10 w-10 text-text-disabled" />
          <p className="text-sm text-text-secondary">
            {t('modules.imageCompress.ui.dropText')}
          </p>
          <p className="mt-1.5 text-xs text-text-muted">
            {t('modules.imageCompress.ui.dropHint')}
          </p>
          {images.length === 0 && (
            <p className="mt-4 rounded-md bg-bg-hover/60 px-3 py-1.5 text-[11px] text-text-muted">
              {t('modules.imageCompress.ui.defaultSettingsPrefix')}{outputFormat === 'original' ? t('modules.imageCompress.ui.formatOriginal') : outputFormat.toUpperCase()} · {t('modules.imageCompress.ui.qualityLabel')} {quality}% · {t('modules.imageCompress.ui.resizeLabel')} {resizeSummary}
            </p>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFileChange}
          />
        </div>

        {/* Controls */}
        {images.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-4 rounded-lg border border-border-subtle bg-bg-elevated/50 px-4 py-3">
          <div
            className={`flex items-center gap-2 ${qualityDisabled ? 'opacity-40' : ''}`}
            title={qualityDisabled ? t('modules.imageCompress.ui.qualityLossless') : undefined}
          >
            <label className="text-xs text-text-secondary">{t('modules.imageCompress.ui.qualityLabel')}</label>
            <input
              type="range" min="10" max="100" value={quality}
              onChange={(e) => setQuality(parseInt(e.target.value))}
              disabled={qualityDisabled}
              className="w-24 disabled:cursor-not-allowed"
            />
            <span className="w-8 text-right text-xs text-text-muted">{quality}%</span>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-text-secondary">{t('modules.imageCompress.ui.resizeLabel')}</label>
            <select
              value={resizeMode}
              onChange={(e) => setResizeMode(e.target.value as ResizeMode)}
              className="rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none cursor-pointer"
            >
              {RESIZE_MODES.map((m) => (
                <option key={m.value} value={m.value}>{t(m.labelKey)}</option>
              ))}
            </select>
          </div>

          {resizeMode === 'max' && (
            <div className="flex items-center gap-1.5">
              <input
                type="number" min={0} value={maxW || ''}
                placeholder={aspectLock ? t('modules.imageCompress.ui.auto') : t('modules.imageCompress.ui.unlimited')}
                title={t('modules.imageCompress.ui.maxW')}
                onChange={(e) => changeMaxW(Math.max(0, parseInt(e.target.value) || 0))}
                className="w-16 rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none"
              />
              <span className="text-xs text-text-disabled">×</span>
              <input
                type="number" min={0} value={maxH || ''}
                placeholder={aspectLock ? t('modules.imageCompress.ui.auto') : t('modules.imageCompress.ui.unlimited')}
                title={t('modules.imageCompress.ui.maxH')}
                onChange={(e) => changeMaxH(Math.max(0, parseInt(e.target.value) || 0))}
                className="w-16 rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none"
              />
              <span className="text-xs text-text-muted">px</span>
              <label className="ml-1 flex cursor-pointer items-center gap-1 text-xs text-text-secondary">
                <input type="checkbox" checked={aspectLock} onChange={(e) => setAspectLock(e.target.checked)} />
                {t('modules.imageCompress.ui.aspectLock')}
              </label>
            </div>
          )}

          {resizeMode === 'exact' && (
            <div className="flex items-center gap-1.5">
              <input
                type="number" min={1} value={exactW || ''}
                title={t('modules.imageCompress.ui.exactWidth')}
                onChange={(e) => setExactW(Math.max(0, parseInt(e.target.value) || 0))}
                className="w-16 rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none"
              />
              <span className="text-xs text-text-disabled">×</span>
              {aspectLock ? (
                <span className="w-16 rounded border border-border-subtle bg-bg-hover/40 px-2 py-1 text-center text-xs text-text-muted">
                  {t('modules.imageCompress.ui.auto')}
                </span>
              ) : (
                <input
                  type="number" min={1} value={exactH || ''}
                  title={t('modules.imageCompress.ui.exactHeight')}
                  onChange={(e) => setExactH(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-16 rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none"
                />
              )}
              <span className="text-xs text-text-muted">px</span>
              <label className="ml-1 flex cursor-pointer items-center gap-1 text-xs text-text-secondary">
                <input type="checkbox" checked={aspectLock} onChange={(e) => setAspectLock(e.target.checked)} />
                {t('modules.imageCompress.ui.aspectLock')}
              </label>
            </div>
          )}

          {resizeMode === 'percent' && (
            <div className="flex items-center gap-1.5">
              <input
                type="number" min={1} max={400} value={percent || ''}
                title={t('modules.imageCompress.ui.percentLabel')}
                onChange={(e) => setPercent(Math.min(400, Math.max(0, parseInt(e.target.value) || 0)))}
                className="w-16 rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none"
              />
              <span className="text-xs text-text-muted">%</span>
            </div>
          )}

          {resizeMode !== 'off' && (
            <label className="flex cursor-pointer items-center gap-1 text-xs text-text-secondary">
              <input type="checkbox" checked={allowUpscale} onChange={(e) => setAllowUpscale(e.target.checked)} />
              {t('modules.imageCompress.ui.allowUpscale')}
            </label>
          )}

          <div className="flex items-center gap-2">
            <label className="text-xs text-text-secondary">{t('modules.imageCompress.ui.maxSizeLabel')}</label>
            <select
              value={maxSizeMB}
              onChange={(e) => setMaxSizeMB(Number(e.target.value))}
              className="rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none cursor-pointer"
            >
              {MAX_SIZE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.labelKey ? t(opt.labelKey) : opt.label}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-text-secondary">{t('modules.imageCompress.ui.formatLabel')}</label>
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as OutputFormat)}
              className="rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none cursor-pointer"
            >
              {FORMAT_OPTIONS.map((f) => (
                <option key={f.value} value={f.value}>{f.labelKey ? t(f.labelKey) : f.label}</option>
              ))}
            </select>
          </div>

          {paramsChanged && (
            <button onClick={recompressAll} className="flex cursor-pointer items-center gap-1 rounded-md bg-yellow-500/10 px-2 py-1 text-xs text-yellow-600 hover:bg-yellow-500/20 dark:text-yellow-400">
              <RotateCcw className="h-3.5 w-3.5" /> {t('modules.imageCompress.ui.recompressBtn')}
            </button>
          )}

          <div className="flex-1" />

          {doneImages.length > 0 && (
            <div className="flex items-center gap-2">
              <button onClick={downloadAll} className="flex cursor-pointer items-center gap-1 rounded-md bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20">
                <Download className="h-3.5 w-3.5" /> {t('modules.imageCompress.ui.downloadAllBtn')}
              </button>
              <button onClick={clearAll} className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-text-muted hover:text-error">
                <X className="h-3.5 w-3.5" /> {t('common.clear')}
              </button>
            </div>
          )}
        </div>
        )}

        {/* Landing features */}
        {images.length === 0 && (
          <div className="pointer-events-none mt-12 select-none">
            {isTauri() && (
              <p className="mb-16 flex items-center justify-center gap-1.5 text-[11px] text-text-disabled">
                <MousePointerClick size={12} />
                {t('modules.imageCompress.ui.rightClickHint')}
              </p>
            )}
            <div className="grid grid-cols-2 gap-x-8 gap-y-5 lg:grid-cols-4">
              {[
                { Icon: Shield, title: t('modules.imageCompress.ui.featureLocalTitle'), desc: t('modules.imageCompress.ui.featureLocalDesc') },
                { Icon: Layers, title: t('modules.imageCompress.ui.featureBatchTitle'), desc: t('modules.imageCompress.ui.featureBatchDesc') },
                { Icon: RefreshCw, title: t('modules.imageCompress.ui.featureFormatTitle'), desc: t('modules.imageCompress.ui.featureFormatDesc') },
                { Icon: SlidersHorizontal, title: t('modules.imageCompress.ui.featureControlTitle'), desc: t('modules.imageCompress.ui.featureControlDesc') },
              ].map(({ Icon, title, desc }) => (
                <div key={title} className="flex items-start gap-3 rounded-lg bg-bg-elevated/40 px-3 py-2.5">
                  <Icon size={16} className="mt-0.5 shrink-0 text-text-muted" />
                  <div>
                    <p className="text-xs font-medium text-text-secondary">{title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-text-muted">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stats bar */}
        {images.length > 0 && (
          <div className="mb-3 flex items-center gap-3 text-xs text-text-muted">
            <span>{t('modules.imageCompress.ui.statsCount', { count: images.length })}</span>
            {doneImages.length > 0 && (
              <>
                <span className="text-text-disabled">·</span>
                <span>{formatBytes(totalOriginal)} → <span className="text-text-primary font-medium">{formatBytes(totalCompressed)}</span></span>
                <span className="text-text-disabled">·</span>
                <span className={totalDelta.saved ? 'text-success' : 'text-warning'}>{totalDelta.text}</span>
              </>
            )}
          </div>
        )}

        {/* Image grid */}
        {images.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {images.map((img) => (
              <ImageCard key={img.id} img={img} onRemove={removeImage} onDownload={downloadImage} onPreview={setPreviewImage} />
            ))}
          </div>
        )}
      </div>

      {/* Floating batch compression progress bar */}
      {isBatchCompressing && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-40 w-72 -translate-x-1/2">
          <div className="rounded-xl border border-border-subtle bg-bg-elevated/95 px-4 py-2.5 shadow-lg shadow-black/20 backdrop-blur-sm">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-text-primary">
                {t('modules.imageCompress.ui.progressLabel', { done: batchTotal - activeImages.length, total: batchTotal })}
              </span>
              <span className="text-text-disabled">
                {activeImages.length} {t('modules.imageCompress.ui.progressRemaining')}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-border-subtle">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300 ease-out"
                style={{ width: `${((batchTotal - activeImages.length) / batchTotal) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Floating params-changed pill */}
      {!isBatchCompressing && paramsChanged && (
        <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2">
          <button
            onClick={recompressAll}
            className="flex cursor-pointer items-center gap-2.5 rounded-full border border-yellow-500/30 bg-bg-elevated/95 px-4 py-2 shadow-lg shadow-black/20 backdrop-blur-sm transition-colors hover:border-yellow-500/50 hover:bg-bg-elevated"
          >
            <AlertCircle size={14} className="shrink-0 text-yellow-400" />
            <span className="text-xs text-text-secondary">{t('modules.imageCompress.ui.paramsChanged')}</span>
            <RotateCcw size={12} className="text-yellow-500" />
          </button>
        </div>
      )}

      {/* Preview Modal */}
      {previewImage ? <PreviewModal img={previewImage} onClose={() => setPreviewImage(null)} onDownload={downloadImage} /> : null}
    </div>
  )
}
