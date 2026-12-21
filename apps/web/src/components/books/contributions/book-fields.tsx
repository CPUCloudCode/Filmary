'use client';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Check,
  EyeOff,
  ImagePlus,
  Languages,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  characterRoles,
  hasTranslation,
  isBookCoverUrl,
  uploadedCoverId,
  type BookCharacter,
  type BookCharacterTranslation,
  type BookSeriesCharacters,
  type BookTranslation,
  type BookTranslations,
  type Locale,
} from '@taleshelf/contracts';
import { useBookActions } from '../../../lib/books';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../../i18n';
import { intlLocales } from '../../../i18n/core';
import { useToast } from '../../shared/feedback/toast';
import { BookCover } from '../books';
import { Cropper, cropOutput } from '../../shared/forms/image-upload';

/* ───────────── Inline spoilers ───────────── */

/** Splits text into plain and ||spoiler|| parts. */
function spoilerParts(text: string) {
  const parts: { spoiler: boolean; text: string }[] = [];
  const pattern = /\|\|([\s\S]+?)\|\|/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ spoiler: false, text: text.slice(last, match.index) });
    parts.push({ spoiler: true, text: match[1]! });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ spoiler: false, text: text.slice(last) });
  return parts;
}
/** Removes spoiler parts, e.g. for short previews and search snippets. */
export function withoutSpoilers(text: string, placeholder = '…') {
  return spoilerParts(text)
    .map((part) => (part.spoiler ? placeholder : part.text))
    .join('');
}
function InlineSpoiler({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return open ? (
    <span className="inline-spoiler is-open">{text}</span>
  ) : (
    <button
      type="button"
      className="inline-spoiler"
      onClick={() => setOpen(true)}
      aria-label={t('books.spoiler.reveal')}
      title={t('books.spoiler.reveal')}
    >
      <span aria-hidden="true">{text}</span>
    </button>
  );
}
/** Text with ||hidden parts||, which readers reveal with a click. */
export function SpoilerText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={'spoiler-text' + (className ? ' ' + className : '')}>
      {spoilerParts(text).map((part, index) =>
        part.spoiler ? (
          <InlineSpoiler key={index} text={part.text} />
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </span>
  );
}
/** Textarea with a "mark as spoiler" button for the selected words and a live preview. */
export function SpoilerTextarea({
  id,
  value,
  onChange,
  rows = 4,
  maxLength,
  placeholder,
  label,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength: number;
  placeholder?: string;
  label?: string;
}) {
  const { t } = useI18n();
  const area = useRef<HTMLTextAreaElement>(null);
  function mark() {
    const node = area.current;
    if (!node) return;
    const start = node.selectionStart;
    const end = node.selectionEnd;
    const selected = value.slice(start, end) || t('books.spoiler.placeholder');
    const next = value.slice(0, start) + '||' + selected + '||' + value.slice(end);
    if (next.length > maxLength) return;
    onChange(next);
    requestAnimationFrame(() => {
      node.focus();
      node.setSelectionRange(start + 2, start + 2 + selected.length);
    });
  }
  const hasSpoiler = /\|\|[\s\S]+?\|\|/.test(value);
  return (
    <div className="spoiler-area">
      <div className="spoiler-toolbar">
        {label && <label htmlFor={id}>{label}</label>}
        <button type="button" className="chip spoiler-mark" onClick={mark}>
          <EyeOff size={13} aria-hidden="true" /> {t('books.spoiler.mark')}
        </button>
      </div>
      <textarea
        ref={area}
        id={id}
        rows={rows}
        maxLength={maxLength}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      <p className="field-hint">{t('books.spoiler.hint')}</p>
      {hasSpoiler && (
        <div className="spoiler-preview">
          <span className="spoiler-preview-label">{t('books.spoiler.preview')}</span>
          <SpoilerText text={value} />
        </div>
      )}
    </div>
  );
}

/* ───────────── Lists as chips, edited in a dialog ───────────── */

/**
 * A list of short entries (themes, content warnings, awards, authors, …) shown as chips. Adding
 * and editing happens in a dialog: one entry per line, pasted lists are split, entries can be
 * reordered and corrected; suggestions add with one click.
 */
export function ItemListField({
  id,
  label,
  items,
  onChange,
  max,
  maxLength,
  placeholder,
  suggestions = [],
  validate,
  normalize = (value) => value,
  emptyText,
  original,
}: {
  id: string;
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  max: number;
  maxLength: number;
  placeholder?: string;
  suggestions?: string[];
  /** Error message for an invalid entry, or null. */
  validate?: (value: string) => string | null;
  normalize?: (value: string) => string;
  emptyText?: string;
  /** Original entries (translations): can be taken over as a starting point. */
  original?: string[];
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(items);
  const [input, setInput] = useState('');
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setDraft(items);
      setInput('');
      setProblem('');
      requestAnimationFrame(() => field.current?.focus());
    }
  }, [open]);
  const key = (value: string) => value.trim().toLocaleLowerCase();
  function add(raw: string) {
    const values = raw
      .split(/\n|;|,(?=\s*\S)/)
      .map((value) => normalize(value.trim()))
      .filter(Boolean);
    if (!values.length) return;
    let next = [...draft];
    for (const value of values) {
      const error =
        validate?.(value) ?? (value.length > maxLength ? t('books.items.tooLong') : null);
      if (error) {
        setProblem(error + ' – ' + value);
        return;
      }
      if (next.length >= max) {
        setProblem(t('books.items.max', { count: max }));
        break;
      }
      if (!next.some((item) => key(item) === key(value))) next = [...next, value];
    }
    setDraft(next);
    setInput('');
    setProblem('');
  }
  const move = (index: number, by: number) => {
    const next = [...draft];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    setDraft(next);
  };
  const open_ = (value: boolean) => setOpen(value);
  const left = suggestions.filter((item) => !draft.some((value) => key(value) === key(item)));
  return (
    <div className="item-field">
      <div className="item-chips" id={id} role="list" aria-label={label}>
        {items.length ? (
          items.map((item, index) => (
            <span key={item + index} className="item-chip" role="listitem">
              {item}
              <button
                type="button"
                aria-label={t('books.items.removeOne', { item })}
                onClick={() => onChange(items.filter((_, position) => position !== index))}
              >
                <X size={12} />
              </button>
            </span>
          ))
        ) : (
          <span className="muted small">{emptyText ?? t('books.items.empty')}</span>
        )}
        <button type="button" className="item-add" onClick={() => open_(true)}>
          {items.length ? <Pencil size={13} /> : <Plus size={13} />}
          {items.length ? t('books.items.edit') : t('books.items.add')}
        </button>
      </div>
      <Dialog
        open={open}
        onOpenChange={open_}
        title={label}
        size="sm"
        closeLabel={t('common.close')}
      >
        <div className="item-dialog">
          <form
            className="item-dialog-add"
            onSubmit={(event) => {
              event.preventDefault();
              add(input);
            }}
          >
            <label className="sr-only" htmlFor={id + '-input'}>
              {t('books.items.new')}
            </label>
            <input
              ref={field}
              id={id + '-input'}
              value={input}
              maxLength={maxLength * 4}
              placeholder={placeholder ?? t('books.items.placeholder')}
              onChange={(event) => setInput(event.target.value)}
              onPaste={(event) => {
                const text = event.clipboardData.getData('text');
                if (/[\n;,]/.test(text)) {
                  event.preventDefault();
                  add(text);
                }
              }}
            />
            <Button type="submit" size="sm" disabled={!input.trim() || draft.length >= max}>
              <Plus size={14} /> {t('books.items.addButton')}
            </Button>
          </form>
          <p className="field-hint">{t('books.items.hint', { count: max })}</p>
          {problem && (
            <p className="form-error" role="alert">
              {problem}
            </p>
          )}
          {original && original.length > 0 && draft.length === 0 && (
            <button type="button" className="text-button small" onClick={() => setDraft(original)}>
              <Languages size={13} aria-hidden="true" /> {t('books.items.takeOriginal')}
            </button>
          )}
          {left.length > 0 && (
            <div className="item-suggestions">
              <span className="muted small">{t('books.items.suggestions')}</span>
              <div>
                {left.map((item) => (
                  <button key={item} type="button" className="chip" onClick={() => add(item)}>
                    <Plus size={12} aria-hidden="true" /> {item}
                  </button>
                ))}
              </div>
            </div>
          )}
          {draft.length > 0 ? (
            <ol className="item-rows">
              {draft.map((item, index) => (
                <li key={index}>
                  <span className="item-index">{index + 1}</span>
                  <input
                    aria-label={t('books.items.entry', { index: index + 1 })}
                    value={item}
                    maxLength={maxLength}
                    onChange={(event) =>
                      setDraft(
                        draft.map((value, position) =>
                          position === index ? event.target.value : value,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={t('books.items.up')}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={t('books.items.down')}
                    disabled={index === draft.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button small is-danger"
                    aria-label={t('books.items.removeOne', { item })}
                    onClick={() => setDraft(draft.filter((_, position) => position !== index))}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted small item-dialog-empty">{emptyText ?? t('books.items.empty')}</p>
          )}
          <div className="button-row end">
            <Button variant="ghost" onClick={() => open_(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => {
                const pending = input.trim() ? [normalize(input.trim())] : [];
                const clean = [...draft, ...pending]
                  .map((value) => value.trim())
                  .filter(Boolean)
                  .filter(
                    (value, index, all) =>
                      all.findIndex((other) => key(other) === key(value)) === index,
                  )
                  .slice(0, max);
                const invalid = clean.find((value) => validate?.(value));
                if (invalid) {
                  setProblem(validate!(invalid) + ' – ' + invalid);
                  return;
                }
                onChange(clean);
                open_(false);
              }}
            >
              <Check size={14} /> {t('books.items.done')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

/* ───────────── Characters ───────────── */

const emptyCharacter: BookCharacter = { name: '', description: '', spoiler: false, image: null };
/** Up to two initials from words with letters ("J. R. R. Tolkien (1892-1973)" → "JT"). */
function characterInitials(name: string) {
  const words = name
    .split(/\s+/)
    .map((word) => /\p{L}/u.exec(word)?.[0] ?? '')
    .filter(Boolean);
  return ((words[0] ?? '') + (words.length > 1 ? words.at(-1)! : '')).toLocaleUpperCase();
}
/** Stable hue per name, so the same character always gets the same placeholder colour. */
function characterHue(name: string) {
  let hash = 0;
  for (const char of name.trim().toLocaleLowerCase())
    hash = (hash * 31 + char.codePointAt(0)!) % 3600;
  return Math.round(hash / 10);
}
/**
 * Picture of a character; without one (or when it fails to load) a placeholder with the initials
 * on a colour taken from the name.
 */
export function CharacterPortrait({
  name,
  image,
  className,
}: {
  name: string;
  image: string | null;
  className: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const shown = image && failed !== image ? image : null;
  const initials = characterInitials(name);
  return (
    <span
      className={className + (shown ? '' : ' character-placeholder')}
      style={shown ? undefined : ({ '--portrait-hue': characterHue(name) } as CSSProperties)}
      aria-hidden="true"
    >
      {shown ? (
        <img src={shown} alt="" loading="lazy" onError={() => setFailed(shown)} />
      ) : initials ? (
        <span className="character-initials">{initials}</span>
      ) : (
        <UserRound size={18} />
      )}
    </span>
  );
}
/** Round picture of a character, or its placeholder. */
export function CharacterAvatar({ name, image }: { name: string; image: string | null }) {
  return <CharacterPortrait className="character-avatar" name={name} image={image} />;
}
/** Name and description of one character per language (empty = falls back to the original). */
type CharacterTexts = Partial<Record<Locale, { translatedName: string; description: string }>>;
function textsOf(translations: BookTranslations | undefined, name: string): CharacterTexts {
  return Object.fromEntries(
    translationLocales.flatMap((code) => {
      const entry = translations?.[code]?.characters.find((item) => item.name === name);
      return entry
        ? [[code, { translatedName: entry.translatedName ?? '', description: entry.description }]]
        : [];
    }),
  );
}
/** Writes one character's texts into the translations; `from` is its previous name. */
function withCharacterTexts(
  translations: BookTranslations,
  from: string | null,
  to: string,
  texts: CharacterTexts,
): BookTranslations {
  const next: BookTranslations = { ...translations };
  for (const code of translationLocales) {
    const entry = translations[code];
    const text = texts[code];
    const filled = !!text && (!!text.translatedName.trim() || !!text.description.trim());
    if (!entry && !filled) continue;
    const base = entry ?? emptyTranslation();
    next[code] = {
      ...base,
      characters: [
        ...base.characters.filter((item) => item.name !== to && item.name !== from),
        ...(filled
          ? [
              {
                name: to,
                translatedName: text!.translatedName.trim() || null,
                description: text!.description.trim(),
              },
            ]
          : []),
      ],
    };
  }
  return next;
}
function CharacterDialog({
  value,
  adding,
  taken,
  texts: initialTexts,
  translatable,
  onSave,
  onClose,
}: {
  value: BookCharacter;
  adding: boolean;
  taken: string[];
  texts: CharacterTexts;
  /** Whether names and descriptions can be translated here (the edit page). */
  translatable: boolean;
  onSave: (value: BookCharacter, texts: CharacterTexts) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState(value);
  const [texts, setTexts] = useState(initialTexts);
  const [language, setLanguage] = useState<Locale | 'original'>('original');
  const names = new Intl.DisplayNames([intlLocales[locale]], { type: 'language' });
  const name = draft.name.trim();
  const duplicate = taken.some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase());
  const text =
    language === 'original' ? null : (texts[language] ?? { translatedName: '', description: '' });
  const setText = (patch: Partial<{ translatedName: string; description: string }>) => {
    if (language !== 'original') setTexts({ ...texts, [language]: { ...text!, ...patch } });
  };
  const languageName = language === 'original' ? '' : (names.of(language) ?? language);
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(adding ? 'books.char.addTitle' : 'books.char.editTitle')}
      size="md"
      closeLabel={t('common.close')}
    >
      <form
        className="character-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name || duplicate) return;
          onSave({ ...draft, name, description: draft.description.trim() }, texts);
        }}
      >
        {translatable && (
          <div className="character-languages">
            <div
              className="translation-languages"
              role="group"
              aria-label={t('books.tr.languages')}
            >
              {(['original', ...translationLocales] as const).map((code) => {
                const filled =
                  code !== 'original' &&
                  !!(texts[code]?.translatedName.trim() || texts[code]?.description.trim());
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={language === code}
                    onClick={() => setLanguage(code)}
                  >
                    <span>
                      {code === 'original' ? t('books.char.original') : (names.of(code) ?? code)}
                    </span>
                    {filled && <Check size={12} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <p className="field-hint">{t('books.char.languagesHint')}</p>
          </div>
        )}
        {text ? (
          <>
            <div className="field">
              <label htmlFor="character-translated-name">
                {t('books.char.nameIn', { language: languageName })}
              </label>
              <input
                id="character-translated-name"
                maxLength={120}
                value={text.translatedName}
                placeholder={draft.name}
                onChange={(event) => setText({ translatedName: event.target.value })}
              />
              <p className="field-hint">{t('books.char.nameInHint')}</p>
            </div>
            <SpoilerTextarea
              id="character-translated-description"
              label={t('books.char.descriptionIn', { language: languageName })}
              value={text.description}
              onChange={(description) => setText({ description })}
              rows={6}
              maxLength={2000}
              placeholder={draft.description || t('books.char.descriptionPlaceholder')}
            />
          </>
        ) : (
          <div className="field">
            <label htmlFor="character-name">{t('books.contrib.characterName')}</label>
            <input
              id="character-name"
              maxLength={120}
              value={draft.name}
              autoFocus
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
            {duplicate && <p className="form-error">{t('books.char.duplicate')}</p>}
          </div>
        )}
        {translatable && <p className="character-shared">{t('books.char.shared')}</p>}
        <div className="field">
          <label htmlFor="character-role">{t('books.char.role')}</label>
          <Select
            id="character-role"
            value={draft.role ?? ''}
            onValueChange={(role) =>
              setDraft({ ...draft, role: (role || null) as BookCharacter['role'] })
            }
            options={[
              { value: '', label: t('books.char.roleNone') },
              ...characterRoles.map((role) => ({
                value: role,
                label: t(('books.charRole.' + role) as MessageKey),
              })),
            ]}
          />
          <p className="field-hint">{t('books.char.roleHint')}</p>
        </div>
        <div className="field">
          <span className="field-label">{t('books.char.image')}</span>
          <CoverField
            id="character-image"
            kind="character"
            value={draft.image ?? null}
            title={draft.name}
            onChange={(image) => setDraft({ ...draft, image })}
          />
        </div>
        {!text && (
          <SpoilerTextarea
            id="character-description"
            label={t('books.contrib.characterDescription')}
            value={draft.description}
            onChange={(description) => setDraft({ ...draft, description })}
            rows={6}
            maxLength={2000}
            placeholder={t('books.char.descriptionPlaceholder')}
          />
        )}
        <label className="switch-row character-spoiler-switch">
          <span>
            <strong>{t('books.char.wholeSpoiler')}</strong>
            <span className="muted small">{t('books.char.wholeSpoilerHint')}</span>
          </span>
          <input
            role="switch"
            type="checkbox"
            checked={draft.spoiler}
            onChange={(event) => setDraft({ ...draft, spoiler: event.target.checked })}
          />
          <span className="switch-track" aria-hidden="true" />
        </label>
        <div className="button-row end">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={!name || duplicate}>
            <Check size={14} /> {t('books.char.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
/**
 * Characters as cards: name, a short description (inline spoilers allowed) and an optional
 * "the character itself is a spoiler". Edited in a dialog; order matters (main characters first).
 */
export function CharacterEditor({
  value,
  onChange,
  translations,
  onTranslationsChange,
  seriesBookId,
}: {
  value: BookCharacter[];
  onChange: (value: BookCharacter[]) => void;
  /** With translations, the dialog edits names and descriptions per language as well. */
  translations?: BookTranslations;
  onTranslationsChange?: (value: BookTranslations) => void;
  seriesBookId?: string;
}) {
  const { t, locale, error } = useI18n();
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [imported, setImported] = useState<{
    character: BookCharacter;
    texts: CharacterTexts;
  } | null>(null);
  const series = useQuery({
    queryKey: ['book-series-characters', seriesBookId],
    enabled: browsing && !!seriesBookId,
    queryFn: () => api<BookSeriesCharacters[]>('/books/' + seriesBookId + '/series-characters'),
  });
  const names = new Intl.DisplayNames([intlLocales[locale]], { type: 'language' });
  const taken = new Set(value.map((item) => item.name.trim().toLocaleLowerCase()));
  const candidates = series.data?.flatMap((volume) => {
    const characters = volume.characters.filter(
      (item) => !taken.has(item.name.trim().toLocaleLowerCase()),
    );
    return characters.length ? [{ ...volume, characters }] : [];
  });
  const move = (index: number, by: number) => {
    const next = [...value];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    onChange(next);
  };
  return (
    <div className="character-editor-v2">
      {value.length ? (
        <ol className="character-cards">
          {value.map((item, index) => (
            <li
              key={item.name + index}
              className={'character-card' + (item.spoiler ? ' is-spoiler' : '')}
            >
              <CharacterAvatar name={item.name} image={item.image ?? null} />
              <div className="character-card-main">
                <p className="character-card-name">
                  <strong>{item.name}</strong>
                  {item.role && (
                    <span className={'chip character-role-chip is-' + item.role.toLowerCase()}>
                      {t(('books.charRole.' + item.role) as MessageKey)}
                    </span>
                  )}
                  {item.spoiler && (
                    <span className="chip character-spoiler-chip">
                      <EyeOff size={11} aria-hidden="true" /> {t('books.char.spoilerChip')}
                    </span>
                  )}
                  {Object.entries(textsOf(translations, item.name)).map(([code, text]) =>
                    text.translatedName.trim() || text.description.trim() ? (
                      <span key={code} className="chip character-language-chip">
                        {names.of(code) ?? code}
                      </span>
                    ) : null,
                  )}
                </p>
                {item.description ? (
                  <SpoilerText className="character-card-text" text={item.description} />
                ) : (
                  <span className="muted small">{t('books.char.noDescription')}</span>
                )}
              </div>
              <div className="character-card-actions">
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={t('books.items.up')}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={t('books.items.down')}
                  disabled={index === value.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={t('books.char.edit', { name: item.name })}
                  onClick={() => setEditing(index)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="icon-button small is-danger"
                  aria-label={t('books.items.removeOne', { item: item.name })}
                  onClick={() => {
                    onChange(value.filter((_, position) => position !== index));
                    if (translations && onTranslationsChange)
                      onTranslationsChange(
                        withCharacterTexts(translations, item.name, item.name, {}),
                      );
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted character-empty">{t('books.contrib.charactersHint')}</p>
      )}
      {value.length < 80 && (
        <div className="button-row">
          <Button variant="secondary" size="sm" onClick={() => setEditing('new')}>
            <Plus size={14} /> {t('books.contrib.addCharacter')}
          </Button>
          {seriesBookId && (
            <Button variant="secondary" size="sm" onClick={() => setBrowsing(true)}>
              {t('books.char.fromSeries')}
            </Button>
          )}
        </div>
      )}
      {browsing && (
        <Dialog
          open
          onOpenChange={(open) => !open && setBrowsing(false)}
          title={t('books.char.fromSeries')}
          size="md"
          closeLabel={t('common.close')}
        >
          {series.isPending ? (
            <p role="status">{t('common.loading')}</p>
          ) : series.isError ? (
            <div className="button-row">
              <p role="alert">{error(series.error)}</p>
              <Button variant="secondary" size="sm" onClick={() => void series.refetch()}>
                {t('common.retry')}
              </Button>
            </div>
          ) : candidates?.length ? (
            <div className="character-series-volumes">
              {candidates.map((volume) => (
                <section key={volume.bookId}>
                  <h3>{volume.title}</h3>
                  <div className="button-row">
                    {volume.characters.map((character) => (
                      <Button
                        key={character.name}
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setImported({
                            character,
                            texts: textsOf(volume.translations, character.name),
                          });
                          setBrowsing(false);
                          setEditing('new');
                        }}
                      >
                        <CharacterAvatar name={character.name} image={character.image ?? null} />
                        {character.name}
                        {character.spoiler && (
                          <EyeOff size={12} aria-label={t('books.char.spoilerChip')} />
                        )}
                      </Button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <p className="muted">{t('books.char.noSeriesCharacters')}</p>
          )}
        </Dialog>
      )}
      {editing !== null && (
        <CharacterDialog
          value={editing === 'new' ? (imported?.character ?? emptyCharacter) : value[editing]!}
          adding={editing === 'new'}
          taken={value.filter((_, position) => position !== editing).map((item) => item.name)}
          texts={
            editing === 'new'
              ? (imported?.texts ?? {})
              : textsOf(translations, value[editing]!.name)
          }
          translatable={!!translations && !!onTranslationsChange}
          onClose={() => {
            setEditing(null);
            setImported(null);
          }}
          onSave={(next, texts) => {
            const previous = editing === 'new' ? null : value[editing]!;
            if (editing === 'new') onChange([...value, next]);
            else onChange(value.map((item, position) => (position === editing ? next : item)));
            if (translations && onTranslationsChange)
              onTranslationsChange(
                withCharacterTexts(translations, previous?.name ?? null, next.name, texts),
              );
            setEditing(null);
            setImported(null);
          }}
        />
      )}
    </div>
  );
}

/* ───────────── Translations ───────────── */

export const translationLocales: Locale[] = ['de', 'en', 'fr', 'es', 'it'];
export const emptyTranslation = (): BookTranslation => ({
  title: null,
  description: '',
  subtitle: null,
  series: null,
  subjects: [],
  contentWarnings: [],
  awards: [],
  characters: [],
});
/** Drops empty translations and empty character entries before saving. */
export function cleanTranslations(value: BookTranslations): BookTranslations {
  return Object.fromEntries(
    Object.entries(value)
      .map(([language, item]) => [
        language,
        item && {
          ...item,
          title: item.title?.trim() || null,
          subtitle: item.subtitle?.trim() || null,
          series: item.series?.trim() || null,
          description: item.description.trim(),
          characters: item.characters
            .map((character) => ({
              ...character,
              translatedName: character.translatedName?.trim() || null,
              description: character.description.trim(),
            }))
            .filter((character) => character.translatedName || character.description),
        },
      ])
      .filter(([, item]) => hasTranslation(item as BookTranslation)),
  ) as BookTranslations;
}
type Original = {
  title: string;
  subtitle: string | null;
  series: string | null;
  description: string;
  subjects: string[];
  contentWarnings: string[];
  awards: string[];
  characters: BookCharacter[];
};
function Original({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <p className="translation-original">
      <span>{t('books.tr.original')}</span> {children}
    </p>
  );
}
/**
 * Every text of the work per UI language: title, subtitle, series, description, themes, content
 * warnings, awards and each character (name and description). Empty fields fall back to the
 * original, which is shown next to each field.
 */
export function TranslationEditor({
  value,
  onChange,
  original,
}: {
  value: BookTranslations;
  onChange: (value: BookTranslations) => void;
  original: Original;
}) {
  const { t, locale } = useI18n();
  const [language, setLanguage] = useState<Locale>(
    translationLocales.find((code) => value[code]) ?? locale,
  );
  const [opened, setOpened] = useState<Locale[]>(translationLocales.filter((code) => value[code]));
  const names = new Intl.DisplayNames([intlLocales[locale]], { type: 'language' });
  const current = value[language];
  const active = !!current || opened.includes(language);
  const item = current ?? emptyTranslation();
  const set = (patch: Partial<BookTranslation>) =>
    onChange({ ...value, [language]: { ...item, ...patch } });
  const character = (name: string) =>
    item.characters.find((entry) => entry.name === name) ??
    ({ name, translatedName: null, description: '' } satisfies BookCharacterTranslation);
  const setCharacter = (name: string, patch: Partial<BookCharacterTranslation>) =>
    set({
      characters: [
        ...item.characters.filter((entry) => entry.name !== name),
        { ...character(name), ...patch },
      ].filter((entry) => original.characters.some((source) => source.name === entry.name)),
    });
  const filled = (code: Locale) => {
    const entry = value[code];
    if (!entry) return 0;
    return [
      entry.title,
      entry.subtitle,
      entry.series,
      entry.description.trim(),
      entry.subjects.length,
      entry.contentWarnings.length,
      entry.awards.length,
      ...entry.characters.map((row) => row.translatedName || row.description),
    ].filter(Boolean).length;
  };
  const id = (field: string) => 'tr-' + language + '-' + field;
  return (
    <div className="translation-editor-v2">
      <div className="translation-languages" role="group" aria-label={t('books.tr.languages')}>
        {translationLocales.map((code) => {
          const count = filled(code);
          return (
            <button
              key={code}
              type="button"
              aria-pressed={language === code}
              onClick={() => setLanguage(code)}
            >
              <span>{names.of(code) ?? code}</span>
              {count > 0 && <span className="count">{count}</span>}
            </button>
          );
        })}
      </div>
      {!active ? (
        <div className="translation-start">
          <Languages size={22} aria-hidden="true" />
          <p>
            <strong>{t('books.tr.noneTitle', { language: names.of(language) ?? language })}</strong>
            <span className="muted">{t('books.tr.noneText')}</span>
          </p>
          <Button variant="secondary" onClick={() => setOpened([...opened, language])}>
            <Plus size={14} /> {t('books.tr.create')}
          </Button>
        </div>
      ) : (
        <div className="translation-form">
          <section className="translation-section">
            <h3>{t('books.tr.basics')}</h3>
            <div className="translation-grid">
              <div className="field">
                <label htmlFor={id('title')}>{t('books.field.title')}</label>
                <input
                  id={id('title')}
                  maxLength={500}
                  value={item.title ?? ''}
                  placeholder={original.title}
                  onChange={(event) => set({ title: event.target.value || null })}
                />
              </div>
              <div className="field">
                <label htmlFor={id('subtitle')}>{t('books.field.subtitle')}</label>
                <input
                  id={id('subtitle')}
                  maxLength={500}
                  value={item.subtitle ?? ''}
                  placeholder={original.subtitle ?? ''}
                  onChange={(event) => set({ subtitle: event.target.value || null })}
                />
              </div>
              {original.series && (
                <div className="field">
                  <label htmlFor={id('series')}>{t('books.field.series')}</label>
                  <input
                    id={id('series')}
                    maxLength={200}
                    value={item.series ?? ''}
                    placeholder={original.series}
                    onChange={(event) => set({ series: event.target.value || null })}
                  />
                </div>
              )}
            </div>
            <div className="field">
              <label htmlFor={id('description')}>{t('books.field.description')}</label>
              <textarea
                id={id('description')}
                rows={8}
                maxLength={20000}
                value={item.description}
                onChange={(event) => set({ description: event.target.value })}
              />
              {original.description && (
                <details className="translation-original-text">
                  <summary>{t('books.tr.showOriginal')}</summary>
                  <p>{original.description}</p>
                </details>
              )}
            </div>
          </section>
          <section className="translation-section">
            <h3>{t('books.tr.lists')}</h3>
            {(
              [
                ['subjects', 'books.field.subjects', 40, 100],
                ['contentWarnings', 'books.field.contentWarnings', 30, 100],
                ['awards', 'books.field.awards', 30, 200],
              ] as const
            ).map(([key, label, max, length]) => (
              <div key={key} className="field">
                <span className="field-label" id={id(key) + '-label'}>
                  {t(label)}
                </span>
                <ItemListField
                  id={id(key)}
                  label={t(label) + ' · ' + (names.of(language) ?? language)}
                  items={item[key]}
                  onChange={(next) => set({ [key]: next })}
                  max={max}
                  maxLength={length}
                  original={original[key]}
                  emptyText={t('books.tr.listFallback')}
                />
                {original[key].length > 0 && <Original>{original[key].join(', ')}</Original>}
              </div>
            ))}
          </section>
          {original.characters.length > 0 && (
            <section className="translation-section">
              <h3>{t('books.characters')}</h3>
              <ul className="translation-characters">
                {original.characters.map((source) => {
                  const entry = character(source.name);
                  return (
                    <li key={source.name}>
                      <p className="translation-character-head">
                        <strong>{source.name}</strong>
                        {source.spoiler && (
                          <span className="chip character-spoiler-chip">
                            <EyeOff size={11} aria-hidden="true" /> {t('books.char.spoilerChip')}
                          </span>
                        )}
                      </p>
                      <div className="field">
                        <label htmlFor={id('char-' + source.name)}>
                          {t('books.tr.characterName')}
                        </label>
                        <input
                          id={id('char-' + source.name)}
                          maxLength={120}
                          value={entry.translatedName ?? ''}
                          placeholder={source.name}
                          onChange={(event) =>
                            setCharacter(source.name, {
                              translatedName: event.target.value || null,
                            })
                          }
                        />
                      </div>
                      <SpoilerTextarea
                        id={id('char-desc-' + source.name)}
                        label={t('books.contrib.characterDescription')}
                        value={entry.description}
                        onChange={(description) => setCharacter(source.name, { description })}
                        rows={3}
                        maxLength={2000}
                        placeholder={withoutSpoilers(source.description)}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <div className="button-row end">
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                const next = { ...value };
                delete next[language];
                onChange(next);
                setOpened(opened.filter((code) => code !== language));
              }}
            >
              <Trash2 size={14} /> {t('books.tr.remove')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────── Cover ───────────── */

/**
 * Cover picker: upload an own picture (cropped to 2:3 in the browser) or link one from
 * Open Library, Google Books or Hardcover. Uploads stay private until the proposal is published.
 */
export function CoverField({
  id,
  value,
  onChange,
  title,
  kind = 'cover',
}: {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
  title: string;
  /** cover: 2:3 book cover; character: square picture; author: 3:4 photo. */
  kind?: 'cover' | 'character' | 'author';
}) {
  const crop = kind === 'cover' ? 'cover' : kind === 'character' ? 'square' : 'portrait';
  const { t, error: describe } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [linking, setLinking] = useState(false);
  const [link, setLink] = useState('');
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
    const typed = /^image\/(png|jpe?g|pjpeg|webp|gif|avif)$/.test(file.type);
    const named = !file.type && /\.(png|jpe?g|jfif|webp|gif|avif)$/i.test(file.name);
    if ((!typed && !named) || file.size > 20 * 1024 * 1024) {
      setProblem(t('upload.typeError'));
      return;
    }
    const element = new Image();
    element.onload = () => {
      if (Math.min(element.naturalWidth, element.naturalHeight) < cropOutput[crop].min) {
        setProblem(t('upload.tooSmall', { size: cropOutput[crop].min }));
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
      const uploaded = await actions.uploadCover(blob, kind);
      onChange(uploaded.url);
      setImage(null);
      toast(t('books.cover.uploaded'));
    } catch (failure) {
      setProblem(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  const uploaded = !!uploadedCoverId(value);
  return (
    <div className={'cover-field is-' + kind}>
      <button
        type="button"
        className="cover-field-preview"
        onClick={() => input.current?.click()}
        aria-label={t('books.cover.upload')}
      >
        {kind === 'cover' ? (
          <BookCover src={value} title={title} size="M" />
        ) : value && isBookCoverUrl(value) ? (
          <img src={value} alt="" />
        ) : (
          <ImagePlus size={20} aria-hidden="true" />
        )}
      </button>
      <div className="cover-field-main">
        <div className="button-row">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => input.current?.click()}
            disabled={busy}
          >
            {busy ? <Loader2 size={14} className="spin" /> : <ImagePlus size={14} />}{' '}
            {t(kind === 'cover' ? 'books.cover.upload' : 'books.cover.uploadPicture')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setLinking(!linking)}>
            <Link2 size={14} /> {t('books.cover.link')}
          </Button>
          {value && (
            <Button variant="danger" size="sm" onClick={() => onChange(null)}>
              <Trash2 size={14} /> {t('common.remove')}
            </Button>
          )}
        </div>
        <p className="field-hint">
          {uploaded
            ? t('books.cover.uploadedHint')
            : kind === 'cover'
              ? t('books.cover.hint')
              : t('books.cover.pictureHint')}
        </p>
        {linking && (
          <form
            className="cover-link"
            onSubmit={(event) => {
              event.preventDefault();
              const url = link.trim();
              if (!isBookCoverUrl(url)) {
                setProblem(t('books.contrib.badCover'));
                return;
              }
              onChange(url);
              setLink('');
              setLinking(false);
              setProblem('');
            }}
          >
            <label className="sr-only" htmlFor={id}>
              {t('books.field.coverUrl')}
            </label>
            <input
              id={id}
              type="url"
              maxLength={1000}
              value={link}
              placeholder="https://covers.openlibrary.org/…"
              onChange={(event) => setLink(event.target.value)}
            />
            <Button type="submit" size="sm" disabled={!link.trim()}>
              {t('books.cover.useLink')}
            </Button>
          </form>
        )}
        {problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="sr-only"
        tabIndex={-1}
        aria-label={t('books.cover.upload')}
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <Dialog
        open={!!image}
        onOpenChange={(open) => !open && !busy && setImage(null)}
        title={t(kind === 'cover' ? 'books.cover.cropTitle' : 'books.cover.cropPicture')}
        size="sm"
      >
        {image && (
          <Cropper
            kind={crop}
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
