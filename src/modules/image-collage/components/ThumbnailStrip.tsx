/**
 * Image Collage — Thumbnail strip with pointer-based drag sorting.
 * Uses pointer events instead of HTML5 DnD: Tauri's native file-drop handler
 * suppresses HTML5 drag & drop inside the Windows WebView, which hijacked
 * sorting into the "drop to add images" overlay.
 * Strip order is the cell order; images beyond the template capacity
 * stay here with an "unused" badge instead of being silently dropped.
 */

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { X, Plus, GripVertical } from 'lucide-react'
import type { CollageImage } from '../types'

interface Props {
  images: CollageImage[]
  usedCount: number
  onReorder: (from: number, to: number) => void
  onRemove: (id: string) => void
  onAdd: () => void
}

interface DragState {
  from: number
  /** Insertion boundary in the current list: 0..images.length */
  over: number
  id: string
  x: number
  y: number
}

/** A press only becomes a drag after this much movement — keeps clicks intact */
const DRAG_THRESHOLD = 5

/** Boundary → final splice index: removing the source shifts later slots left by one */
const dropIndex = (from: number, over: number) => (over > from ? over - 1 : over)

export function ThumbnailStrip({ images, usedCount, onReorder, onRemove, onAdd }: Props) {
  const { t } = useTranslation()
  const stripRef = useRef<HTMLDivElement>(null)
  const tileRefs = useRef<(HTMLDivElement | null)[]>([])
  const pressRef = useRef<{ from: number; id: string; startX: number; startY: number; pointerId: number; active: boolean } | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)

  // Abort an in-flight drag if the source image was removed or shifted away
  useEffect(() => {
    if (drag && images[drag.from]?.id !== drag.id) {
      pressRef.current = null
      setDrag(null)
    }
  }, [images, drag])

  const endDrag = () => {
    pressRef.current = null
    setDrag(null)
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, i: number) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return // delete button stays clickable
    pressRef.current = { from: i, id: images[i].id, startX: e.clientX, startY: e.clientY, pointerId: e.pointerId, active: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pressRef.current
    if (!p || e.pointerId !== p.pointerId) return
    if (!p.active) {
      if (Math.abs(e.clientX - p.startX) + Math.abs(e.clientY - p.startY) < DRAG_THRESHOLD) return
      p.active = true
    }
    // Edge auto-scroll keeps long strips reachable mid-drag
    const strip = stripRef.current
    if (strip) {
      const r = strip.getBoundingClientRect()
      if (e.clientX < r.left + 28) strip.scrollLeft -= 10
      else if (e.clientX > r.right - 28) strip.scrollLeft += 10
    }
    // Insertion boundary = first tile whose midpoint the pointer has not passed;
    // past every midpoint means the end of the list (boundary === images.length)
    let over = images.length
    for (let i = 0; i < images.length; i++) {
      const el = tileRefs.current[i]
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (e.clientX < r.left + r.width / 2) {
        over = i
        break
      }
    }
    setDrag({ from: p.from, over, id: p.id, x: e.clientX, y: e.clientY })
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pressRef.current
    if (!p || e.pointerId !== p.pointerId) return
    if (p.active && drag && images[p.from]?.id === p.id) {
      const to = dropIndex(p.from, drag.over)
      if (to !== p.from) onReorder(p.from, to)
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    endDrag()
  }

  const handleKeyDown = (e: React.KeyboardEvent, i: number) => {
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : -1
    if (to < 0 || to >= images.length) return
    e.preventDefault()
    onReorder(i, to)
    // Moving a focused DOM node drops focus — restore it on the moved tile
    requestAnimationFrame(() => tileRefs.current[to]?.focus())
  }

  const dragImg = drag ? images[drag.from] : null

  return (
    <div
      ref={stripRef}
      className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-border-subtle bg-bg-elevated/50 px-3 py-2"
    >
      <GripVertical size={14} className="shrink-0 text-text-disabled" />
      {images.map((img, i) => {
        const unused = i >= usedCount
        const isSource = drag?.from === i
        // Highlight the tile at the insertion boundary (last tile for the end slot),
        // but never when the drop would be a no-op
        const isTarget = drag !== null && i === Math.min(drag.over, images.length - 1)
          && dropIndex(drag.from, drag.over) !== drag.from
        return (
          <div
            key={img.id}
            ref={(el) => { tileRefs.current[i] = el }}
            onPointerDown={(e) => handlePointerDown(e, i)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            onKeyDown={(e) => handleKeyDown(e, i)}
            tabIndex={0}
            aria-label={`${img.file.name} (${i + 1}/${images.length})`}
            className={`group relative shrink-0 cursor-grab touch-none rounded-md border-2 outline-none transition-colors focus-visible:border-primary active:cursor-grabbing ${
              isTarget ? 'border-primary shadow-sm' : 'border-transparent hover:border-border-base'
            } ${unused ? 'opacity-50' : ''} ${isSource ? 'opacity-30' : ''}`}
            title={img.file.name}
          >
            <img src={img.url} alt={img.file.name} className="h-12 w-12 rounded object-cover" draggable={false} />
            {/* Order number */}
            <span className="absolute bottom-0 left-0 rounded-tr bg-black/60 px-1 text-[9px] font-medium leading-4 text-white">
              {i + 1}
            </span>
            {unused && (
              <span className="absolute inset-x-0 top-0 bg-black/60 text-center text-[8px] leading-3 text-warning">
                {t('modules.imageCollage.ui.unusedBadge', { defaultValue: 'Unused' })}
              </span>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); onRemove(img.id) }}
              className="absolute -right-1.5 -top-1.5 hidden h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-error text-white shadow-sm group-hover:flex"
            >
              <X size={10} />
            </button>
          </div>
        )
      })}
      <button
        onClick={onAdd}
        className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-md border-2 border-dashed border-border-subtle text-text-muted transition-colors hover:border-primary/50 hover:text-primary"
        title={t('modules.imageCollage.ui.addImages', { defaultValue: 'Add Images' })}
      >
        <Plus size={16} />
      </button>

      {/* Floating ghost follows the pointer — portal escapes the strip's overflow clipping */}
      {drag && dragImg && createPortal(
        <div
          className="pointer-events-none fixed z-50"
          style={{ left: drag.x, top: drag.y, transform: 'translate(-50%, -50%) rotate(3deg) scale(1.08)' }}
        >
          <img src={dragImg.url} alt="" className="h-12 w-12 rounded object-cover shadow-lg ring-2 ring-primary" draggable={false} />
        </div>,
        document.body,
      )}
    </div>
  )
}