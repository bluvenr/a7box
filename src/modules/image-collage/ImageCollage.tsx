/**
 * Image Collage Main Component
 * Grid collage + seamless stitch with live Canvas preview.
 * Left preview + thumbnail strip, right settings panel (watermark layout pattern).
 */

import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Images, LayoutGrid, Upload, Plus, X, Shield, Rows3, SlidersHorizontal, GripVertical } from 'lucide-react'
import { useToast } from '../../components/Toast'
import { usePageActive } from '../../app/layouts/CachedOutlet'
import { isTauri } from '../../shared/utils'
import { useDebouncedValue } from '../../shared/hooks/useDebounce'
import type { CollageImage, CollageSettings } from './types'
import { DEFAULT_SETTINGS } from './types'
import { computeLayout } from './utils/layout'
import { exportCollage } from './utils/exportImage'
import { PreviewCanvas } from './components/PreviewCanvas'
import { ThumbnailStrip } from './components/ThumbnailStrip'
import { SettingsPanel } from './components/SettingsPanel'

export default function ImageCollage() {
  const { t } = useTranslation()
  const pageActive = usePageActive()
  const pageActiveRef = useRef(pageActive)
  pageActiveRef.current = pageActive
  const toast = useToast()

  // ── State ──
  const [images, setImages] = useState<CollageImage[]>([])
  const [settings, setSettings] = useState<CollageSettings>({ ...DEFAULT_SETTINGS })
  const [isDragging, setIsDragging] = useState(false)
  const [isExporting, setIsExporting] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const addFilesRef = useRef<(files: FileList | File[]) => void>(() => {})
  const imagesRef = useRef<CollageImage[]>([])
  imagesRef.current = images
  const mountedRef = useRef(true)

  // Debounced settings drive the preview; export always uses the live values
  const debouncedSettings = useDebouncedValue(settings, 300)
  const previewLayout = useMemo(() => computeLayout(images, debouncedSettings), [images, debouncedSettings])
  const liveLayout = useMemo(() => computeLayout(images, settings), [images, settings])

  // Cleanup Object URLs and bitmaps on unmount
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      imagesRef.current.forEach((img) => {
        URL.revokeObjectURL(img.url)
        img.bitmap.close()
      })
    }
  }, [])

  // ── Add files (newest first so fresh drops are immediately visible) ──
  const addFiles = useCallback(async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (imageFiles.length === 0) return

    const newImages: CollageImage[] = []
    for (const file of imageFiles) {
      try {
        const bitmap = await createImageBitmap(file)
        newImages.push({
          id: crypto.randomUUID(),
          file,
          url: URL.createObjectURL(file),
          bitmap,
          width: bitmap.width,
          height: bitmap.height,
        })
      } catch { /* skip unreadable */ }
    }

    if (newImages.length === 0) return
    // Unmounted mid-decode (e.g. module disabled): release what we just created
    if (!mountedRef.current) {
      newImages.forEach((img) => {
        URL.revokeObjectURL(img.url)
        img.bitmap.close()
      })
      return
    }
    setImages((prev) => [...newImages, ...prev])
    toast(t('modules.imageCollage.ui.toastAdded', { count: newImages.length, defaultValue: 'Added {{count}} images' }))
  }, [toast, t])

  addFilesRef.current = addFiles

  // ── Tauri native drag-drop (triple-guard against listener leaks) ──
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
                } catch { /* skip */ }
              }
              if (files.length > 0) addFilesRef.current(files)
            }
          } else if (event.payload.type === 'leave') {
            setIsDragging(false)
          }
        })
        if (cleanedUp) { unlistenFn?.(); unlistenFn = undefined }
      } catch { /* not supported */ }
    })()
    return () => {
      cleanedUp = true
      if (unlistenFn) { unlistenFn(); unlistenFn = undefined }
    }
  }, [])

  // ── Handlers ──
  const handleDragOver = useCallback((e: React.DragEvent) => {
    // Only react to external file drops — thumbnail sorting uses pointer events
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    setIsDragging(true)
  }, [])

  // dragleave also fires when entering a child element — ignore those so the
  // overlay does not flicker while the pointer moves across the drop area
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDragging(false)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (isTauri()) return
    if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files)
  }, [addFiles])

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addFiles(e.target.files)
    e.target.value = ''
  }, [addFiles])

  const removeImage = useCallback((id: string) => {
    setImages((prev) => {
      const img = prev.find((i) => i.id === id)
      if (img) {
        URL.revokeObjectURL(img.url)
        img.bitmap.close()
      }
      return prev.filter((i) => i.id !== id)
    })
  }, [])

  const reorderImages = useCallback((from: number, to: number) => {
    setImages((prev) => {
      if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }, [])

  const clearAll = useCallback(() => {
    images.forEach((img) => {
      URL.revokeObjectURL(img.url)
      img.bitmap.close()
    })
    setImages([])
  }, [images])

  const patchSettings = useCallback((patch: Partial<CollageSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }, [])

  const handleExport = useCallback(async () => {
    const layout = computeLayout(imagesRef.current, settings)
    if (!layout) return
    setIsExporting(true)
    try {
      await exportCollage(imagesRef.current, settings, layout, toast, t)
    } catch {
      toast(t('modules.imageCollage.ui.toastFailed', { defaultValue: 'Export failed — try a smaller output size' }))
    }
    setIsExporting(false)
  }, [settings, toast, t])

  const usedCount = liveLayout?.usedCount ?? images.length

  // ── Render ──
  return (
    <div className="relative flex h-full flex-col">
      {/* Header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-border-subtle bg-bg-elevated px-4 py-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Images size={20} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-text-primary">
            {t('modules.imageCollage.name', { defaultValue: 'Image Collage' })}
          </h1>
          <p className="text-sm text-text-secondary">
            {t('modules.imageCollage.description', { defaultValue: 'Combine images into grids or seamless strips — fully local' })}
          </p>
        </div>
      </div>

      {/* Empty state */}
      {images.length === 0 ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div
            className={`flex min-h-[220px] flex-col items-center justify-center rounded-xl border-2 border-dashed bg-bg-elevated/30 p-8 transition-colors cursor-pointer ${
              isDragging ? 'border-primary bg-primary/5' : 'border-border-subtle hover:border-border-base hover:bg-bg-elevated/50'
            }`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="mb-3 h-10 w-10 text-text-disabled" />
            <p className="text-sm text-text-secondary">
              {t('modules.imageCollage.ui.dropText', { defaultValue: 'Drop images here or click to upload' })}
            </p>
            <p className="mt-1.5 text-xs text-text-muted">
              {t('modules.imageCollage.ui.dropHint', { defaultValue: 'Supports batch — PNG, JPG, WebP, BMP, GIF' })}
            </p>
          </div>
          <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFileChange} />

          {/* Feature highlights */}
          <div className="pointer-events-none mt-12 select-none">
            <div className="grid grid-cols-2 gap-x-8 gap-y-5 lg:grid-cols-4">
              {[
                { Icon: Shield, title: t('modules.imageCollage.ui.featureLocalTitle', { defaultValue: '100% Local' }), desc: t('modules.imageCollage.ui.featureLocalDesc', { defaultValue: 'All processing on-device, nothing uploaded' }) },
                { Icon: LayoutGrid, title: t('modules.imageCollage.ui.featureGridTitle', { defaultValue: 'Grid & Templates' }), desc: t('modules.imageCollage.ui.featureGridDesc', { defaultValue: 'Auto grid plus classic layouts with ratio presets' }) },
                { Icon: Rows3, title: t('modules.imageCollage.ui.featureStitchTitle', { defaultValue: 'Seamless Stitch' }), desc: t('modules.imageCollage.ui.featureStitchDesc', { defaultValue: 'Vertical or horizontal strips for screenshots & comics' }) },
                { Icon: SlidersHorizontal, title: t('modules.imageCollage.ui.featureStyleTitle', { defaultValue: 'Style Control' }), desc: t('modules.imageCollage.ui.featureStyleDesc', { defaultValue: 'Gap, margin, corners, background — previewed live' }) },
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
        </div>
      ) : (
        <>
          {/* Toolbar */}
          <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-elevated/50 px-4 py-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border-base bg-bg-base px-2.5 py-1.5 text-xs text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary"
            >
              <Plus size={14} />
              {t('modules.imageCollage.ui.addImages', { defaultValue: 'Add Images' })}
            </button>
            <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFileChange} />

            <span className="text-xs text-text-muted">
              {t('modules.imageCollage.ui.imageCount', { count: images.length, defaultValue: '{{count}} images' })}
            </span>

            <div className="flex-1" />

            <button
              onClick={clearAll}
              className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1.5 text-xs text-text-muted transition-colors hover:text-error"
            >
              <X size={14} />
              {t('common.clear', { defaultValue: 'Clear' })}
            </button>
          </div>

          {/* Main content: left preview + strip, right settings */}
          <div
            className="relative flex flex-1 overflow-hidden"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {/* Drag overlay */}
            {isDragging && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-primary/10 backdrop-blur-[2px]">
                <div className="rounded-xl border-2 border-dashed border-primary bg-bg-elevated/90 px-8 py-6 text-center shadow-lg">
                  <Upload className="mx-auto mb-2 h-8 w-8 text-primary" />
                  <p className="text-sm font-medium text-text-primary">
                    {t('modules.imageCollage.ui.dropToAdd', { defaultValue: 'Drop to add images' })}
                  </p>
                </div>
              </div>
            )}

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <PreviewCanvas images={images} settings={debouncedSettings} layout={previewLayout} />
              <ThumbnailStrip
                images={images}
                usedCount={usedCount}
                onReorder={reorderImages}
                onRemove={removeImage}
                onAdd={() => fileInputRef.current?.click()}
              />
            </div>

            <div className="w-80 shrink-0">
              <SettingsPanel
                settings={settings}
                onPatch={patchSettings}
                imageCount={images.length}
                layout={liveLayout}
                onExport={handleExport}
                isExporting={isExporting}
              />
            </div>
          </div>

          {/* Hint status bar */}
          <div className="flex shrink-0 items-center gap-1.5 border-t border-border-subtle bg-bg-elevated/50 px-4 py-1.5 text-[11px] text-text-disabled">
            <GripVertical size={11} />
            <span>
              {t('modules.imageCollage.ui.dragHint', { defaultValue: 'Drag thumbnails to reorder · Settings apply automatically' })}
            </span>
          </div>
        </>
      )}
    </div>
  )
}