/**
 * Image Collage — Live preview canvas
 * Renders the exact export geometry at a fitted, DPR-aware scale.
 */

import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { CollageImage, CollageSettings } from '../types'
import type { CollageLayout } from '../utils/layout'
import { renderCollage } from '../utils/renderCollage'

interface Props {
  images: CollageImage[]
  settings: CollageSettings
  layout: CollageLayout | null
}

const CHECKERBOARD: React.CSSProperties = {
  backgroundImage: 'repeating-conic-gradient(rgba(128,128,128,0.18) 0% 25%, rgba(128,128,128,0.04) 0% 50%)',
  backgroundSize: '16px 16px',
}

export function PreviewCanvas({ images, settings, layout }: Props) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })

  // Track container size for fit-to-view rendering
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect
      setBox({ w: r.width, h: r.height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !layout || box.w <= 0 || box.h <= 0) return
    const pad = 24
    const availW = Math.max(50, box.w - pad * 2)
    const availH = Math.max(50, box.h - pad * 2)
    const fit = Math.min(availW / layout.canvasW, availH / layout.canvasH)
    const dispW = Math.max(1, Math.floor(layout.canvasW * fit))
    const dispH = Math.max(1, Math.floor(layout.canvasH * fit))
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const rendered = renderCollage(images, settings, layout, fit * dpr)
    canvas.width = rendered.width
    canvas.height = rendered.height
    canvas.style.width = `${dispW}px`
    canvas.style.height = `${dispH}px`
    const ctx = canvas.getContext('2d')
    ctx?.drawImage(rendered, 0, 0)
  }, [images, settings, layout, box])

  const showChecker = settings.transparent && settings.format !== 'jpeg'

  return (
    <div ref={containerRef} className="relative flex flex-1 items-center justify-center overflow-hidden bg-bg-base">
      {layout ? (
        <div className="rounded-sm shadow-lg shadow-black/20" style={showChecker ? CHECKERBOARD : undefined}>
          <canvas ref={canvasRef} className="block" />
        </div>
      ) : (
        <p className="text-xs text-text-disabled">
          {t('modules.imageCollage.ui.previewEmpty', { defaultValue: 'Add images to start composing' })}
        </p>
      )}
    </div>
  )
}