'use client';
import { useCallback, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { Download, FileText, Image as ImageIcon, Paperclip, X } from 'lucide-react';
import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_ATTACHMENTS_PER_MESSAGE,
  supportAttachmentTypes,
  type SupportAttachment,
  type SupportAttachmentType,
} from '@taleshelf/contracts';
import { ApiError } from '@taleshelf/ui/api';
import { useSupport } from './session';
import { usePortalI18n, useT } from './i18n';
import { Spinner, cx } from './ui';

const textExtensions = ['txt', 'log', 'text', 'csv', 'json', 'md'];
const accept = [...supportAttachmentTypes, ...textExtensions.map((e) => '.' + e)].join(',');

/** Browsers report logs, CSV or JSON differently (or not at all); all of them go as text. */
function typeOf(file: File): SupportAttachmentType | null {
  const declared = file.type.toLowerCase();
  const known = supportAttachmentTypes.find((t) => t === declared);
  if (known) return known;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (
    textExtensions.includes(extension) ||
    declared.startsWith('text/') ||
    declared === 'application/json'
  )
    return 'text/plain';
  return null;
}

export function formatSize(bytes: number, intl: string) {
  const format = (value: number, unit: string) =>
    new Intl.NumberFormat(intl, { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value) +
    ' ' +
    unit;
  if (bytes < 1024) return format(bytes, 'B');
  if (bytes < 1024 * 1024) return format(bytes / 1024, 'KB');
  return format(bytes / 1024 / 1024, 'MB');
}

const fileUrl = (id: string, download = false) =>
  '/api/support/attachments/' + id + (download ? '?download' : '');

type Draft = { key: string; name: string; size: number; file?: SupportAttachment };

/**
 * Files for one request or reply: each is uploaded right away, the form sends only the ids.
 * Removing a file before sending deletes the upload again.
 */
export function useAttachmentDraft() {
  const { session, toast } = useSupport();
  const { t, error } = usePortalI18n();
  const [items, setItems] = useState<Draft[]>([]);
  const count = useRef(0);
  const add = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const room = SUPPORT_ATTACHMENTS_PER_MESSAGE - count.current;
      if (files.length > room)
        toast(
          t('Höchstens {count} Dateien pro Nachricht.', {
            count: SUPPORT_ATTACHMENTS_PER_MESSAGE,
          }),
          'error',
        );
      for (const file of files.slice(0, Math.max(0, room))) {
        const type = typeOf(file);
        if (!type) {
          toast(t('Erlaubt sind Bilder (PNG, JPEG, WebP), PDF und Textdateien.'), 'error');
          continue;
        }
        if (file.size > SUPPORT_ATTACHMENT_MAX_BYTES) {
          toast(t('Die Datei ist zu groß (höchstens 5 MB).'), 'error');
          continue;
        }
        if (!file.size) continue;
        const key = Math.random().toString(36).slice(2);
        count.current += 1;
        setItems((list) => [...list, { key, name: file.name || t('Bild'), size: file.size }]);
        try {
          const response = await fetch(
            '/api/support/attachments?name=' + encodeURIComponent(file.name || 'Bild.png'),
            {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'content-type': type,
                ...(session.csrfToken ? { 'x-csrf-token': session.csrfToken } : {}),
              },
              body: file,
            },
          );
          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
              message?: string;
            } | null;
            throw new ApiError(payload?.message ?? 'HTTP ' + response.status, response.status);
          }
          const uploaded = (await response.json()) as SupportAttachment;
          setItems((list) =>
            list.map((item) => (item.key === key ? { ...item, file: uploaded } : item)),
          );
        } catch (failure) {
          count.current -= 1;
          setItems((list) => list.filter((item) => item.key !== key));
          toast(error(failure), 'error');
        }
      }
    },
    [session.csrfToken, t, toast, error],
  );
  const remove = useCallback(
    (key: string) => {
      setItems((list) => {
        const item = list.find((x) => x.key === key);
        if (item?.file)
          void fetch('/api/support/attachments/' + item.file.id, {
            method: 'DELETE',
            credentials: 'same-origin',
            headers: session.csrfToken ? { 'x-csrf-token': session.csrfToken } : {},
          });
        if (item) count.current -= 1;
        return list.filter((x) => x.key !== key);
      });
    },
    [session.csrfToken],
  );
  /** After sending: the uploads now belong to the request, nothing to delete. */
  const clear = useCallback(() => {
    count.current = 0;
    setItems([]);
  }, []);
  const ids = items.flatMap((item) => (item.file ? [item.file.id] : []));
  const uploading = items.some((item) => !item.file);
  /** Screenshots pasted into the text field become attachments. */
  const onPaste = useCallback(
    (event: ClipboardEvent) => {
      const files = [...event.clipboardData.files];
      if (!files.length) return;
      event.preventDefault();
      void add(files);
    },
    [add],
  );
  return { items, ids, uploading, add, remove, clear, onPaste };
}
export type AttachmentDraft = ReturnType<typeof useAttachmentDraft>;

