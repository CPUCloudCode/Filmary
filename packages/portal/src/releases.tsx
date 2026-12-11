'use client';
import { useQuery } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { APP_VERSION } from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { Markdown } from './markdown';
import { EmptyState, ErrorState, Loading, PageHeader } from './ui';

export interface ReleaseNote {
  version: string;
  markdown: string;
}
/** Splits "# 0.3.0 · Title" and an optional date line off the Markdown body. */
export function parseRelease(note: ReleaseNote) {
  const lines = note.markdown.replaceAll('\r', '').split('\n');
  let title = 'Version ' + note.version;
  let date = '';
  let i = 0;
  while (i < lines.length && !lines[i]!.trim()) i++;
  const heading = /^#\s+(.+)$/.exec(lines[i] ?? '');
  if (heading) {
    title = heading[1]!.replace(
      new RegExp('^' + note.version.replaceAll('.', '\\.') + '\\s*·\\s*'),
      '',
    );
    i++;
    while (i < lines.length && !lines[i]!.trim()) i++;
    if (lines[i] && !/^[#-]/.test(lines[i]!) && lines[i]!.length < 40) {
      date = lines[i]!.trim();
      i++;
    }
  }
  return { title, date, body: lines.slice(i).join('\n') };
}

export function useReleases() {
  return useQuery({
    queryKey: ['support', 'releases'],
    queryFn: () => api<{ version: string; releases: ReleaseNote[] }>('/releases'),
    staleTime: 5 * 60000,
  });
}

/** Version history; rendered by the support site and the Filmary app's /changelog. */
export function ReleaseNotes() {
  const query = useReleases();
  return (
    <>
      <PageHeader
        eyebrow={
          <>
            <Sparkles size={14} /> Aktuelle Version {APP_VERSION}
          </>
        }
        title="Neuigkeiten"
        description="Neue Funktionen, Verbesserungen und Korrekturen – nach Version geordnet."
      />
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.releases.length ? (
        <EmptyState title="Noch keine Versionshinweise" />
      ) : (
        <div className="sp-releases">
          <nav className="sp-release-nav" aria-label="Versionen">
            {query.data.releases.map((r) => (
              <a key={r.version} href={'#v' + r.version}>
                v{r.version}
                {r.version === query.data.version && (
                  <span className="sp-chip is-accent">Aktuell</span>
                )}
              </a>
            ))}
          </nav>
          <div className="sp-release-list">
            {query.data.releases.map((r) => {
              const note = parseRelease(r);
              return (
                <article key={r.version} id={'v' + r.version} className="sp-release">
                  <header>
                    <span className="sp-version-chip">v{r.version}</span>
                    {r.version === query.data.version && (
                      <span className="sp-chip is-accent">Aktuelle Version</span>
                    )}
                    {note.date && <span className="sp-muted">{note.date}</span>}
                  </header>
                  <h2>{note.title}</h2>
                  <Markdown text={note.body} />
                </article>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
