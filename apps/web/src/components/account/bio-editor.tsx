'use client';
import { useRef, useState, type KeyboardEvent } from 'react';
import {
  AlignCenter,
  Bold,
  Code,
  Eye,
  EyeOff,
  Film,
  Heading,
  CircleHelp,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  MonitorPlay,
  Quote,
  Strikethrough,
  Underline,
  type LucideIcon,
} from 'lucide-react';
import { BIO_MAX } from '@taleshelf/contracts';
import { Dialog } from '@taleshelf/ui';
import { useI18n, type MessageKey } from '../../i18n';
import { Markdown } from '../shared/media/markdown';

type Edit = (value: string, start: number, end: number) => [string, number, number];

/** Wraps the selection; without one a sample word is inserted and selected. */
const wrap =
  (before: string, after: string, sample: string): Edit =>
  (value, start, end) => {
    const inner = value.slice(start, end) || sample;
    return [
      value.slice(0, start) + before + inner + after + value.slice(end),
      start + before.length,
      start + before.length + inner.length,
    ];
  };
/** Prefixes every selected line (headings, lists, quotes). */
const prefix =
  (make: (index: number) => string): Edit =>
  (value, start, end) => {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lines = value.slice(lineStart, end).split('\n');
    const next = lines.map((line, index) => make(index) + line).join('\n');
    return [
      value.slice(0, lineStart) + next + value.slice(end),
      lineStart,
      lineStart + next.length,
    ];
  };
/** Inserts a block on lines of its own; the selection becomes the URL or content. */
const block =
  (render: (selection: string) => { text: string; select: [number, number] }): Edit =>
  (value, start, end) => {
    const before = value.slice(0, start);
    const lead = before && !before.endsWith('\n') ? '\n' : '';
    const rest = value.slice(end);
    const tail = rest && !rest.startsWith('\n') ? '\n' : '';
    const { text, select } = render(value.slice(start, end));
    const offset = start + lead.length;
    return [before + lead + text + tail + rest, offset + select[0], offset + select[1]];
  };
const looksLikeUrl = (value: string) => /^https?:\/\/\S+$/.test(value.trim());
/** Inserts `open + url + close`; a selected URL is used, otherwise "https://" is selected. */
const urlCall = (open: string, close = ')', sample = 'https://') =>
  block((selection) => {
    const url = looksLikeUrl(selection) ? selection.trim() : sample;
    return { text: open + url + close, select: [open.length, open.length + url.length] };
  });

type Tool = { key: MessageKey; icon: LucideIcon; edit: (t: (key: MessageKey) => string) => Edit };
const tools: (Tool | 'sep')[] = [
  { key: 'bio.toolBold', icon: Bold, edit: (t) => wrap('**', '**', t('bio.sampleText')) },
  { key: 'bio.toolItalic', icon: Italic, edit: (t) => wrap('*', '*', t('bio.sampleText')) },
  { key: 'bio.toolUnderline', icon: Underline, edit: (t) => wrap('__', '__', t('bio.sampleText')) },
  {
    key: 'bio.toolStrike',
    icon: Strikethrough,
    edit: (t) => wrap('~~', '~~', t('bio.sampleText')),
  },
  { key: 'bio.toolSpoiler', icon: EyeOff, edit: (t) => wrap('||', '||', t('bio.sampleText')) },
  { key: 'bio.toolHeading', icon: Heading, edit: () => prefix(() => '# ') },
  'sep',
  {
    key: 'bio.toolLink',
    icon: Link2,
    edit: (t) => (value, start, end) => {
      const selection = value.slice(start, end);
      if (looksLikeUrl(selection)) {
        const label = t('bio.sampleLink');
        return [
          value.slice(0, start) + '[' + label + '](' + selection.trim() + ')' + value.slice(end),
          start + 1,
          start + 1 + label.length,
        ];
      }
      const label = selection || t('bio.sampleLink');
      const text = '[' + label + '](https://)';
      return [
        value.slice(0, start) + text + value.slice(end),
        start + label.length + 3,
        start + label.length + 11,
      ];
    },
  },
  {
    key: 'bio.toolImage',
    icon: ImageIcon,
    edit: (t) => urlCall('![' + t('bio.sampleImage') + ']('),
  },
  { key: 'bio.toolYoutube', icon: MonitorPlay, edit: () => urlCall('youtube(') },
  { key: 'bio.toolVideo', icon: Film, edit: () => urlCall('video(') },
  'sep',
  { key: 'bio.toolOrdered', icon: ListOrdered, edit: () => prefix((index) => index + 1 + '. ') },
  { key: 'bio.toolBullet', icon: List, edit: () => prefix(() => '- ') },
  {
    key: 'bio.toolCenter',
    icon: AlignCenter,
    edit: (t) =>
      block((selection) => {
        const inner = selection || t('bio.sampleText');
        return { text: '~~~\n' + inner + '\n~~~', select: [4, 4 + inner.length] };
      }),
  },
  { key: 'bio.toolQuote', icon: Quote, edit: () => prefix(() => '> ') },
  { key: 'bio.toolCode', icon: Code, edit: (t) => wrap('`', '`', t('bio.sampleText')) },
  {
    key: 'bio.toolRule',
    icon: Minus,
    edit: () => block(() => ({ text: '---', select: [3, 3] })),
  },
];
const shortcuts: Record<string, MessageKey> = {
  b: 'bio.toolBold',
  i: 'bio.toolItalic',
  u: 'bio.toolUnderline',
};
/** Literal syntax samples next to translated descriptions; samples are never translated. */
const help: [string, MessageKey][] = [
  ['**text**', 'bio.toolBold'],
  ['*text*', 'bio.toolItalic'],
  ['__text__', 'bio.toolUnderline'],
  ['~~text~~', 'bio.toolStrike'],
  ['||text||', 'bio.toolSpoiler'],
  ['# / ## / ###', 'bio.toolHeading'],
  ['[text](https://…)', 'bio.toolLink'],
  ['![alt](https://…)', 'bio.toolImage'],
  ['![alt|300](https://…)  img50%(https://…)', 'bio.helpWidth'],
  ['<img src="https://…" width="300">', 'bio.helpHtml'],
  ['youtube(https://youtu.be/…)', 'bio.toolYoutube'],
  ['video(https://….mp4)', 'bio.toolVideo'],
  ['~~~', 'bio.helpCenter'],
  ['- text  /  1. text', 'bio.toolBullet'],
  ['> text', 'bio.toolQuote'],
  ['---', 'bio.toolRule'],
];

