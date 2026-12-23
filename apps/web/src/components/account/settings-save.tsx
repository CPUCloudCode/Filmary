'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../i18n';

interface Handlers {
  save: () => Promise<unknown>;
  discard: () => void;
}
interface Unsaved {
  id: string;
  label: string;
  /** true: cannot be saved right now; a text also says why. */
  blocked: boolean | string;
  handlers: RefObject<Handlers>;
}
type Register = (id: string, entry: Unsaved | null) => void;

export const SettingsSaveContext = createContext<Register>(() => {});

/** Reports a settings section with unsaved changes to the save bar of the page. */
export function useSettingsSave({
  label,
  dirty,
  blocked = false,
  save,
  discard,
}: { label: string; dirty: boolean; blocked?: boolean | string } & Handlers) {
  const register = useContext(SettingsSaveContext);
  const id = useId();
  const handlers = useRef<Handlers>({ save, discard });
  useEffect(() => {
    handlers.current = { save, discard };
  });
  useEffect(() => {
    if (!dirty) return;
    register(id, { id, label, blocked, handlers });
    return () => register(id, null);
  }, [register, id, label, dirty, blocked]);
}

/** All sections of the settings page that wait to be saved. */
export function useUnsavedSettings() {
  const [unsaved, setUnsaved] = useState<Unsaved[]>([]);
  const register = useCallback<Register>(
    (id, entry) =>
      setUnsaved((all) => [...all.filter((item) => item.id !== id), ...(entry ? [entry] : [])]),
    [],
  );
  const pending = unsaved.length > 0;
  // Closing or reloading the page asks first; the browser words the question.
  useEffect(() => {
    if (!pending) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [pending]);
  return { unsaved, register };
}

/** Stays in view while scrolling and saves every changed section at once. */
export function SettingsSaveBar({ unsaved }: { unsaved: Unsaved[] }) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const reason = unsaved.map((item) => item.blocked).find((item) => typeof item === 'string');
  async function save() {
    setSaving(true);
    try {
      // One after the other: some sections write to the same profile. Each reports its own result.
      for (const item of unsaved) await item.handlers.current.save();
    } finally {
      setSaving(false);
    }
  }
  if (!unsaved.length) return null;
  return (
    <div className="save-bar" role="region" aria-label={t('settings.unsaved')}>
      <p aria-live="polite">
        <strong>{t('settings.unsaved')}</strong>
        <span>{reason || unsaved.map((item) => item.label).join(', ')}</span>
      </p>
      <Button
        variant="ghost"
        disabled={saving}
        onClick={() => unsaved.forEach((item) => item.handlers.current.discard())}
      >
        {t('form.discard')}
      </Button>
      <Button disabled={saving || unsaved.some((item) => item.blocked)} onClick={() => void save()}>
        {saving ? t('common.saving') : t('common.save')}
      </Button>
    </div>
  );
}
