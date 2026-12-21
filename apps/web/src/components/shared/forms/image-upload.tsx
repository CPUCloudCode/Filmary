'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ImagePlus, Minus, Plus, Trash2 } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { useActions } from '../../../lib/hooks';
import { useI18n } from '../../../i18n';
import { useToast } from '../feedback/toast';

type Kind = 'avatar' | 'banner';
type CropKind = Kind | 'cover' | 'square' | 'portrait';
/** Output size per kind; book covers are 2:3 like printed books. */
export const cropOutput: Record<CropKind, { width: number; height: number; min: number }> = {
  avatar: { width: 512, height: 512, min: 64 },
  banner: { width: 1800, height: 450, min: 320 },
  cover: { width: 600, height: 900, min: 150 },
  /** Character pictures. */
  square: { width: 600, height: 600, min: 150 },
  /** Author photos. */
  portrait: { width: 600, height: 800, min: 150 },
};
const output = cropOutput;
async function encode(canvas: HTMLCanvasElement): Promise<Blob> {
  const as = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  // Safari may not encode WebP and silently returns PNG; JPEG keeps such files small.
  const webp = await as('image/webp', 0.86);
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await as('image/jpeg', 0.88);
  if (!jpeg) throw new Error('encode');
  return jpeg;
}
export function Cropper({
  kind,
  image,
  onCancel,
  onSave,
  busy,
}: {
  kind: CropKind;
  image: HTMLImageElement;
  onCancel: () => void;
  onSave: (blob: Blob) => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      setSize({ width: rect.width, height: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const base = size.width
    ? Math.max(size.width / image.naturalWidth, size.height / image.naturalHeight)
    : 1;
  const scale = base * zoom;
  const clamp = (x: number, y: number) => ({
    x: Math.min(0, Math.max(size.width - image.naturalWidth * scale, x)),
    y: Math.min(0, Math.max(size.height - image.naturalHeight * scale, y)),
  });
  // Start centred once the frame size is known.
  useEffect(() => {
    if (!size.width) return;
    setOffset(
      clamp(
        (size.width - image.naturalWidth * base) / 2,
        (size.height - image.naturalHeight * base) / 2,
      ),
    );
  }, [size.width, size.height, image]);
  function changeZoom(next: number) {
    const value = Math.min(4, Math.max(1, next));
    // Zoom around the frame centre.
    const cx = size.width / 2;
    const cy = size.height / 2;
    const ratio = value / zoom;
    setZoom(value);
    setOffset(clamp(cx - (cx - offset.x) * ratio, cy - (cy - offset.y) * ratio));
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    setOffset(
      clamp(
        drag.current.ox + event.clientX - drag.current.x,
        drag.current.oy + event.clientY - drag.current.y,
      ),
    );
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 40 : 10;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const delta = moves[event.key];
    if (delta) {
      event.preventDefault();
      setOffset(clamp(offset.x + delta[0], offset.y + delta[1]));
    } else if (event.key === '+' || event.key === '=') changeZoom(zoom + 0.1);
    else if (event.key === '-') changeZoom(zoom - 0.1);
  }
  async function save() {
    const target = output[kind];
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      image,
      -offset.x / scale,
      -offset.y / scale,
      size.width / scale,
      size.height / scale,
      0,
      0,
      target.width,
      target.height,
    );
    onSave(await encode(canvas));
  }
  return (
    <div className="cropper">
      <div
        ref={frame}
        className={'crop-frame crop-' + kind}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={key}
        tabIndex={0}
        role="group"
        aria-label={t('upload.cropHint')}
      >
        <img
          src={image.src}
          alt=""
          draggable={false}
          style={{
            width: image.naturalWidth * scale,
            height: image.naturalHeight * scale,
            transform: 'translate(' + offset.x + 'px,' + offset.y + 'px)',
          }}
        />
        {kind === 'avatar' && <span className="crop-round" aria-hidden="true" />}
      </div>
      <p className="field-hint">{t('upload.cropHint')}</p>
      <div className="crop-zoom">
        <button
          type="button"
          className="icon-button small"
          onClick={() => changeZoom(zoom - 0.2)}
          aria-label={t('upload.zoomOut')}
        >
          <Minus size={15} />
        </button>
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={zoom}
          onChange={(event) => changeZoom(Number(event.target.value))}
          aria-label={t('upload.zoom')}
        />
        <button
          type="button"
          className="icon-button small"
          onClick={() => changeZoom(zoom + 0.2)}
          aria-label={t('upload.zoomIn')}
        >
          <Plus size={15} />
        </button>
      </div>
      <div className="button-row end">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button onClick={() => void save()} disabled={busy || !size.width}>
          {busy ? t('common.saving') : t('upload.apply')}
        </Button>
      </div>
    </div>
  );
}
/**
 * Choose, crop and upload a profile picture or banner. Other owners of a picture (for example a
 * community) pass their own upload and remove handlers plus fitting texts.
 */
export function ImageUpload({
  kind,
  current,
  label,
  hint,
  savedMessage,
  onUpload,
  onRemove,
}: {
  kind: Kind;
  current: string | null;
  label: string;
  hint?: string;
  savedMessage?: string;
  onUpload?: (blob: Blob) => Promise<unknown>;
  onRemove?: () => Promise<unknown>;
}) {
  const { t, error: describe } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image.src);
    },
    [image],
  );
  function pick(file: File | undefined) {
    setProblem('');
    if (!file) return;
    // Some systems report no MIME type; the file extension is the fallback, decoding decides.
    const typed = /^image\/(png|jpe?g|pjpeg|webp|gif|avif)$/.test(file.type);
    const named = !file.type && /\.(png|jpe?g|jfif|webp|gif|avif)$/i.test(file.name);
    if ((!typed && !named) || file.size > 20 * 1024 * 1024) {
      setProblem(t('upload.typeError'));
      return;
    }
    const element = new Image();
    element.onload = () => {
      if (Math.min(element.naturalWidth, element.naturalHeight) < output[kind].min) {
        setProblem(t('upload.tooSmall', { size: output[kind].min }));
        URL.revokeObjectURL(element.src);
        return;
      }
      setImage(element);
    };
    element.onerror = () => {
      URL.revokeObjectURL(element.src);
      setProblem(t('upload.readError'));
    };
    element.src = URL.createObjectURL(file);
  }
  async function save(blob: Blob) {
    setBusy(true);
    try {
      await (onUpload ? onUpload(blob) : actions.uploadImage(kind, blob));
      toast(
        savedMessage ?? (kind === 'avatar' ? t('upload.avatarSaved') : t('upload.bannerSaved')),
      );
      setImage(null);
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await (onRemove ? onRemove() : actions.removeImage(kind));
      toast(t('upload.removed'));
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={'upload upload-' + kind}>
      <span className="field-label">{label}</span>
      <div className="upload-row">
        <button
          type="button"
          className="upload-preview"
          onClick={() => input.current?.click()}
          aria-label={t('upload.choose')}
        >
          {current ? <img src={current} alt="" /> : <ImagePlus size={22} />}
        </button>
        <div className="upload-actions">
          <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
            <ImagePlus size={15} /> {current ? t('upload.replace') : t('upload.choose')}
          </Button>
          {current && (
            <Button variant="danger" size="sm" onClick={() => void remove()} disabled={busy}>
              <Trash2 size={15} /> {t('common.remove')}
            </Button>
          )}
          <p className="field-hint">
            {hint ?? (kind === 'avatar' ? t('upload.avatarHint') : t('upload.bannerHint'))}
          </p>
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      <Dialog
        open={!!image}
        onOpenChange={(open) => !open && !busy && setImage(null)}
        title={kind === 'avatar' ? t('upload.avatarTitle') : t('upload.bannerTitle')}
        size={kind === 'avatar' ? 'sm' : 'lg'}
      >
        {image && (
          <Cropper
            kind={kind}
            image={image}
            busy={busy}
            onCancel={() => setImage(null)}
            onSave={(blob) => void save(blob)}
          />
        )}
      </Dialog>
    </div>
  );
}
