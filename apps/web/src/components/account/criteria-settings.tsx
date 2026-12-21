'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, SlidersHorizontal, Trash2, Users } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  CUSTOM_CRITERIA_MAX,
  CUSTOM_CRITERION_NAME_MAX,
  criteriaFields,
  criteriaSettingsOf,
  type CriteriaKind,
  type CriteriaSettings,
  type CriterionWeight,
  type CustomCriterion,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useActions } from '../../lib/hooks';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { useCriterionLabel } from '../library/editor/criteria-fields';

const kinds: CriteriaKind[] = ['MOVIE', 'TV', 'BOOK'];
/** Random, never reused key: renaming keeps values, a deleted criterion never returns with them. */
function newKey(): CustomCriterion {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return ('x_' +
    Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')) as CustomCriterion;
}
const same = (a: CriteriaSettings, b: CriteriaSettings) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Own criteria per set: weights for the suggested overall score, built-in criteria to hide and up
 * to five own ones. Drafted locally and saved as a whole; deleting an own criterion asks first,
 * because its values disappear from every title of the set.
 */
export function CriteriaSettingsSection() {
  const { t, tp, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const confirm = useConfirm();
  const label = useCriterionLabel();
  const stored = criteriaSettingsOf(session.user?.criteriaSettings);
  const [draft, setDraft] = useState<CriteriaSettings>(stored);
  // The editors link here with their set (?criteria=BOOK#criteria).
  const params = useSearchParams();
  const linked = params.get('criteria');
  const [kind, setKind] = useState<CriteriaKind>(
    kinds.includes(linked as CriteriaKind) ? (linked as CriteriaKind) : 'MOVIE',
  );
  useEffect(() => {
    if (window.location.hash === '#criteria')
      document.getElementById('criteria')?.scrollIntoView({ block: 'start' });
  }, []);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const storedKey = JSON.stringify(stored);
  useEffect(() => setDraft(criteriaSettingsOf(JSON.parse(storedKey))), [storedKey]);
  const current = draft[kind];
  const fields = criteriaFields(kind, draft);
  const dirty = !same(draft, stored);
  const taken = (value: string) =>
    fields.some((field) => label(field).toLocaleLowerCase() === value.trim().toLocaleLowerCase());

  function update(next: Partial<CriteriaSettings[CriteriaKind]>) {
    setDraft({ ...draft, [kind]: { ...current, ...next } });
  }
  function weigh(key: string, weight: CriterionWeight) {
    const weights = { ...current.weights } as Record<string, CriterionWeight>;
    if (weight === 1) delete weights[key];
    else weights[key] = weight;
    update({ weights });
  }
  function add() {
    const value = name.trim();
    if (!value || taken(value) || current.custom.length >= CUSTOM_CRITERIA_MAX) return;
    update({ custom: [...current.custom, { key: newKey(), name: value }] });
    setName('');
  }
  async function save() {
    const removed = kinds.flatMap((set) =>
      stored[set].custom.filter((item) => !draft[set].custom.some((kept) => kept.key === item.key)),
    );
    if (
      removed.length &&
      !(await confirm({
        message: tp('criteria.settings.removeConfirm', removed.length, {
          names: removed.map((item) => item.name).join(', '),
        }),
        action: t('criteria.settings.removeAction'),
      }))
    )
      return;
    setBusy(true);
    try {
      await actions.criteriaSettings(draft);
      toast(t('criteria.settings.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="criteria"
      className="panel settings-section is-stacked criteria-settings"
      aria-labelledby="criteria-settings-title"
    >
      <div className="settings-intro">
        <h2 id="criteria-settings-title">
          <SlidersHorizontal size={18} aria-hidden="true" /> {t('criteria.settings.title')}
        </h2>
        <p>{t('criteria.settings.text')}</p>
      </div>
      <div className="segmented small" role="group" aria-label={t('criteria.settings.set')}>
        {kinds.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={kind === key}
            onClick={() => {
              setKind(key);
              setName('');
            }}
          >
            {t(`criteria.settings.kind.${key}`)}
          </button>
        ))}
      </div>
      <ul className="criteria-settings-list" aria-label={t('criteria.settings.listLabel')}>
        {fields.map((field) => {
          const custom = field.name !== null;
          return (
            <li key={field.key} className={field.hidden ? 'is-hidden' : undefined}>
              {custom ? (
                <input
                  className="criteria-name"
                  value={field.name ?? ''}
                  maxLength={CUSTOM_CRITERION_NAME_MAX}
                  aria-label={t('criteria.settings.rename')}
                  onChange={(event) =>
                    update({
                      custom: current.custom.map((item) =>
                        item.key === field.key ? { ...item, name: event.target.value } : item,
                      ),
                    })
                  }
                />
              ) : (
                <span className="criteria-name">{label(field)}</span>
              )}
              <Select
                label={t('criteria.settings.weightLabel', { criterion: label(field) })}
                value={String(field.weight)}
                disabled={field.hidden}
                onValueChange={(value) => weigh(field.key, Number(value) as CriterionWeight)}
                options={[1, 2, 3].map((weight) => ({
                  value: String(weight),
                  label: t(`criteria.settings.weight.${weight as CriterionWeight}`),
                }))}
              />
              {custom ? (
                <Button
                  size="sm"
                  variant="danger"
                  aria-label={t('criteria.settings.remove', { criterion: label(field) })}
                  onClick={() =>
                    update({
                      custom: current.custom.filter((item) => item.key !== field.key),
                      weights: Object.fromEntries(
                        Object.entries(current.weights).filter(([key]) => key !== field.key),
                      ),
                    })
                  }
                >
                  <Trash2 size={15} />
                </Button>
              ) : (
                <label className="switch-row criteria-show">
                  <span className="sr-only">
                    {t('criteria.settings.show', { criterion: label(field) })}
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={!field.hidden}
                    onChange={(event) =>
                      update({
                        hidden: event.target.checked
                          ? current.hidden.filter((key) => key !== field.key)
                          : [...current.hidden, field.key as (typeof current.hidden)[number]],
                      })
                    }
                  />
                  <span className="switch-track" aria-hidden="true" />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="criteria-add"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input
          value={name}
          maxLength={CUSTOM_CRITERION_NAME_MAX}
          placeholder={t('criteria.settings.addPlaceholder')}
          aria-label={t('criteria.settings.addLabel')}
          disabled={current.custom.length >= CUSTOM_CRITERIA_MAX}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          disabled={!name.trim() || taken(name) || current.custom.length >= CUSTOM_CRITERIA_MAX}
        >
          <Plus size={15} /> {t('criteria.settings.add')}
        </Button>
      </form>
      <p className="field-hint">
        {taken(name)
          ? t('criteria.settings.taken')
          : t('criteria.settings.addHint', {
              count: CUSTOM_CRITERIA_MAX - current.custom.length,
            })}
      </p>
      <div className="settings-actions">
        <Button
          onClick={() => void save()}
          disabled={
            busy ||
            !dirty ||
            kinds.some((set) => draft[set].custom.some((item) => !item.name.trim()))
          }
        >
          {t('criteria.settings.save')}
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={() => setDraft(stored)} disabled={busy}>
            {t('criteria.settings.discard')}
          </Button>
        )}
      </div>
      <CriteriaShareSwitch />
    </section>
  );
}

/** Opt-in: built-in criteria of public titles count anonymously in community means. */
function CriteriaShareSwitch() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(session.user?.criteriaShare ?? false);
  useEffect(() => setEnabled(session.user?.criteriaShare ?? false), [session.user?.criteriaShare]);
  return (
    <label className="switch-row setting-switch criteria-share">
      <span>
        <Users size={15} aria-hidden="true" /> {t('criteria.share')}
        <small className="switch-hint">{t('criteria.shareHint')}</small>
      </span>
      <input
        role="switch"
        type="checkbox"
        checked={enabled}
        disabled={busy}
        onChange={(event) => {
          const criteriaShare = event.target.checked;
          setEnabled(criteriaShare);
          setBusy(true);
          void actions
            .preferences({ criteriaShare })
            .catch((failure: unknown) => {
              setEnabled(!criteriaShare);
              toast(error(failure), 'error');
            })
            .finally(() => setBusy(false));
        }}
      />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}
