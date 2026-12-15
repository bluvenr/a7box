/**
 * Image Collage — Thumbnail strip with drag-to-reorder
 * Strip order is the cell order; images beyond the template capacity
 * stay here with an "unused" badge instead of being silently dropped.
 */

import { useRef, useState } from 'react'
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

export const REORDER_MIME = 'application/x-a7box-collage-index'

export function ThumbnailStrip({ images, usedCount, onReorder, onRemove, onAdd }: Props) {
  const { t } = useTranslation()
  const dragIndexRef = useRef<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)

  const endDrag = () => {
    dragIndexRef.current = null
    setOverIndex(null)
  }

  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-border-subtle bg-bg-elevated/50 px-3 py-2">
      <GripVertical size={14} className="shrink-0 text-text-disabled" />
      {images.map((img, i) => {
        const unused = i >= usedCount
        return (
          <div
            key={img.id}
            draggable
            onDragStart={(e) => {
              dragIndexRef.current = i
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData(REORDER_MIME, String(i))
            }}
            onDragOver={(e) => {
              if (dragIndexRef.current === null) return
              e.preventDefault()
              e.stopPropagation()
              setOverIndex(i)
            }}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              const from = dragIndexRef.current
              if (from !== null && from !== i) onReorder(from, i)
              endDrag()
            }}
            onDragEnd={endDrag}
            className={`group relative shrink-0 cursor-grab rounded-md border-2 transition-colors active:cursor-grabbing ${
              overIndex === i && dragIndexRef.current !== i
                ? 'border-primary shadow-sm'
                : 'border-transparent hover:border-border-base'
            } ${unused ? 'opacity-50' : ''}`}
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
    </div>
  )
}