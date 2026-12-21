'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Check, Pipette } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../../i18n';
import { accentProps, contrast, typeColorValue } from '../../../lib/community-accent';

type Hsv = { h: number; s: number; v: number };
const HEX = /^#[0-9a-f]{6}$/;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function hexToRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)) as [
    number,
    number,
    number,
  ];
}
function rgbToHex(rgb: number[]) {
  return '#' + rgb.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('');
}
function hsvToHex({ h, s, v }: Hsv) {
  const saturation = s / 100;
  const value = v / 100;
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return (value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return rgbToHex([channel(5), channel(3), channel(1)]);
}
/** Keeps the previous hue for greys, where it is undefined, so the hue slider does not jump. */
function hexToHsv(hex: string, hue = 0): Hsv {
  const [r, g, b] = hexToRgb(hex).map((part) => part / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = hue;
  if (delta > 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : (delta / max) * 100, v: max * 100 };
}
/** Resolves a CSS colour expression (e.g. a palette variable) to #rrggbb for the starting point. */
function cssToHex(expression: string, scope: Element | null) {
  if (HEX.test(expression)) return expression;
  const probe = document.createElement('span');
  probe.style.color = expression;
  probe.style.display = 'none';
  (scope ?? document.body).appendChild(probe);
  const match = getComputedStyle(probe).color.match(/[\d.]+/g);
  probe.remove();
  return match && match.length >= 3 ? rgbToHex(match.slice(0, 3).map(Number)) : '#7c6cff';
}
/** Label colour that stays readable on a swatch of the given colour. */
export function onColor(hex: string) {
  const rgb = hexToRgb(hex);
  return contrast(rgb, [255, 255, 255]) >= contrast(rgb, [17, 19, 24]) ? '#ffffff' : '#111318';
}

type EyeDropperApi = new () => { open: () => Promise<{ sRGBHex: string }> };

/**
 * The swatch after the palette: a colour wheel while no own colour is chosen, otherwise the own
 * colour with a check. It opens the picker panel, which the caller places below the swatches.
 */
export function CustomColorSwatch({
  value,
  open,
  controls,
  onToggle,
  className,
  disabled,
}: {
  /** The own colour while it is selected, otherwise null. */
  value: string | null;
  open: boolean;
  /** Id of the picker panel. */
  controls: string;
  onToggle: () => void;
  /** Size class of the neighbouring swatches. */
  className: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const label = value
    ? t('color.customCurrent', { value: value.toUpperCase() })
    : t('color.customChoose');
  return (
    <button
      type="button"
      className={className + ' custom-swatch' + (value ? ' is-on' : '')}
      style={value ? ({ '--custom-swatch': value, color: onColor(value) } as CSSProperties) : {}}
      aria-label={label}
      title={label}
      aria-expanded={open}
      aria-controls={controls}
      disabled={disabled}
      onClick={onToggle}
    >
      {value ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : <Pipette size={14} />}
    </button>
  );
}

/**
 * Picker panel: saturation/brightness area, hue slider, hex field and (where the browser offers
 * it) a screen eyedropper. Changes stay a draft until applied, so nothing is saved while dragging.
 */
export function ColorPicker({
  id,
  value,
  fallback,
  preview,
  busy,
  onApply,
  onCancel,
}: {
  id: string;
  /** The current own colour, if any. */
  value: string | null;
  /** CSS colour to start from when there is no own colour yet (e.g. the current palette entry). */
  fallback: string;
  /** Profile colour previews text and a button; media types preview a bar and an icon. */
  preview: 'accent' | 'type';
  busy?: boolean;
  onApply: (hex: `#${string}`) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value ?? '#7c6cff'));
  const [text, setText] = useState(value?.toUpperCase() ?? '');
  const [dropper, setDropper] = useState<EyeDropperApi | null>(null);
  const hex = hsvToHex(hsv);
  useEffect(() => {
    if (!value) {
      const start = cssToHex(fallback, root.current);
      setHsv(hexToHsv(start));
      setText(start.toUpperCase());
    }
    const api = (window as unknown as { EyeDropper?: EyeDropperApi }).EyeDropper;
    if (api) setDropper(() => api);
    area.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // Only when the panel opens; later changes are the user's draft.
  }, []);
  const set = (next: Hsv) => {
    setHsv(next);
    setText(hsvToHex(next).toUpperCase());
  };
  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    set({
      h: hsv.h,
      s: clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100),
      v: clamp(100 - ((event.clientY - rect.top) / rect.height) * 100, 0, 100),
    });
  };
  const areaKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 1;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const delta = move[event.key];
    if (!delta) return;
    event.preventDefault();
    set({ h: hsv.h, s: clamp(hsv.s + delta[0], 0, 100), v: clamp(hsv.v + delta[1], 0, 100) });
  };
  const typed = (raw: string) => {
    const cleaned = raw.trim().replace(/^#?/, '#').slice(0, 7);
    setText(cleaned.toUpperCase());
    const lower = cleaned.toLowerCase();
    if (HEX.test(lower)) setHsv(hexToHsv(lower, hsv.h));
  };
  const textValid = HEX.test(text.toLowerCase());
  const apply = () => onApply(hex as `#${string}`);
  return (
    <div
      ref={root}
      id={id}
      className="color-picker"
      role="group"
      aria-label={t('color.custom')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="cp-controls">
        <div
          ref={area}
          className="cp-area"
          role="slider"
          tabIndex={0}
          aria-label={t('color.area')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(hsv.s)}
          aria-valuetext={t('color.areaValue', {
            s: Math.round(hsv.s),
            v: Math.round(hsv.v),
          })}
          style={{ '--cp-hue': hsv.h, '--cp-color': hex } as CSSProperties}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.focus({ preventScroll: true });
            fromPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event);
          }}
          onKeyDown={areaKey}
        >
          <span className="cp-thumb" style={{ left: hsv.s + '%', top: 100 - hsv.v + '%' }} />
        </div>
        <input
          type="range"
          className="cp-hue"
          min={0}
          max={359}
          step={1}
          value={Math.round(hsv.h) % 360}
          aria-label={t('color.hue')}
          aria-valuetext={Math.round(hsv.h) + '°'}
          style={{ '--cp-color': hsvToHex({ h: hsv.h, s: 100, v: 100 }) } as CSSProperties}
          onChange={(event) => set({ ...hsv, h: Number(event.target.value) })}
        />
      </div>
      <div className="cp-side">
        <div className="cp-input-row">
          <span className="cp-chip" style={{ background: hex }} aria-hidden="true" />
          <label className="cp-hex">
            <span className="sr-only">{t('color.hex')}</span>
            <input
              value={text}
              maxLength={7}
              spellCheck={false}
              autoComplete="off"
              inputMode="text"
              aria-invalid={!textValid}
              aria-describedby={textValid ? undefined : id + '-hex-error'}
              onChange={(event) => typed(event.target.value)}
              onBlur={() => setText(hex.toUpperCase())}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && textValid) {
                  event.preventDefault();
                  apply();
                }
              }}
            />
          </label>
          {dropper && (
            <button
              type="button"
              className="icon-button cp-dropper"
              aria-label={t('color.eyedropper')}
              title={t('color.eyedropper')}
              onClick={() => {
                new dropper()
                  .open()
                  .then((result) => {
                    const picked = result.sRGBHex.toLowerCase();
                    if (HEX.test(picked)) set(hexToHsv(picked, hsv.h));
                  })
                  .catch(() => {
                    /* Cancelled with Escape. */
                  });
              }}
            >
              <Pipette size={16} />
            </button>
          )}
        </div>
        {!textValid && (
          <p id={id + '-hex-error'} className="cp-error" role="status">
            {t('color.invalidHex')}
          </p>
        )}
        <div className="cp-preview" aria-hidden="true">
          <span className="cp-preview-label">{t('color.preview')}</span>
          {preview === 'accent' ? (
            <div className="cp-preview-accent" {...accentProps(hex as `#${string}`)}>
              <span className="cp-preview-button">{t('color.previewButton')}</span>
              <span className="cp-preview-link">{t('color.previewLink')}</span>
            </div>
          ) : (
            <div
              className="cp-preview-type"
              style={{ '--type': typeColorValue(hex as `#${string}`) } as CSSProperties}
            >
              <span className="cp-preview-bar">
                <span />
              </span>
              <span className="cp-preview-dot" />
            </div>
          )}
        </div>
        <p className="cp-hint">{t(preview === 'accent' ? 'color.accentHint' : 'color.typeHint')}</p>
        <div className="cp-actions">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" onClick={apply} disabled={busy}>
            {t('color.apply')}
          </Button>
        </div>
      </div>
    </div>
  );
}
