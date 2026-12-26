'use client';
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { shelfStyles, type PublicProfile, type ShelfStyle } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useActions } from '../../lib/hooks';
import { useRun } from '../circles/circle-search';
import { useSession } from '../shell/providers';
import { ShelfObject, coverStyle, useShelf } from './shelf-parts';

/** The designs side by side, each with own titles from the shelf. A choice applies at once. */
export function ShelfStylePicker({ current, label }: { current: ShelfStyle; label: string }) {
  const { t } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const client = useQueryClient();
  const { run } = useRun();
  const name = useId();
  const [chosen, setChosen] = useState(current);
  const username = session.user?.username ?? '';
  const { data } = useShelf(username, !!username);
  const board = data?.boards.find(({ items }) => items.length);
  const choose = async (shelfStyle: ShelfStyle) => {
    const before = chosen;
    setChosen(shelfStyle);
    const saved = await run(() => actions.preferences({ shelfStyle }), t('shelf.designSaved'));
    if (!saved) return setChosen(before);
    client.setQueryData<PublicProfile>(
      ['user', username, session.user?.id ?? null],
      (profile) => profile && { ...profile, shelfStyle },
    );
  };
  return (
    <div className="shelf-designs" role="radiogroup" aria-label={label}>
      {shelfStyles.map((style) => (
        <label key={style}>
          <input
            type="radio"
            className="sr-only"
            name={name}
            checked={chosen === style}
            onChange={() => void choose(style)}
          />
          <span className="shelf-design-view" aria-hidden="true">
            <span className="shelf-boards" data-style={style}>
              <span className="shelf-board">
                <span className="shelf-plank">
                  {[0, 1, 2].map((place) => {
                    const title = board?.items[place]?.title;
                    return (
                      <span key={place} className="shelf-spot" style={title && coverStyle(title)}>
                        <span className="shelf-place">
                          {board && title ? (
                            <ShelfObject kind={board.kind} title={title} />
                          ) : (
                            <span className="shelf-object is-movie is-blank">
                              <span className="shelf-face is-front" />
                              <span className="shelf-face is-spine" />
                            </span>
                          )}
                        </span>
                        <span className="shelf-label" />
                      </span>
                    );
                  })}
                </span>
              </span>
            </span>
          </span>
          <span>{t(`shelf.style.${style}`)}</span>
        </label>
      ))}
    </div>
  );
}
