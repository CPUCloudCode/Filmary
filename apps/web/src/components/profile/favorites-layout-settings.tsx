'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import {
  defaultFavoritesLayout,
  type FavoriteBlock,
  type FavoriteBlockItem,
  type FavoritesLayout,
} from '@taleshelf/contracts';
import { useActions } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { SortableGrid } from '../shared/forms/sortable-grid';
import { useToast } from '../shared/feedback/toast';
import { useSettingsSave } from '../account/settings-save';

/** Block names as the overview titles them. */
const blockTitle: Record<FavoriteBlock, MessageKey> = {
  movies: 'fav.panelMovies',
  shows: 'fav.panelShows',
  books: 'fav.panelBooks',
  bookSeries: 'fav.panelBookSeries',
  people: 'panel.favPeople',
  characters: 'fav.panelCharacters',
  authors: 'panel.favAuthors',
  companies: 'panel.favCompanies',
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Settings › Appearance: which favourite blocks the own profile overview shows, in which order.
 * Visitors see the overview the same way; the favourites tab always lists every block.
 */
export function FavoritesLayoutSettings({ current }: { current: FavoritesLayout }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const client = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState(current);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(current), [current]);
  const name = (id: FavoriteBlock) => t(blockTitle[id]);
  const setBlock = (item: FavoriteBlockItem, visible: boolean) =>
    setDraft({
      ...draft,
      blocks: draft.blocks.map((known) => (known.id === item.id ? { ...known, visible } : known)),
    });
  async function save() {
    setBusy(true);
    try {
      await actions.preferences({ favoritesLayout: draft });
      // Profiles carry the layout; wait for them so the overview does not flash the old one.
      await client.invalidateQueries({ queryKey: ['user'] });
      toast(t('favlayout.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  useSettingsSave({
    label: t('favlayout.title'),
    dirty: !same(draft, current),
    save,
    discard: () => setDraft(current),
  });
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="fav-layout-title">
      <div className="settings-intro">
        <h2 id="fav-layout-title">{t('favlayout.title')}</h2>
        <p>{t('favlayout.text')}</p>
      </div>
      <SortableGrid
        className="sort-grid-rows"
        items={draft.blocks}
        getKey={(item) => item.id}
        getLabel={(item) => name(item.id)}
        onCommit={(blocks) => setDraft({ ...draft, blocks })}
        handleLabel={(title, position, total) => t('fav.handle', { title, position, total })}
        movedLabel={(title, position, total) => t('fav.moved', { title, position, total })}
        hint={t('fav.keyboardHint')}
        renderItem={(item) => (
          <span className={'widget-row' + (item.visible ? '' : ' is-hidden')}>
            <span className="widget-name">
              <strong>{name(item.id)}</strong>
              {!item.visible && <span className="muted small">{t('favlayout.hidden')}</span>}
            </span>
            <label className="switch-row is-bare">
              <input
                role="switch"
                type="checkbox"
                checked={item.visible}
                aria-label={t('favlayout.show', { name: name(item.id) })}
                onChange={(event) => setBlock(item, event.target.checked)}
              />
              <span className="switch-track" aria-hidden="true" />
            </label>
          </span>
        )}
      />
      <div className="button-row end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDraft({ ...defaultFavoritesLayout, ranked: draft.ranked })}
          disabled={busy || same(draft.blocks, defaultFavoritesLayout.blocks)}
        >
          <RotateCcw size={14} /> {t('favlayout.reset')}
        </Button>
      </div>
    </section>
  );
}
