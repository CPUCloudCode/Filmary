'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Pilcrow,
  Unlink,
} from 'lucide-react';
import { safeMarkdownHref } from './markdown';
import { useT } from './i18n';
import { cx } from './ui';

/*
 * Rich text editing on top of the restricted Markdown the portal already renders safely:
 * the editor shows formatted text, but what gets stored is Markdown (bold, italic, code,
 * links, headings, lists). Nothing but these elements survives a round trip, so pasted or
 * crafted HTML never reaches the database.
 */

const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

function inlineHtml(text: string): string {
  return text
    .split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^\s)]+\))/g)
    .map((part) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
        return '<strong>' + escape(part.slice(2, -2)) + '</strong>';
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
        return '<em>' + escape(part.slice(1, -1)) + '</em>';
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2)
        return '<code>' + escape(part.slice(1, -1)) + '</code>';
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      if (link) {
        const href = safeMarkdownHref(link[2]!);
        if (href) return '<a href="' + escape(href) + '">' + escape(link[1]!) + '</a>';
      }
      return escape(part);
    })
    .join('');
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replaceAll('\r', '').split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    if (line.startsWith('```')) {
      const content: string[] = [];
      while (++i < lines.length && !lines[i]!.startsWith('```')) content.push(lines[i]!);
      out.push('<pre>' + escape(content.join('\n')) + '</pre>');
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length === 3 ? 'h3' : 'h2';
      out.push('<' + level + '>' + inlineHtml(heading[2]!) + '</' + level + '>');
      continue;
    }
    for (const [pattern, tag] of [
      [/^-\s+/, 'ul'],
      [/^\d+\.\s+/, 'ol'],
    ] as const) {
      if (!pattern.test(line)) continue;
      const items: string[] = [];
      while (i < lines.length && pattern.test(lines[i]!)) {
        items.push('<li>' + inlineHtml(lines[i]!.replace(pattern, '')) + '</li>');
        i++;
      }
      i--;
      out.push('<' + tag + '>' + items.join('') + '</' + tag + '>');
      break;
    }
    if (/^(-|\d+\.)\s+/.test(line)) continue;
    out.push('<p>' + inlineHtml(line) + '</p>');
  }
  return out.join('') || '<p><br></p>';
}

/** Wraps text in a marker while keeping surrounding spaces outside (`** a**` is no bold). */
function wrap(text: string, marker: string) {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  return match[2] ? match[1] + marker + match[2] + marker + match[3] : text;
}
function inlineMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replaceAll('\n', ' ');
  if (!(node instanceof HTMLElement)) return '';
  const inner = () => [...node.childNodes].map(inlineMarkdown).join('');
  switch (node.tagName) {
    case 'STRONG':
    case 'B':
      return wrap(inner(), '**');
    case 'EM':
    case 'I':
      return wrap(inner(), '*');
    case 'CODE':
      return wrap(node.textContent ?? '', '`');
    case 'A': {
      const href = safeMarkdownHref(node.getAttribute('href') ?? '');
      const text = inner().trim();
      return href && text ? '[' + text + '](' + href + ')' : inner();
    }
    case 'BR':
      return '\n';
    default:
      // Browsers express bold/italic as styled spans when pasting or after some commands.
      if (node.style.fontWeight === 'bold' || Number(node.style.fontWeight) >= 600)
        return wrap(inner(), '**');
      if (node.style.fontStyle === 'italic') return wrap(inner(), '*');
      return inner();
  }
}
const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'PRE', 'BLOCKQUOTE']);
export function htmlToMarkdown(root: HTMLElement): string {
  const blocks: string[] = [];
  let inline: Node[] = [];
  const lines = (text: string) =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  const flush = () => {
    const text = inline.map(inlineMarkdown).join('');
    blocks.push(...lines(text));
    inline = [];
  };
  const visit = (node: Node) => {
    if (!(node instanceof HTMLElement) || !blockTags.has(node.tagName)) {
      inline.push(node);
      return;
    }
    flush();
    switch (node.tagName) {
      case 'H1':
      case 'H2':
        blocks.push(...lines(inlineMarkdown(node)).map((l) => '## ' + l));
        break;
      case 'H3':
      case 'H4':
        blocks.push(...lines(inlineMarkdown(node)).map((l) => '### ' + l));
        break;
      case 'UL':
      case 'OL': {
        const items = [...node.children]
          .filter((child) => child.tagName === 'LI')
          .map((li, index) => {
            const text = lines(inlineMarkdown(li)).join(' ');
            return text ? (node.tagName === 'OL' ? index + 1 + '. ' : '- ') + text : '';
          })
          .filter(Boolean);
        if (items.length) blocks.push(items.join('\n'));
        break;
      }
      case 'PRE':
        blocks.push('```\n' + (node.textContent ?? '').replace(/\n+$/, '') + '\n```');
        break;
      default:
        // A paragraph may hold nested blocks (browsers wrap lists in divs).
        [...node.childNodes].forEach(visit);
        flush();
    }
  };
  [...root.childNodes].forEach(visit);
  flush();
  return blocks.join('\n\n');
}

