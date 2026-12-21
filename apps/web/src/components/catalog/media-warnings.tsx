'use client';

import { useState } from 'react';
import { Button } from '@taleshelf/ui';
import { mediaWarningsInput, type MediaWarning } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';

export function MediaWarnings({
  id,
  warnings,
  onSaved,
}: {
  id: string;
  warnings: MediaWarning[];
  onSaved: () => void;
}) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const [draft, setDraft] = useState<MediaWarning[]>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const input = mediaWarningsInput.safeParse(draft ?? warnings);
  function patch(index: number, values: Partial<MediaWarning>) {
    setDraft((items) => items?.map((row, i) => (i === index ? { ...row, ...values } : row)));
  }
  async function save() {
    if (!input.success) return;
    setBusy(true);
    setFailure('');
    try {
      await api(
        '/media-sources/' + id + '/warnings',
        {
          method: 'PUT',
          body: JSON.stringify(input.data),
        },
        session.csrfToken,
      );
      onSaved();
      setDraft(undefined);
    } catch (problem) {
      setFailure(error(problem));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details id="warnings">
      <summary>{t('source.warnings')}</summary>
      <p className="caption">
        {t(warnings.length ? 'source.warningCoverage' : 'source.warningUnknown')}
      </p>
      {warnings.length > 0 && (
        <ul>
          {warnings.map((item, index) => (
            <li key={index}>
              <strong>{item.topic}</strong> · {item.source}
            </li>
          ))}
        </ul>
      )}
      {session.roles.includes('admin') &&
        (draft ? (
          <form
            className="field"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {draft.map((item, index) => (
              <div className="field" key={index}>
                <label htmlFor={'warning-topic-' + index}>{t('source.warningTopic')}</label>
                <input
                  id={'warning-topic-' + index}
                  value={item.topic}
                  maxLength={160}
                  required
                  onChange={(event) => patch(index, { topic: event.target.value })}
                />
                <label htmlFor={'warning-source-' + index}>{t('source.citation')}</label>
                <input
                  id={'warning-source-' + index}
                  value={item.source}
                  minLength={5}
                  maxLength={500}
                  required
                  onChange={(event) => patch(index, { source: event.target.value })}
                />
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => setDraft(draft.filter((_, i) => i !== index))}
                >
                  {t('source.warningRemove')}
                </Button>
              </div>
            ))}
            {draft.length < 12 && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDraft([...draft, { topic: '', source: '' }])}
              >
                {t('source.warningAdd')}
              </Button>
            )}
            {failure && <p role="alert">{failure}</p>}
            <div className="button-row">
              <Button
                variant="ghost"
                type="button"
                disabled={busy}
                onClick={() => setDraft(undefined)}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={busy || !input.success}>
                {t('common.save')}
              </Button>
            </div>
          </form>
        ) : (
          <Button type="button" variant="ghost" onClick={() => setDraft(warnings)}>
            {t('source.warningEdit')}
          </Button>
        ))}
    </details>
  );
}
