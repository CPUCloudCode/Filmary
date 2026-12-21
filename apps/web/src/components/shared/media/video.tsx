'use client';
import { useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import { Dialog } from '@taleshelf/ui';
import type { Video } from '@taleshelf/contracts';
import { tmdbImage } from '../../../lib/format';
import { useI18n, type MessageKey } from '../../../i18n';

/**
 * Plays TMDB videos inside Taleshelf. Nothing is requested from YouTube/Google until the viewer
 * explicitly presses play; the embed then uses the privacy-enhanced youtube-nocookie domain.
 */
export function VideoDialog({ video, onClose }: { video: Video | null; onClose: () => void }) {
  const { t } = useI18n();
  if (!video) return null;
  const src =
    'https://www.youtube-nocookie.com/embed/' +
    encodeURIComponent(video.key) +
    '?autoplay=1&rel=0&modestbranding=1&playsinline=1';
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={video.name}
      description={t('video.player')}
      size="lg"
      className="video-dialog"
    >
      <div className="video-frame">
        <iframe
          src={src}
          title={video.name}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <div className="video-meta">
        <p>{t('video.consent')}</p>
        <a
          href={'https://www.youtube.com/watch?v=' + encodeURIComponent(video.key)}
          target="_blank"
          rel="noreferrer"
        >
          {t('video.youtube')} <ExternalLink size={13} />
        </a>
      </div>
    </Dialog>
  );
}
export function VideoGallery({ videos, backdrop }: { videos: Video[]; backdrop: string | null }) {
  const { t } = useI18n();
  const [active, setActive] = useState<Video | null>(null);
  const image = tmdbImage(backdrop, 'w780');
  return (
    <>
      <ul className="video-grid">
        {videos.map((video) => (
          <li key={video.key}>
            <button
              type="button"
              className="video-tile"
              onClick={() => setActive(video)}
              aria-label={t('video.play', { name: video.name })}
            >
              <span
                className="video-thumb"
                style={image ? { backgroundImage: 'url(' + image + ')' } : undefined}
              >
                <span className="video-play">
                  <Play size={18} fill="currentColor" />
                </span>
              </span>
              <span className="video-text">
                <span className="video-type">{t(('video.type.' + video.type) as MessageKey)}</span>
                <strong>{video.name}</strong>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="caption">{t('video.consent')}</p>
      <VideoDialog video={active} onClose={() => setActive(null)} />
    </>
  );
}
