'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { BookOpen, Check, Film, Lock, RotateCcw, Tv } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import {
  bookWidgets,
  defaultStatsLayout,
  fixedWidthWidgets,
  statsTypes,
  paletteTypeColor,
  type StatsLayout,
  type StatsType,
  type StatsWidgetItem,
} from '@taleshelf/contracts';
import { useActions } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { SortableGrid } from '../shared/forms/sortable-grid';
import { ColorPicker, CustomColorSwatch } from '../shared/forms/color-picker';
import { typeColorValue } from '../../lib/community-accent';
import { useToast } from '../shared/feedback/toast';
import { useSettingsSave } from '../account/settings-save';

const typeIcon = { TV: Tv, MOVIE: Film, BOOK: BookOpen };
const typeLabel: Record<StatsType, MessageKey> = {
  TV: 'common.shows',
  MOVIE: 'common.movies',
  BOOK: 'summary.books',
};
const sameLayout = (a: StatsLayout, b: StatsLayout) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Everything about the own statistics in one place: overview summaries, books on or off, the
 * colour of each media type and the panels (order by dragging, shown or hidden, half or full width).
 */
export function StatsLayoutEditor({
  value,
  onChange,
}: {
  value: StatsLayout;
  onChange: (value: StatsLayout) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [picking, setPicking] = useState<StatsType | null>(null);
  const set = (patch: Partial<StatsLayout>) => onChange({ ...value, ...patch });
  const setWidget = (item: StatsWidgetItem, patch: Partial<StatsWidgetItem>) =>
    set({
      widgets: value.widgets.map((known) =>
        known.id === item.id ? { ...known, ...patch } : known,
      ),
    });
  const name = (widget: StatsWidgetItem['id']) => t(('pstats.w.' + widget) as MessageKey);
  return (
    <div className="stats-editor">
      <fieldset className="stats-editor-group">
        <legend>{t('pstats.overviewTitle')}</legend>
        <p className="field-hint">{t('pstats.overviewHint')}</p>
        <div className="type-chips">
          {statsTypes.map((type) => {
            const on = value.overview.includes(type);
            const Icon = typeIcon[type];
            return (
              <button
                key={type}
                type="button"
                className={'type-chip seg-' + type.toLowerCase() + (on ? ' is-on' : '')}
                aria-pressed={on}
                onClick={() =>
                  set({
                    overview: on
                      ? value.overview.filter((item) => item !== type)
                      : statsTypes.filter((item) => item === type || value.overview.includes(item)),
                  })
                }
              >
                <Icon size={15} aria-hidden="true" /> {t(typeLabel[type])}
                {on && <Check size={14} strokeWidth={3} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className="switch-row setting-switch">
        <span>
          {t('pstats.booksTitle')}
          <small className="switch-hint">{t('pstats.booksHint')}</small>
        </span>
        <input
          role="switch"
          type="checkbox"
          checked={value.books}
          onChange={(event) => set({ books: event.target.checked })}
        />
        <span className="switch-track" aria-hidden="true" />
      </label>
      <fieldset className="stats-editor-group">
        <legend>{t('pstats.colorsTitle')}</legend>
        <p className="field-hint">{t('pstats.colorsHint')}</p>
        <div className="type-colors">
          {statsTypes.map((type) => {
            const Icon = typeIcon[type];
            const labelId = id + '-color-' + type;
            const pickerId = id + '-picker-' + type;
            const current = value.colors[type];
            const custom = current.startsWith('#') ? current : null;
            return (
              <div key={type} className="type-color-row">
                <span id={labelId} className="type-color-label">
                  <Icon size={15} aria-hidden="true" /> {t(typeLabel[type])}
                </span>
                <div className="color-swatches">
                  <div className="color-swatches" role="radiogroup" aria-labelledby={labelId}>
                    {paletteTypeColor.options.map((color) => {
                      const label =
                        color === 'accent'
                          ? t('pstats.colorAccent')
                          : t(('accent.' + color) as MessageKey);
                      return (
                        <button
                          key={color}
                          type="button"
                          role="radio"
                          aria-checked={current === color}
                          aria-label={label}
                          title={label}
                          className={'color-swatch' + (color === 'accent' ? ' is-accent' : '')}
                          style={{ background: typeColorValue(color) }}
                          onClick={() => {
                            setPicking(null);
                            set({ colors: { ...value.colors, [type]: color } });
                          }}
                        >
                          {current === color && <Check size={13} strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                  <CustomColorSwatch
                    className="color-swatch"
                    value={custom}
                    open={picking === type}
                    controls={pickerId}
                    onToggle={() => setPicking(picking === type ? null : type)}
                  />
                </div>
                {picking === type && (
                  <ColorPicker
                    id={pickerId}
                    value={custom}
                    fallback={typeColorValue(current)}
                    preview="type"
                    onCancel={() => setPicking(null)}
                    onApply={(color) => {
                      setPicking(null);
                      set({ colors: { ...value.colors, [type]: color } });
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="stats-editor-group">
        <legend>{t('pstats.widgetsTitle')}</legend>
        <p className="field-hint">{t('pstats.widgetsHint')}</p>
        <SortableGrid
          className="sort-grid-rows"
          items={value.widgets}
          getKey={(item) => item.id}
          getLabel={(item) => name(item.id)}
          onCommit={(widgets) => set({ widgets })}
          handleLabel={(title, position, total) => t('pstats.handle', { title, position, total })}
          movedLabel={(title, position, total) => t('pstats.moved', { title, position, total })}
          hint={t('pstats.keyboardHint')}
          renderItem={(item) => {
            const off = bookWidgets.includes(item.id) && !value.books;
            return (
              <span className={'widget-row' + (item.visible && !off ? '' : ' is-hidden')}>
                <span className="widget-name">
                  <strong>{name(item.id)}</strong>
                  {item.id === 'criteria' && (
                    <span className="private-tag">
                      <Lock size={11} /> {t('common.onlyYou')}
                    </span>
                  )}
                  {off && <span className="muted small">{t('pstats.booksOff')}</span>}
                </span>
                {!fixedWidthWidgets.includes(item.id) && (
                  <button
                    type="button"
                    className="width-toggle"
                    aria-pressed={item.wide}
                    aria-label={t('pstats.wideLabel', { title: name(item.id) })}
                    title={item.wide ? t('pstats.wide') : t('pstats.half')}
                    onClick={() => setWidget(item, { wide: !item.wide })}
                  >
                    <span
                      className={'width-icon' + (item.wide ? ' is-wide' : '')}
                      aria-hidden="true"
                    >
                      <span />
                      <span />
                    </span>
                    {item.wide ? t('pstats.wide') : t('pstats.half')}
                  </button>
                )}
                <label className="switch-row is-bare">
                  <input
                    role="switch"
                    type="checkbox"
                    checked={item.visible}
                    aria-label={t('pstats.visibleLabel', { title: name(item.id) })}
                    onChange={(event) => setWidget(item, { visible: event.target.checked })}
                  />
                  <span className="switch-track" aria-hidden="true" />
                </label>
              </span>
            );
          }}
        />
      </fieldset>
    </div>
  );
}

function useSaveLayout() {
  const { t, error } = useI18n();
  const actions = useActions();
  const client = useQueryClient();
  const toast = useToast();
  return async (statsLayout: StatsLayout) => {
    try {
      await actions.preferences({ statsLayout });
      // Profiles carry the layout; wait for them so the page does not flash the old one.
      await client.invalidateQueries({ queryKey: ['user'] });
      toast(t('pstats.saved'));
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    }
  };
}

/** Dialog on the own statistics page; changes preview live and only stay when saved. */
export function StatsCustomizer({
  open,
  value,
  onPreview,
  onClose,
}: {
  open: boolean;
  value: StatsLayout;
  onPreview: (value: StatsLayout | null) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const save = useSaveLayout();
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);
  const change = (next: StatsLayout) => {
    setDraft(next);
    onPreview(next);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && !busy && onClose()}
      title={t('pstats.customizeTitle')}
      description={t('pstats.customizeText')}
      size="lg"
      className="stats-customizer"
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <StatsLayoutEditor value={draft} onChange={change} />
      <div className="editor-footer">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => change(defaultStatsLayout)}
          disabled={busy || sameLayout(draft, defaultStatsLayout)}
        >
          <RotateCcw size={14} /> {t('pstats.reset')}
        </Button>
        <div className="button-row">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={busy || sameLayout(draft, value)}
            onClick={() => {
              setBusy(true);
              void save(draft)
                .then((saved) => saved && onClose())
                .finally(() => setBusy(false));
            }}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Settings › Appearance: the same editor inline. */
export function StatsLayoutSettings({ current }: { current: StatsLayout }) {
  const { t } = useI18n();
  const save = useSaveLayout();
  const [draft, setDraft] = useState(current);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(current), [current]);
  useSettingsSave({
    label: t('pstats.settingsTitle'),
    dirty: !sameLayout(draft, current),
    save: () => {
      setBusy(true);
      return save(draft).finally(() => setBusy(false));
    },
    discard: () => setDraft(current),
  });
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="stats-layout-title">
      <div className="settings-intro">
        <h2 id="stats-layout-title">{t('pstats.settingsTitle')}</h2>
        <p>{t('pstats.settingsText')}</p>
      </div>
      <StatsLayoutEditor value={draft} onChange={setDraft} />
      <div className="button-row end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setDraft(defaultStatsLayout)}
          disabled={busy || sameLayout(draft, defaultStatsLayout)}
        >
          <RotateCcw size={14} /> {t('pstats.reset')}
        </Button>
      </div>
    </section>
  );
}
