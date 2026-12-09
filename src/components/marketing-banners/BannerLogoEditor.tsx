import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { LogoShadow } from '../../features/marketing-banners/bannerStyle.ts'
import type { ResolvedMarketingBanner } from '../../features/marketing-banners/catalog.ts'
import {
  MIN_LOGO_WIDTH_PERCENT,
  defaultLogoLayout,
  logoLayoutRect,
  maxLogoWidthPercent,
  moveLogoLayout,
  nudgeLogoLayout,
  resizeLogoLayoutAround,
  resizeLogoLayoutFromCorner,
  sameLogoLayout,
  type BannerLogoLayout,
  type LayoutSize,
  type ResizeCorner,
} from '../../features/marketing-banners/logoLayout.ts'
import { nudgeStep } from '../../features/marketing-banners/placement.ts'
import { drawMarketingBanner, loadCachedImage, type BannerCta } from '../../features/marketing-banners/renderBanner.ts'

type BannerLogoEditorProps = {
  banner: ResolvedMarketingBanner
  logoUrl: string
  /** The dealer's saved layout for this banner, or null while the logo is at the suggested position. */
  layout: BannerLogoLayout | null
  onLayoutChange: (layout: BannerLogoLayout | null) => void
  /** Button colors and logo shadow, drawn by the same routine as the downloads. */
  cta?: BannerCta | null
  shadow?: LogoShadow | null
  /** Where the Logo size slider and Reset Position go (the dialog's Logo group). Inline under the banner when absent. */
  controlsTarget?: HTMLElement | null
}

type Loaded = {
  templateUrl: string
  logoUrl: string
  template: HTMLImageElement
  logo: HTMLImageElement
}

type DragState = {
  mode: 'move' | ResizeCorner
  pointerId: number
  startX: number
  startY: number
  origin: BannerLogoLayout
  last: BannerLogoLayout
}

type StageBox = { left: number; top: number; width: number; height: number }

const CORNERS: ResizeCorner[] = ['nw', 'ne', 'sw', 'se']

function describe(layout: BannerLogoLayout) {
  return `Logo center ${Math.round(layout.centerX)}% from the left and ${Math.round(layout.centerY)}% from the top, ${Math.round(layout.width)}% of the banner width.`
}

/**
 * Preview of one banner with a draggable, resizable logo. Everything is measured live from the canvas, so a
 * different popup size, a window resize, or a rotated phone never changes the stored coordinates: they are
 * percentages of the template. The outline and handles are plain page elements and are never drawn into the
 * canvas, so they cannot appear in a download.
 */