export function AttachmentPicker({
  draft,
  disabled = false,
}: {
  draft: AttachmentDraft;
  disabled?: boolean;
}) {
  const t = useT();
  const { intl } = usePortalI18n();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const full = draft.items.length >= SUPPORT_ATTACHMENTS_PER_MESSAGE;
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (!disabled) void draft.add([...event.dataTransfer.files]);
  };
  return (
    <div
      className={cx('sp-attach', over && 'is-over')}
      onDragOver={(event) => {
        if (disabled || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      {draft.items.length > 0 && (
        <ul className="sp-attach-list" aria-label={t('Anhänge')}>
          {draft.items.map((item) => (
            <li key={item.key} className={cx('sp-attach-item', !item.file && 'is-busy')}>
              {item.file?.mime.startsWith('image/') ? (
                <img src={fileUrl(item.file.id)} alt="" className="sp-attach-thumb" />
              ) : (
                <span className="sp-attach-icon" aria-hidden="true">
                  {item.file ? <FileText size={16} /> : <Spinner size={14} />}
                </span>
              )}
              <span className="sp-attach-name" title={item.name}>
                {item.file?.name ?? item.name}
              </span>
              <span className="sp-attach-size">
                {item.file ? formatSize(item.size, intl) : t('Wird hochgeladen …')}
              </span>
              <button
                type="button"
                className="sp-icon-btn"
                onClick={() => draft.remove(item.key)}
                disabled={!item.file}
                aria-label={t('{name} entfernen', { name: item.file?.name ?? item.name })}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="sp-attach-bar">
        <button
          type="button"
          className="sp-btn sp-btn-ghost sp-btn-sm"
          onClick={() => input.current?.click()}
          disabled={disabled || full}
        >
          <Paperclip size={15} /> {t('Datei anhängen')}
        </button>
        <span className="sp-muted sp-attach-hint">
          {full
            ? t('Höchstens {count} Dateien pro Nachricht.', {
                count: SUPPORT_ATTACHMENTS_PER_MESSAGE,
              })
            : t('Bilder, PDF oder Text bis 5 MB, auch per Einfügen oder Ziehen.')}
        </span>
        <input
          ref={input}
          type="file"
          accept={accept}
          multiple
          hidden
          tabIndex={-1}
          onChange={(event) => {
            void draft.add([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
      </div>
    </div>
  );
}

/** Sent files of a request or reply: pictures as previews, other files as download chips. */
export function AttachmentList({ items }: { items: SupportAttachment[] }) {
  const t = useT();
  const { intl } = usePortalI18n();
  if (!items.length) return null;
  const images = items.filter((item) => item.mime.startsWith('image/'));
  const files = items.filter((item) => !item.mime.startsWith('image/'));
  return (
    <div className="sp-attachments">
      {images.length > 0 && (
        <div className="sp-attach-gallery">
          {images.map((item) => (
            <a
              key={item.id}
              href={fileUrl(item.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="sp-attach-preview"
              title={item.name}
            >
              <img src={fileUrl(item.id)} alt={item.name} loading="lazy" />
              <span>
                <ImageIcon size={12} /> {item.name}
              </span>
            </a>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <ul className="sp-attach-files">
          {files.map((item) => (
            <li key={item.id}>
              <a href={fileUrl(item.id, true)} download={item.name}>
                <FileText size={15} />
                <span className="sp-attach-name">{item.name}</span>
                <span className="sp-attach-size">{formatSize(item.size, intl)}</span>
                <Download size={14} aria-label={t('Herunterladen')} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
