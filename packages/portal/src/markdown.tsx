'use client';
import { Fragment, type ReactNode } from 'react';
import { PortalLink } from './links';

/** Restricted Markdown for help articles and release notes. Raw HTML is always text. */
export function safeMarkdownHref(value: string): string | null {
  if (/^\/(?!\/)/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^\s)]+\))/g)
    .map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
        return <strong key={i}>{part.slice(2, -2)}</strong>;
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
        return <em key={i}>{part.slice(1, -1)}</em>;
      if (part.startsWith('`') && part.endsWith('`'))
        return <code key={i}>{part.slice(1, -1)}</code>;
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      if (link) {
        const href = safeMarkdownHref(link[2]!);
        if (href)
          return (
            <PortalLink key={i} href={href} rel="noreferrer noopener">
              {link[1]}
            </PortalLink>
          );
      }
      return <Fragment key={i}>{part}</Fragment>;
    });
}
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replaceAll('\r', '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    if (line.startsWith('```')) {
      const content: string[] = [];
      while (++i < lines.length && !lines[i]!.startsWith('```')) content.push(lines[i]!);
      blocks.push(
        <pre key={i}>
          <code>{content.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const content = inline(heading[2]!);
      blocks.push(
        heading[1]!.length === 1 ? (
          <h1 key={i}>{content}</h1>
        ) : heading[1]!.length === 2 ? (
          <h2 key={i}>{content}</h2>
        ) : (
          <h3 key={i}>{content}</h3>
        ),
      );
      continue;
    }
    if (/^-\s+/.test(line)) {
      const items: ReactNode[] = [];
      do {
        items.push(<li key={i}>{inline(lines[i]!.replace(/^-\s+/, ''))}</li>);
        i++;
      } while (i < lines.length && /^-\s+/.test(lines[i]!));
      i--;
      blocks.push(<ul key={i}>{items}</ul>);
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      do {
        items.push(<li key={i}>{inline(lines[i]!.replace(/^\d+\.\s+/, ''))}</li>);
        i++;
      } while (i < lines.length && /^\d+\.\s+/.test(lines[i]!));
      i--;
      blocks.push(<ol key={i}>{items}</ol>);
      continue;
    }
    blocks.push(<p key={i}>{inline(line)}</p>);
  }
  return <div className="markdown sp-markdown">{blocks}</div>;
}
