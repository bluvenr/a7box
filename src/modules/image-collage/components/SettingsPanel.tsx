/**
 * Image Collage — Settings panel
 * Mode tabs + layout / style / export sections; every control applies live.
 */

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, LayoutGrid, Rows3, Minus, Plus } from 'lucide-react'
import type { CollageSettings, TemplateId, GridRatio, CollageFormat } from '../types'
import { FORMAT_OPTIONS } from '../types'
import { TEMPLATES, isTemplateUsable, type CollageLayout } from '../utils/layout'

interface Props {
  settings: CollageSettings
  onPatch: (patch: Partial<CollageSettings>) => void
  imageCount: number
  layout: CollageLayout | null
  onExport: () => void
  isExporting: boolean
}

const RATIOS: GridRatio[] = ['auto', '1:1', '4:3', '3:4', '16:9', '9:16']

const selectCls = 'w-full rounded border border-border-base bg-bg-base px-2 py-1.5 text-xs text-text-primary focus:border-border-focus focus:outline-none cursor-pointer'
const numCls = 'w-20 rounded border border-border-base bg-bg-base px-2 py-1 text-xs text-text-primary focus:border-border-focus focus:outline-none'

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 mt-4 text-[10px] font-semibold uppercase tracking-wider text-text-disabled first:mt-0">{children}</p>
}

function SliderRow({ label, value, min, max, onChange, disabled, title }: {
  label: string; value: number; min: number; max: number
  onChange: (v: number) => void; disabled?: boolean; title?: string
}) {
  return (
    <div className={`mb-2 flex items-center gap-2 ${disabled ? 'opacity-40' : ''}`} title={title}>
      <label className="w-14 shrink-0 text-xs text-text-secondary">{label}</label>
      <input
        type="range" min={min} max={max} value={value} disabled={disabled}
        onChange={(e) => onChange(parseInt(e.target.value))}
        className="min-w-0 flex-1 disabled:cursor-not-allowed"
      />
      <span className="w-8 shrink-0 text-right text-xs text-text-muted">{value}</span>
    </div>
  )
}