export function BioEditor({
  label,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const { t } = useI18n();
  const area = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const apply = (tool: Tool) => {
    const node = area.current;
    if (!node) return;
    const [next, start, end] = tool.edit(t)(value, node.selectionStart, node.selectionEnd);
    if (next.length > BIO_MAX) return;
    onChange(next);
    requestAnimationFrame(() => {
      node.focus();
      node.setSelectionRange(start, end);
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = shortcuts[event.key.toLowerCase()];
    const tool = key && tools.find((item) => item !== 'sep' && item.key === key);
    if (tool && tool !== 'sep') {
      event.preventDefault();
      apply(tool);
    }
  };
  return (
    <>
      <div className="field-label-row">
        <label htmlFor="bio" className="field-label">
          {label}
        </label>
        <button type="button" className="bio-preview-button" onClick={() => setPreview(true)}>
          <Eye size={15} aria-hidden="true" /> {t('settings.bioPreview')}
        </button>
      </div>
      <div className={'bio-editor' + (invalid ? ' is-invalid' : '')}>
        <div className="bio-editor-bar">
          <div className="bio-tools" role="toolbar" aria-label={t('bio.toolbar')}>
            {tools.map((tool, index) =>
              tool === 'sep' ? (
                <span key={'sep' + index} className="bio-tools-sep" aria-hidden="true" />
              ) : (
                <button
                  key={tool.key}
                  type="button"
                  className="bio-tool"
                  data-tip={t(tool.key)}
                  aria-label={t(tool.key)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => apply(tool)}
                >
                  <tool.icon size={16} aria-hidden="true" />
                </button>
              ),
            )}
          </div>
        </div>
        <textarea
          id="bio"
          ref={area}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          rows={12}
          maxLength={BIO_MAX}
          spellCheck
          placeholder={t('settings.bioPlaceholder')}
          aria-describedby={describedBy}
          aria-invalid={invalid}
        />
        <Dialog
          open={preview}
          onOpenChange={setPreview}
          title={t('bio.previewTitle')}
          description={t('bio.previewText')}
          size="lg"
          closeLabel={t('common.close')}
        >
          <div className="bio-preview-stage">
            {value.trim() ? (
              <section className="panel profile-bio-panel" aria-label={t('settings.bio')}>
                <Markdown own text={value} className="profile-bio" />
              </section>
            ) : (
              <p className="muted">{t('bio.previewEmpty')}</p>
            )}
          </div>
          <div className="button-row end">
            <button
              type="button"
              className="button button-primary"
              onClick={() => setPreview(false)}
            >
              {t('bio.previewBack')}
            </button>
          </div>
        </Dialog>
        <details className="bio-help">
          <summary>
            <CircleHelp size={14} aria-hidden="true" /> {t('bio.help')}
          </summary>
          <dl>
            {help.map(([syntax, key]) => (
              <div key={syntax}>
                <dt>
                  <code>{syntax}</code>
                </dt>
                <dd>{t(key).replace(/\s*\((Strg|Ctrl)\+\w\)$/, '')}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small">
            {t('bio.youtubeConsent')} {t('bio.helpSafety')}
          </p>
        </details>
      </div>
    </>
  );
}