type Command = 'bold' | 'italic' | 'insertUnorderedList' | 'insertOrderedList';

export function RichTextEditor({
  value,
  onChange,
  label,
  maxLength = 10000,
  placeholder,
}: {
  value: string;
  onChange: (markdown: string) => void;
  label: string;
  maxLength?: number;
  placeholder?: string;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const emitted = useRef<string | null>(null);
  const saved = useRef<Range | null>(null);
  const [active, setActive] = useState<Record<string, boolean>>({});
  const [link, setLink] = useState<string | null>(null);
  const [empty, setEmpty] = useState(!value.trim());

  // Only rebuild the DOM when the value changes from outside, never while typing.
  useEffect(() => {
    if (!ref.current || value === emitted.current) return;
    ref.current.innerHTML = markdownToHtml(value);
    emitted.current = value;
    setEmpty(!value.trim());
  }, [value]);

  const emit = () => {
    if (!ref.current) return;
    const markdown = htmlToMarkdown(ref.current);
    emitted.current = markdown;
    setEmpty(!markdown.trim());
    onChange(markdown);
  };
  const refresh = () => {
    const el = ref.current;
    const selection = document.getSelection();
    if (!el || !selection?.anchorNode || !el.contains(selection.anchorNode)) return;
    const block = (tag: string) => {
      let node: Node | null = selection.anchorNode;
      while (node && node !== el) {
        if (node instanceof HTMLElement && node.tagName === tag) return true;
        node = node.parentNode;
      }
      return false;
    };
    setActive({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      insertUnorderedList: document.queryCommandState('insertUnorderedList'),
      insertOrderedList: document.queryCommandState('insertOrderedList'),
      h2: block('H2'),
      h3: block('H3'),
      code: block('CODE'),
      link: block('A'),
    });
  };
  useEffect(() => {
    document.addEventListener('selectionchange', refresh);
    return () => document.removeEventListener('selectionchange', refresh);
  });

  const focus = () => {
    ref.current?.focus();
    if (saved.current) {
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(saved.current);
    }
  };
  const exec = (command: string, argument?: string) => {
    focus();
    document.execCommand('defaultParagraphSeparator', false, 'p');
    document.execCommand(command, false, argument);
    emit();
    refresh();
  };
  const toggleBlock = (tag: 'h2' | 'h3') => exec('formatBlock', active[tag] ? 'p' : tag);
  const toggleCode = () => {
    focus();
    const selection = document.getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    let node: Node | null = range.commonAncestorContainer;
    while (node && node !== ref.current) {
      if (node instanceof HTMLElement && node.tagName === 'CODE') {
        node.replaceWith(document.createTextNode(node.textContent ?? ''));
        emit();
        refresh();
        return;
      }
      node = node.parentNode;
    }
    if (range.collapsed) return;
    const code = document.createElement('code');
    code.textContent = range.toString();
    range.deleteContents();
    range.insertNode(code);
    selection.removeAllRanges();
    const after = document.createRange();
    after.setStartAfter(code);
    selection.addRange(after);
    emit();
    refresh();
  };
  const openLink = () => {
    const selection = document.getSelection();
    saved.current = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    setLink('');
  };
  const applyLink = () => {
    const href = safeMarkdownHref((link ?? '').trim());
    if (!href) return;
    setLink(null);
    if (saved.current?.collapsed) {
      focus();
      document.execCommand(
        'insertHTML',
        false,
        '<a href="' + escape(href) + '">' + escape(href) + '</a>',
      );
      emit();
    } else exec('createLink', href);
    saved.current = null;
  };
  const button = (key: string, title: string, icon: ReactNode, action: () => void) => (
    <button
      type="button"
      className={cx('sp-rte-btn', active[key] && 'is-active')}
      aria-pressed={!!active[key]}
      aria-label={title}
      title={title}
      // Keep the text selection: the click must not move focus out of the editor.
      onMouseDown={(event) => event.preventDefault()}
      onClick={action}
    >
      {icon}
    </button>
  );
  const linkValid = !!safeMarkdownHref((link ?? '').trim());
  return (
    <div className="sp-rte">
      <div className="sp-rte-toolbar" role="toolbar" aria-label={t('Formatierung')}>
        {button('bold', t('Fett (Strg+B)'), <Bold size={15} />, () => exec('bold' as Command))}
        {button('italic', t('Kursiv (Strg+I)'), <Italic size={15} />, () => exec('italic'))}
        {button('code', t('Code'), <Code size={15} />, toggleCode)}
        <span className="sp-rte-sep" aria-hidden="true" />
        {button('h2', t('Überschrift'), <Heading2 size={15} />, () => toggleBlock('h2'))}
        {button('h3', t('Zwischenüberschrift'), <Heading3 size={15} />, () => toggleBlock('h3'))}
        {button('p', t('Normaler Text'), <Pilcrow size={15} />, () => exec('formatBlock', 'p'))}
        <span className="sp-rte-sep" aria-hidden="true" />
        {button('insertUnorderedList', t('Aufzählung'), <List size={15} />, () =>
          exec('insertUnorderedList'),
        )}
        {button('insertOrderedList', t('Nummerierte Liste'), <ListOrdered size={15} />, () =>
          exec('insertOrderedList'),
        )}
        <span className="sp-rte-sep" aria-hidden="true" />
        {active.link
          ? button('link', t('Link entfernen'), <Unlink size={15} />, () => exec('unlink'))
          : button('link', t('Link einfügen'), <Link2 size={15} />, openLink)}
      </div>
      {link !== null && (
        <div className="sp-rte-link">
          <input
            autoFocus
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder={t('https://… oder /pfad in Taleshelf')}
            aria-label={t('Linkadresse')}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                applyLink();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setLink(null);
                focus();
              }
            }}
          />
          <button
            type="button"
            className="sp-btn sp-btn-primary sp-btn-sm"
            disabled={!linkValid}
            onClick={applyLink}
          >
            {t('Übernehmen')}
          </button>
          <button
            type="button"
            className="sp-btn sp-btn-ghost sp-btn-sm"
            onClick={() => {
              setLink(null);
              focus();
            }}
          >
            {t('Abbrechen')}
          </button>
        </div>
      )}
      <div
        ref={ref}
        className={cx('sp-rte-area sp-markdown markdown', empty && 'is-empty')}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={emit}
        onKeyDown={(event) => {
          if (!(event.ctrlKey || event.metaKey)) return;
          const key = event.key.toLowerCase();
          if (key === 'k') {
            event.preventDefault();
            openLink();
          }
        }}
        onPaste={(event) => {
          // Pasted HTML from other sites is not trusted; keep the text, format it here.
          event.preventDefault();
          const text = event.clipboardData.getData('text/plain');
          document.execCommand('insertText', false, text);
        }}
      />
      <small className={cx('sp-rte-count', value.length > maxLength && 'is-over')}>
        {value.length.toLocaleString()} / {maxLength.toLocaleString()}
      </small>
    </div>
  );
}