function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void
}) {
  return (
    <div className="flex rounded-md border border-border-base bg-bg-base p-0.5">
      {options.map((opt) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          aria-pressed={value === opt.value}
          className={`flex-1 cursor-pointer rounded px-2 py-1 text-xs font-medium transition-colors ${
            value === opt.value ? 'bg-primary/15 text-primary' : 'text-text-muted hover:text-text-primary'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

/** Long-edge field: free typing via a local draft, clamped on blur/Enter.
 *  Clamping on every keystroke would make values like 4096 impossible to type. */
function LongEdgeInput({ value, label, onCommit }: { value: number; label: string; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const n = Math.max(256, Math.min(16384, parseInt(draft) || 256))
    setDraft(String(n))
    onCommit(n)
  }
  return (
    <div className="mt-2 flex items-center gap-2">
      <label className="w-14 shrink-0 text-xs text-text-secondary">{label}</label>
      <input
        type="number" min={256} max={16384} step={128} value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
        className={numCls}
      />
      <span className="text-xs text-text-muted">px</span>
    </div>
  )
}

export function SettingsPanel({ settings, onPatch, imageCount, layout, onExport, isExporting }: Props) {
  const { t } = useTranslation()
  const s = settings
  const ui = (key: string, defaultValue: string, opts?: Record<string, unknown>) =>
    t(`modules.imageCollage.ui.${key}`, { defaultValue, ...opts })

  const tplLabel = (id: TemplateId): string => {
    const map: Record<TemplateId, string> = {
      'auto': ui('templateAuto', 'Auto grid'),
      '2-cols': ui('tpl2Cols', '2 side by side'),
      '2-rows': ui('tpl2Rows', '2 stacked'),
      '3-left': ui('tpl3Left', '3 — left feature'),
      '3-top': ui('tpl3Top', '3 — top feature'),
      '3-cols': ui('tpl3Cols', '3 columns'),
      '4-grid': ui('tpl4Grid', '4 — 2×2 grid'),
      '4-left': ui('tpl4Left', '4 — left feature'),
      '4-top': ui('tpl4Top', '4 — top feature'),
      '4-cols': ui('tpl4Cols', '4 columns'),
    }
    return map[id]
  }

  const qualityDisabled = s.format === 'png'
  const transparentDisabled = s.format === 'jpeg'

  return (
    <div className="flex h-full flex-col border-l border-border-subtle bg-bg-elevated/50">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {/* Mode tabs */}
        <div className="flex rounded-md border border-border-base bg-bg-base p-0.5">
          {([
            { mode: 'grid' as const, label: ui('modeGrid', 'Grid'), Icon: LayoutGrid },
            { mode: 'stitch' as const, label: ui('modeStitch', 'Stitch'), Icon: Rows3 },
          ]).map(({ mode, label, Icon }) => (
            <button
              key={mode}
              onClick={() => onPatch({ mode })}
              aria-pressed={s.mode === mode}
              className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                s.mode === mode ? 'bg-primary/15 text-primary' : 'text-text-muted hover:text-text-primary'
              }`}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {s.mode === 'grid' ? (
          <>
            <SectionLabel>{ui('sectionLayout', 'Layout')}</SectionLabel>

            {/* Template */}
            <label className="mb-1 block text-xs text-text-secondary">{ui('templateLabel', 'Template')}</label>
            <select
              value={s.template}
              onChange={(e) => onPatch({ template: e.target.value as TemplateId })}
              className={selectCls}
            >
              <option value="auto">{tplLabel('auto')}</option>
              {TEMPLATES.map((tpl) => {
                const usable = isTemplateUsable(tpl.id, imageCount)
                return (
                  <option key={tpl.id} value={tpl.id} disabled={!usable}>
                    {tplLabel(tpl.id)}{!usable ? ` (${ui('templateNeedMore', 'needs {{count}} images', { count: tpl.capacity })})` : ''}
                  </option>
                )
              })}
            </select>

            {/* Column stepper — auto grid only */}
            {s.template === 'auto' && (
              <div className="mt-2 flex items-center gap-2">
                <label className="w-14 shrink-0 text-xs text-text-secondary">{ui('colsLabel', 'Columns')}</label>
                <div className="flex items-center rounded border border-border-base bg-bg-base">
                  <button
                    onClick={() => onPatch({ cols: Math.max(1, s.cols - 1) })}
                    disabled={s.cols <= 1}
                    className="cursor-pointer px-2 py-1 text-text-muted hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-30"
                  ><Minus size={12} /></button>
                  <span className="w-6 text-center text-xs font-medium text-text-primary">{s.cols}</span>
                  <button
                    onClick={() => onPatch({ cols: Math.min(6, s.cols + 1) })}
                    disabled={s.cols >= 6}
                    className="cursor-pointer px-2 py-1 text-text-muted hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-30"
                  ><Plus size={12} /></button>
                </div>
              </div>
            )}

            {/* Canvas ratio */}
            <label className="mb-1 mt-2 block text-xs text-text-secondary">{ui('ratioLabel', 'Canvas ratio')}</label>
            <select
              value={s.ratio}
              onChange={(e) => onPatch({ ratio: e.target.value as GridRatio })}
              className={selectCls}
            >
              {RATIOS.map((r) => (
                <option key={r} value={r}>{r === 'auto' ? ui('ratioAuto', 'Auto') : r}</option>
              ))}
            </select>

            {/* Output long edge */}
            <LongEdgeInput value={s.longEdge} label={ui('longEdgeLabel', 'Long edge')} onCommit={(v) => onPatch({ longEdge: v })} />

            <SectionLabel>{ui('sectionSpacing', 'Spacing')}</SectionLabel>
            <SliderRow label={ui('gapLabel', 'Gap')} value={s.gap} min={0} max={100} onChange={(v) => onPatch({ gap: v })} />
            <SliderRow label={ui('marginLabel', 'Margin')} value={s.margin} min={0} max={100} onChange={(v) => onPatch({ margin: v })} />
            <SliderRow label={ui('radiusLabel', 'Corners')} value={s.radius} min={0} max={100} onChange={(v) => onPatch({ radius: v })} />

            {/* Fit mode */}
            <label className="mb-1 mt-1 block text-xs text-text-secondary">{ui('fitLabel', 'Cell fit')}</label>
            <Segmented
              options={[
                { value: 'cover' as const, label: ui('fitCover', 'Fill & crop') },
                { value: 'contain' as const, label: ui('fitContain', 'Fit whole') },
              ]}
              value={s.fit}
              onChange={(v) => onPatch({ fit: v })}
            />
          </>
        ) : (
          <>
            <SectionLabel>{ui('sectionLayout', 'Layout')}</SectionLabel>
            <label className="mb-1 block text-xs text-text-secondary">{ui('directionLabel', 'Direction')}</label>
            <Segmented
              options={[
                { value: 'vertical' as const, label: ui('dirVertical', 'Vertical') },
                { value: 'horizontal' as const, label: ui('dirHorizontal', 'Horizontal') },
              ]}
              value={s.direction}
              onChange={(v) => onPatch({ direction: v })}
            />
            <div className="mt-3">
              <SliderRow label={ui('stitchGapLabel', 'Gap')} value={s.stitchGap} min={0} max={100} onChange={(v) => onPatch({ stitchGap: v })} />
              <SliderRow label={ui('stitchMarginLabel', 'Margin')} value={s.stitchMargin} min={0} max={100} onChange={(v) => onPatch({ stitchMargin: v })} />
            </div>

            {/* Optional output cap — full resolution by default */}
            <label className="mt-3 flex cursor-pointer items-center gap-1.5 text-xs text-text-secondary">
              <input
                type="checkbox"
                checked={s.stitchLimit}
                onChange={(e) => onPatch({ stitchLimit: e.target.checked })}
              />
              {ui('stitchLimitLabel', 'Limit output long edge')}
            </label>
            {s.stitchLimit && (
              <LongEdgeInput value={s.longEdge} label={ui('longEdgeLabel', 'Long edge')} onCommit={(v) => onPatch({ longEdge: v })} />
            )}
            <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
              {ui('stitchHint', 'Images are scaled to a common edge without upscaling — gap 0 gives a truly seamless strip.')}
            </p>
            {s.stitchLimit && (
              <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
                {ui('stitchLimitHint', 'Shrinks only — never upscales beyond the original resolution.')}
              </p>
            )}
          </>
        )}

        <SectionLabel>{ui('sectionStyle', 'Background')}</SectionLabel>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={s.bg}
            onChange={(e) => onPatch({ bg: e.target.value })}
            className="h-7 w-10 cursor-pointer rounded border border-border-base bg-bg-base p-0.5"
            title={ui('bgLabel', 'Background color')}
          />
          <span className="text-xs text-text-muted">{s.bg}</span>
          <div className="flex-1" />
          <label
            className={`flex cursor-pointer items-center gap-1.5 text-xs text-text-secondary ${transparentDisabled ? 'cursor-not-allowed opacity-40' : ''}`}
            title={transparentDisabled ? ui('transparentPngOnly', 'Transparency requires PNG or WebP output') : undefined}
          >
            <input
              type="checkbox"
              checked={s.transparent && !transparentDisabled}
              disabled={transparentDisabled}
              onChange={(e) => onPatch({ transparent: e.target.checked })}
            />
            {ui('transparentLabel', 'Transparent')}
          </label>
        </div>

        <SectionLabel>{ui('sectionExport', 'Export')}</SectionLabel>
        <label className="mb-1 block text-xs text-text-secondary">{ui('formatLabel', 'Format')}</label>
        <select
          value={s.format}
          onChange={(e) => onPatch({ format: e.target.value as CollageFormat })}
          className={selectCls}
        >
          {FORMAT_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>

        <div className="mt-2">
          <SliderRow
            label={ui('qualityLabel', 'Quality')}
            value={s.quality} min={10} max={100}
            onChange={(v) => onPatch({ quality: v })}
            disabled={qualityDisabled}
            title={qualityDisabled ? ui('qualityLossless', 'PNG is lossless — quality does not apply') : undefined}
          />
        </div>

        {layout && (
          <p className="mt-1 text-[11px] text-text-muted">
            {ui('exportSize', 'Output')}: <span className="font-medium text-text-secondary">{layout.canvasW} × {layout.canvasH} px</span>
          </p>
        )}
      </div>

      {/* Export action */}
      <div className="shrink-0 border-t border-border-subtle px-4 py-3">
        <button
          onClick={onExport}
          disabled={!layout || isExporting}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download size={14} />
          {isExporting ? ui('exporting', 'Exporting…') : ui('exportBtn', 'Export Collage')}
        </button>
      </div>
    </div>
  )
}