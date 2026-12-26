'use client';
import { useContext, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { AtSign, Clapperboard, ImageOff, MessagesSquare, Play, UserRound } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { directImage, externalHost, imageUrl, safeUrl, size, youtubeId } from '../../../lib/bio';
import { useExternalMediaAlways, useOwnHost } from '../../../lib/external-media';
import { ExternalMediaContext, ExternalMediaGate, ExternalMediaLink } from './external-media';

/**
 * Safe, expressive Markdown for bios. Everything is parsed into React elements — the text is never
 * handed to the browser as HTML — so markup, scripts, styles and event handlers cannot be injected.
 *
 * Blocks: # / ## / ### headings, paragraphs, - and 1. lists, > quotes, ``` code, --- rules,
 * ~~~ centred ~~~ sections, youtube(url) and video(url).
 * Inline: **bold**, *italic* / _italic_, __underline__, ~~strike~~, `code`, ||spoiler||,
 * [link](https://…), ![alt](https://…), ![alt|220](…), img220(https://…), img50%(…),
 * <img src="https://…" width="…">, [![image](…)](link) and bare https:// links.
 *
 * Images and videos must use https and load without referrer; nothing is uploaded. Those on other
 * servers than TMDB's load after a click or with "always load" (see external-media.tsx). YouTube
 * always waits for a click and comes through the privacy-enhanced youtube-nocookie domain.
 */
const MAX_IMAGES = 30;
const MAX_VIDEOS = 6;
const MAX_DEPTH = 3;
/** `hosts`: external servers in this text, in order; `gated`: images and videos from them. */
type Context = { images: number; videos: number; gated: number; hosts: Set<string>; own: string };
type Gate = { host: string; first: boolean };

function gateFor(src: string, context: Context): Gate | undefined {
  const host = externalHost(src, context.own);
  if (!host) return undefined;
  context.hosts.add(host);
  return { host, first: context.gated++ === 0 };
}

function BioImage({
  src,
  alt,
  width,
  gate,
}: {
  src: string;
  alt: string;
  width?: string;
  gate?: Gate;
}) {
  const { t } = useI18n();
  const { allowed } = useContext(ExternalMediaContext);
  const [failed, setFailed] = useState(false);
  if (gate && !allowed) return <ExternalMediaGate {...gate} kind="image" label={alt} />;
  if (failed)
    return (
      <a
        className="md-image-failed"
        href={src}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
      >
        <ImageOff size={14} aria-hidden="true" /> {alt || t('bio.imageFailed')}
      </a>
    );
  const style: CSSProperties | undefined = width ? { width } : undefined;
  return (
    // External by design: bios link images by URL, nothing is uploaded.
    <img
      className="md-image"
      src={src}
      alt={alt}
      style={style}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

function YouTubeEmbed({ id }: { id: string }) {
  const { t } = useI18n();
  const [active, setActive] = useState(false);
  if (active)
    return (
      <div className="md-video">
        <iframe
          src={
            'https://www.youtube-nocookie.com/embed/' +
            id +
            '?autoplay=1&rel=0&modestbranding=1&playsinline=1'
          }
          title={t('bio.youtubeTitle')}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        />
      </div>
    );
  return (
    <button
      type="button"
      className="md-video md-video-gate"
      onClick={() => setActive(true)}
      aria-label={t('bio.youtubePlay')}
    >
      <span className="md-video-play" aria-hidden="true">
        <Play size={22} fill="currentColor" />
      </span>
      <span className="md-video-text">
        <strong>{t('bio.youtubePlay')}</strong>
        <span>{t('bio.youtubeConsent')}</span>
      </span>
    </button>
  );
}

function VideoFile({ src, gate }: { src: string; gate?: Gate }) {
  const { allowed } = useContext(ExternalMediaContext);
  if (gate && !allowed) return <ExternalMediaGate {...gate} kind="video" />;
  return (
    <div className="md-video md-video-file">
      <video src={src} controls muted loop playsInline preload="metadata" />
    </div>
  );
}

/* ---------- inline ---------- */

const URL_PART = '([^)\\s]{1,800})';
/** Same-origin targets allowed in user text: titles, people, profiles and community threads. */
const INTERNAL =
  /^\/(media|person|u|community)\/(?:[0-9a-f-]{36}|[1-9][0-9]{0,11}|[a-z][a-z0-9_]{2,23}|c\/[a-z0-9][a-z0-9_]{2,23}(?:\/[0-9a-f-]{36})?)$/;
const mentionIcons = {
  media: Clapperboard,
  person: UserRound,
  u: AtSign,
  community: MessagesSquare,
};
const inlinePatterns: [string, RegExp][] = [
  [
    'linkedImage',
    new RegExp('\\[!\\[([^\\]\\n]{0,200})\\]\\(' + URL_PART + '\\)\\]\\(' + URL_PART + '\\)'),
  ],
  ['image', new RegExp('!\\[([^\\]\\n]{0,200})\\]\\(' + URL_PART + '\\)')],
  ['imgFn', new RegExp('img(\\d{1,4}%?)?\\(' + URL_PART + '\\)')],
  ['imgTag', /<img\s([^<>]{1,1000})\/?>/],
  ['br', /<br\s*\/?>/],
  ['link', new RegExp('\\[([^\\]\\n]{1,200})\\]\\(' + URL_PART + '\\)')],
  ['code', /`([^`\n]{1,500})`/],
  ['mention', /(?<![\w@/.])@([a-zA-Z][a-zA-Z0-9_]{2,23})(?![\w@])/],
  ['bold', /\*\*(.+?)\*\*/],
  ['underline', /__(.+?)__/],
  ['strike', /~~(.+?)~~/],
  ['spoiler', /\|\|(.+?)\|\|/],
  ['italic', /\*([^*\s](?:[^*]*?[^*\s])?)\*/],
  ['italicUnderscore', /(?<![\w])_([^_\s](?:[^_]*?[^_\s])?)_(?![\w])/],
  ['url', /https?:\/\/[^\s<>()[\]"']+/],
];
const inlineRegex = new RegExp(
  inlinePatterns.map(([, pattern]) => '(' + pattern.source + ')').join('|'),
);
// Group offsets: each wrapper group is followed by the inner groups of its own pattern.
const groupOffsets = (() => {
  let offset = 1;
  return inlinePatterns.map(([name, pattern]) => {
    const start = offset;
    offset += 1 + new RegExp(pattern.source + '|').exec('')!.length - 1;
    return { name, start };
  });
})();

function attribute(source: string, name: string) {
  const match = new RegExp(
    '\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))',
    'i',
  ).exec(source);
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : undefined;
}

function renderImage(
  src: string,
  alt: string,
  width: string | undefined,
  key: string,
  context: Context,
): ReactNode {
  const href = directImage(src) ?? imageUrl(src);
  if (!href) return alt || src;
  if (context.images >= MAX_IMAGES)
    return (
      <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
        {alt || href}
      </a>
    );
  context.images += 1;
  return (
    <BioImage key={key} src={href} alt={alt} width={size(width)} gate={gateFor(href, context)} />
  );
}

function renderInline(text: string, key: string, context: Context, inLink = false): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let index = 0;
  while (rest) {
    const match = inlineRegex.exec(rest);
    if (!match) {
      out.push(rest);
      break;
    }
    if (match.index) out.push(rest.slice(0, match.index));
    const found = groupOffsets.find(({ start }) => match[start] !== undefined)!;
    const g = (n: number) => match[found.start + n] ?? '';
    const id = key + '-' + index++;
    let consumed = match[0];
    switch (found.name) {
      case 'linkedImage': {
        const href = safeUrl(g(3));
        const gated = context.gated;
        const image = renderImage(g(2), g(1), undefined, id + 'i', context);
        out.push(
          href && !inLink && context.gated > gated ? (
            <ExternalMediaLink key={id} href={href}>
              {image}
            </ExternalMediaLink>
          ) : href && !inLink ? (
            <a key={id} href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
              {image}
            </a>
          ) : (
            image
          ),
        );
        break;
      }
      case 'image': {
        const [alt, width] = g(1).split('|');
        out.push(renderImage(g(2), alt ?? '', width, id, context));
        break;
      }
      case 'imgFn':
        out.push(renderImage(g(2), '', g(1) || undefined, id, context));
        break;
      case 'imgTag': {
        const attrs = g(1);
        const src = attribute(attrs, 'src');
        out.push(
          src
            ? renderImage(
                src,
                attribute(attrs, 'alt') ?? '',
                attribute(attrs, 'width'),
                id,
                context,
              )
            : '',
        );
        break;
      }
      case 'br':
        out.push(<br key={id} />);
        break;
      case 'link': {
        const gated = context.gated;
        const label = renderInline(g(1), id, context, true);
        const local = INTERNAL.exec(g(2));
        if (local && !inLink && context.gated === gated) {
          // Links to titles, people, profiles and threads stay in the app and read as chips.
          const Icon = mentionIcons[local[1] as keyof typeof mentionIcons];
          out.push(
            <Link key={id} href={g(2)} className={'md-mention is-' + local[1]}>
              <Icon size={13} aria-hidden="true" />
              <span>{label}</span>
            </Link>,
          );
          break;
        }
        const href = safeUrl(g(2));
        out.push(
          href && !inLink && context.gated > gated ? (
            <ExternalMediaLink key={id} href={href}>
              {label}
            </ExternalMediaLink>
          ) : href && !inLink ? (
            <a key={id} href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
              {label}
            </a>
          ) : (
            <span key={id}>{label}</span>
          ),
        );
        break;
      }
      case 'code':
        out.push(<code key={id}>{g(1)}</code>);
        break;
      case 'mention':
        out.push(
          inLink ? (
            match[0]
          ) : (
            <Link key={id} href={'/u/' + g(1).toLowerCase()} className="md-mention is-u">
              <AtSign size={13} aria-hidden="true" />
              <span>{g(1)}</span>
            </Link>
          ),
        );
        break;
      case 'bold':
        out.push(<strong key={id}>{renderInline(g(1), id, context, inLink)}</strong>);
        break;
      case 'underline':
        out.push(<u key={id}>{renderInline(g(1), id, context, inLink)}</u>);
        break;
      case 'strike':
        out.push(<s key={id}>{renderInline(g(1), id, context, inLink)}</s>);
        break;
      case 'spoiler':
        out.push(
          <span key={id} className="md-spoiler" tabIndex={0}>
            {renderInline(g(1), id, context, inLink)}
          </span>,
        );
        break;
      case 'italic':
      case 'italicUnderscore':
        out.push(<em key={id}>{renderInline(g(1), id, context, inLink)}</em>);
        break;
      case 'url': {
        // Trailing punctuation belongs to the sentence, not the link.
        const raw = match[0].replace(/[.,!?;:]+$/, '');
        consumed = raw;
        const href = safeUrl(raw);
        out.push(
          href && !inLink ? (
            <a key={id} href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
              {raw.replace(/^https?:\/\//, '')}
            </a>
          ) : (
            raw
          ),
        );
        break;
      }
    }
    rest = rest.slice(match.index + consumed.length);
  }
  return out;
}

function withBreaks(lines: string[], key: string, context: Context) {
  return lines.flatMap((line, index) => [
    ...(index ? [<br key={key + '-br-' + index} />] : []),
    ...renderInline(line, key + '-' + index, context),
  ]);
}

/* ---------- blocks ---------- */

const isFence = (line: string) => /^\s*```/.test(line);
const isCenterFence = (line: string) => line.trim() === '~~~';
const isCenterLine = (line: string) => /^\s*~~~.+~~~\s*$/.test(line);
const isHeading = (line: string) => /^#{1,3}\s+\S/.test(line);
const isRule = (line: string) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
const isQuote = (line: string) => /^\s*>/.test(line);
const isBullet = (line: string) => /^\s*[-*+]\s+\S/.test(line);
const isNumbered = (line: string) => /^\s*\d{1,3}[.)]\s+\S/.test(line);
const embed = (line: string) => /^\s*(youtube|video|webm)\(([^()\s]{1,800})\)\s*$/i.exec(line);
const isPicture = (line: string) =>
  /^\s*https:\/\/\S+\s*$/.test(line) && !!directImage(line.trim());
const startsBlock = (line: string) =>
  isPicture(line) ||
  isFence(line) ||
  isCenterFence(line) ||
  isCenterLine(line) ||
  isHeading(line) ||
  isRule(line) ||
  isQuote(line) ||
  isBullet(line) ||
  isNumbered(line) ||
  !!embed(line);

function renderBlocks(lines: string[], key: string, context: Context, depth: number): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const id = key + '-' + i;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (isFence(line)) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !isFence(lines[i]!)) body.push(lines[i++]!);
      i += 1;
      out.push(
        <pre key={id}>
          <code>{body.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const centered = /^\s*~~~(.+)~~~\s*$/.exec(line);
    if (centered || isCenterFence(line)) {
      let body: string[];
      if (centered) {
        body = [centered[1]!];
        i += 1;
      } else {
        body = [];
        i += 1;
        while (i < lines.length && !isCenterFence(lines[i]!)) body.push(lines[i++]!);
        i += 1;
      }
      out.push(
        <div key={id} className="md-center">
          {depth < MAX_DEPTH
            ? renderBlocks(body, id, context, depth + 1)
            : withBreaks(body, id, context)}
        </div>,
      );
      continue;
    }
    if (isHeading(line)) {
      const level = /^#+/.exec(line)![0].length;
      const content = renderInline(line.replace(/^#{1,3}\s+/, ''), id, context);
      out.push(
        level === 1 ? (
          <h2 key={id}>{content}</h2>
        ) : level === 2 ? (
          <h3 key={id}>{content}</h3>
        ) : (
          <h4 key={id}>{content}</h4>
        ),
      );
      i += 1;
      continue;
    }
    if (isRule(line)) {
      out.push(<hr key={id} />);
      i += 1;
      continue;
    }
    // An image or GIF link on its own line shows the picture itself.
    const lone = /^\s*(https:\/\/\S+)\s*$/.exec(line);
    const picture = lone ? directImage(lone[1]!) : null;
    if (picture && context.images < MAX_IMAGES) {
      out.push(<p key={id}>{renderImage(picture, '', undefined, id + 'i', context)}</p>);
      i += 1;
      continue;
    }
    const media = embed(line);
    if (media) {
      const kind = media[1]!.toLowerCase();
      if (kind === 'youtube') {
        const video = youtubeId(media[2]!);
        if (video && context.videos < MAX_VIDEOS) {
          context.videos += 1;
          out.push(<YouTubeEmbed key={id} id={video} />);
        } else out.push(<p key={id}>{renderInline(media[2]!, id, context)}</p>);
      } else {
        const src = imageUrl(media[2]!);
        if (src && context.videos < MAX_VIDEOS) {
          context.videos += 1;
          out.push(<VideoFile key={id} src={src} gate={gateFor(src, context)} />);
        } else out.push(<p key={id}>{renderInline(media[2]!, id, context)}</p>);
      }
      i += 1;
      continue;
    }
    if (isQuote(line)) {
      const body: string[] = [];
      while (i < lines.length && isQuote(lines[i]!)) body.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      out.push(
        <blockquote key={id}>
          {depth < MAX_DEPTH
            ? renderBlocks(body, id, context, depth + 1)
            : withBreaks(body, id, context)}
        </blockquote>,
      );
      continue;
    }
    if (isBullet(line) || isNumbered(line)) {
      const numbered = isNumbered(line);
      const test = numbered ? isNumbered : isBullet;
      const items: string[] = [];
      while (i < lines.length && test(lines[i]!))
        items.push(lines[i++]!.replace(numbered ? /^\s*\d{1,3}[.)]\s+/ : /^\s*[-*+]\s+/, ''));
      const children = items.map((item, index) => (
        <li key={index}>{renderInline(item, id + '-' + index, context)}</li>
      ));
      out.push(numbered ? <ol key={id}>{children}</ol> : <ul key={id}>{children}</ul>);
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() && (!paragraph.length || !startsBlock(lines[i]!)))
      paragraph.push(lines[i++]!);
    out.push(<p key={id}>{withBreaks(paragraph, id, context)}</p>);
  }
  return out;
}

/** `own`: a preview of what the reader is writing; the linked media were chosen by themselves. */
export function Markdown({
  text,
  className,
  own = false,
}: {
  text: string;
  className?: string;
  own?: boolean;
}) {
  const always = useExternalMediaAlways();
  const ownHost = useOwnHost();
  // The click counts for the text it was made in, not for the next one shown in its place.
  const [loaded, setLoaded] = useState<string | null>(null);
  const context: Context = { images: 0, videos: 0, gated: 0, hosts: new Set(), own: ownHost };
  const lines = text.replace(/\r\n?/g, '\n').trim().split('\n');
  const blocks = renderBlocks(lines, 'b', context, 0);
  return (
    <ExternalMediaContext.Provider
      value={{
        allowed: own || always || loaded === text,
        hosts: [...context.hosts],
        load: () => setLoaded(text),
      }}
    >
      <div className={'markdown' + (className ? ' ' + className : '')}>{blocks}</div>
    </ExternalMediaContext.Provider>
  );
}