export function BannerLogoEditor({ banner, logoUrl, layout, onLayoutChange, cta = null, shadow = null, controlsTarget = null }: BannerLogoEditorProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [draft, setDraft] = useState<BannerLogoLayout | null>(null)
  const [dragging, setDragging] = useState(false)
  const [box, setBox] = useState<StageBox | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<DragState | null>(null)
  const latest = useRef({ layout, onLayoutChange, placement: banner.placement })
  useLayoutEffect(() => {
    latest.current = { layout, onLayoutChange, placement: banner.placement }
  })
  const loadedRef = useRef<Loaded | null>(null)
  const sliderId = useId()

  useEffect(() => {
    let current = true
    void Promise.all([loadCachedImage(banner.imageUrl), loadCachedImage(logoUrl)]).then(([template, logo]) => {
      if (!current) return
      const previous = loadedRef.current
      // Switching logo versions keeps the logo where it is and as wide as it is. If it was still at the suggested
      // position, pin that position first so a different-shaped logo does not jump.
      if (previous && previous.logoUrl !== logoUrl && !latest.current.layout && previous.logo.naturalWidth > 0 && previous.logo.naturalHeight > 0) {
        latest.current.onLayoutChange(defaultLogoLayout(latest.current.placement, previous.template.naturalWidth, previous.template.naturalHeight, previous.logo.naturalWidth, previous.logo.naturalHeight))
      }
      const next = { templateUrl: banner.imageUrl, logoUrl, template, logo }
      loadedRef.current = next
      setLoaded(next)
      setStatus('ready')
    }).catch((error: unknown) => {
      if (!current) return
      console.error('Failed to render marketing banner preview.', error)
      setStatus('error')
    })
    return () => { current = false }
  }, [banner.imageUrl, logoUrl])

  const size: LayoutSize | null = loaded && loaded.logo.naturalWidth > 0 && loaded.logo.naturalHeight > 0
    ? { templateWidth: loaded.template.naturalWidth, templateHeight: loaded.template.naturalHeight, aspect: loaded.logo.naturalWidth / loaded.logo.naturalHeight }
    : null
  const defaultLayout = loaded && size
    ? defaultLogoLayout(banner.placement, size.templateWidth, size.templateHeight, loaded.logo.naturalWidth, loaded.logo.naturalHeight)
    : null
  const shown = draft ?? layout ?? defaultLayout

  // The one drawing routine shared with the downloads, at the template's native pixel size.
  const look = useRef({ cta, shadow })
  useLayoutEffect(() => {
    look.current = { cta, shadow }
  })
  const lookKey = `${cta ? `${cta.colors.fill}:${cta.colors.ink}` : ''}|${shadow ? `${shadow.strength}:${shadow.offsetX}:${shadow.offsetY}:${shadow.blur}` : ''}`
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !loaded) return
    drawMarketingBanner({ canvas, template: loaded.template, logo: loaded.logo, placement: banner.placement, logoLayout: draft ?? layout, format: 'png', cta: look.current.cta, shadow: look.current.shadow })
  }, [loaded, banner.placement, draft, layout, lookKey])

  // Keep the outline glued to the canvas whatever the popup does around it.
  const measure = useCallback(() => {
    const stage = stageRef.current
    const canvas = canvasRef.current
    if (!stage || !canvas) return
    const stageRect = stage.getBoundingClientRect()
    const canvasRect = canvas.getBoundingClientRect()
    setBox((previous) => {
      const next = { left: canvasRect.left - stageRect.left, top: canvasRect.top - stageRect.top, width: canvasRect.width, height: canvasRect.height }
      return previous && previous.left === next.left && previous.top === next.top && previous.width === next.width && previous.height === next.height ? previous : next
    })
  }, [])

  useLayoutEffect(() => {
    measure()
    const stage = stageRef.current
    const canvas = canvasRef.current
    if (!stage || !canvas) return
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(stage)
    observer?.observe(canvas)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure, loaded])

  const commit = useCallback((next: BannerLogoLayout) => {
    if (!sameLogoLayout(next, latest.current.layout)) latest.current.onLayoutChange(next)
  }, [])

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!size || !shown) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const corner = (event.target as HTMLElement).closest<HTMLElement>('[data-corner]')?.dataset.corner as ResizeCorner | undefined
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.focus({ preventScroll: true })
    drag.current = { mode: corner ?? 'move', pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin: shown, last: shown }
    setDragging(true)
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    const canvas = canvasRef.current
    if (!state || !size || !canvas || event.pointerId !== state.pointerId) return
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0) return
    // Screen distance back to template pixels, measured now, so resizing the window mid-drag stays correct.
    const pixelsPerScreenPixel = size.templateWidth / rect.width
    const dx = (event.clientX - state.startX) * pixelsPerScreenPixel
    const dy = (event.clientY - state.startY) * pixelsPerScreenPixel
    const next = state.mode === 'move'
      ? moveLogoLayout(state.origin, dx, dy, size)
      : resizeLogoLayoutFromCorner(state.origin, state.mode, dx, dy, size)
    state.last = next
    setDraft(next)
  }

  function endDrag(event: PointerEvent<HTMLDivElement>, keep: boolean) {
    const state = drag.current
    if (!state || event.pointerId !== state.pointerId) return
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    setDragging(false)
    if (keep) commit(state.last)
    setDraft(null)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!size || !shown || event.ctrlKey || event.metaKey) return
    const step = nudgeStep(event)
    let next: BannerLogoLayout | null = null
    if (event.key === 'ArrowLeft') next = nudgeLogoLayout(shown, -step, 0, size)
    else if (event.key === 'ArrowRight') next = nudgeLogoLayout(shown, step, 0, size)
    else if (event.key === 'ArrowUp') next = nudgeLogoLayout(shown, 0, -step, size)
    else if (event.key === 'ArrowDown') next = nudgeLogoLayout(shown, 0, step, size)
    else if (event.key === '+' || event.key === '=') next = resizeLogoLayoutAround(shown, shown.width + step * 2, size)
    else if (event.key === '-' || event.key === '_') next = resizeLogoLayoutAround(shown, shown.width - step * 2, size)
    if (!next) return
    event.preventDefault()
    commit(next)
  }

  const frame = size && shown && box
    ? logoLayoutRect(shown, size, 1)
    : null
  // Very small logos keep small touch targets on their handles so the logo itself can still be grabbed.
  const compact = Boolean(frame && box && size && (frame.width / size.templateWidth) * box.width < 72)
  const maxWidth = size ? maxLogoWidthPercent(size) : 100
  const enlarged = Boolean(loaded && frame && frame.width > loaded.logo.naturalWidth + 0.5)
  // Shown as a scale of the suggested size: 100% is where the template puts the logo.
  const scale = shown && defaultLayout && defaultLayout.width > 0 ? Math.round((shown.width / defaultLayout.width) * 100) : null
  const controls = (
    <div className="mbl-logo-controls">
      <label className="mbl-logo-size" htmlFor={sliderId}>
        <span>Logo size</span>
        <input
          id={sliderId}
          type="range"
          min={MIN_LOGO_WIDTH_PERCENT}
          max={Math.round(maxWidth * 10) / 10}
          step={0.5}
          disabled={!size || !shown}
          value={shown ? Math.min(shown.width, maxWidth) : MIN_LOGO_WIDTH_PERCENT}
          aria-valuetext={shown ? `${scale ?? Math.round(shown.width)}% of the suggested size, ${Math.round(shown.width)}% of the banner width` : undefined}
          onChange={(event) => {
            if (!size || !shown) return
            commit(resizeLogoLayoutAround(shown, Number(event.target.value), size))
          }}
        />
        <output className="mbl-logo-size__value" htmlFor={sliderId} aria-hidden="true">{scale === null ? '–' : `${scale}%`}</output>
      </label>
      <button className="button button--outline" type="button" disabled={!layout && !draft} onClick={() => onLayoutChange(null)}>Reset Position</button>
    </div>
  )

  return (
    <div className="mbl-logo-editor">
      <p className="mbl-logo-editor__hint">
        <svg className="mbl-logo-editor__icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M10 2l3 3h-2v4h4V7l3 3-3 3v-2h-4v4h2l-3 3-3-3h2v-4H5v2l-3-3 3-3v2h4V5H7l3-3z" fill="currentColor" />
        </svg>
        <span>Drag your logo to reposition it. Use the handles to resize.</span>
      </p>
      <div className={`mbl-logo-stage${dragging ? ' is-dragging' : ''}`} ref={stageRef}>
        <div className="mbl-logo-stage__art" style={{ aspectRatio: `${banner.width} / ${banner.height}` }}>
          <canvas ref={canvasRef} role="img" aria-label={`${banner.headline} with the selected logo`} />
          {status === 'loading' ? <p className="mbl-canvas-status" role="status">Rendering preview…</p> : null}
          {status === 'error' ? <p className="mbl-canvas-status" role="alert">This preview could not be rendered.</p> : null}
        </div>
        {frame && box ? (
          <div className="mbl-logo-overlay" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
            <div
              className={`mbl-logo-frame${compact ? ' mbl-logo-frame--compact' : ''}`}
              style={{
                left: `${(frame.x / (size?.templateWidth ?? 1)) * 100}%`,
                top: `${(frame.y / (size?.templateHeight ?? 1)) * 100}%`,
                width: `${(frame.width / (size?.templateWidth ?? 1)) * 100}%`,
                height: `${(frame.height / (size?.templateHeight ?? 1)) * 100}%`,
              }}
              tabIndex={0}
              role="group"
              aria-label="Logo position and size. Arrow keys move the logo. Plus and minus resize it."
              data-testid="logo-frame"
              onPointerDown={beginDrag}
              onPointerMove={moveDrag}
              onPointerUp={(event) => endDrag(event, true)}
              onPointerCancel={(event) => endDrag(event, false)}
              onKeyDown={onKeyDown}
            >
              {CORNERS.map((corner) => <span key={corner} className={`mbl-logo-handle mbl-logo-handle--${corner}`} data-corner={corner} aria-hidden="true" />)}
            </div>
          </div>
        ) : null}
      </div>
      {controlsTarget ? createPortal(controls, controlsTarget) : controls}
      {enlarged ? <p className="mbl-help" role="status">This is larger than the logo file, so it may look soft in the download.</p> : null}
      <p className="sr-only" role="status" aria-live="polite">{layout && !dragging ? describe(layout) : ''}</p>
    </div>
  )
}
