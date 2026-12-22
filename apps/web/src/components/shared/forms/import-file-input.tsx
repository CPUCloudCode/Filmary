'use client';
import { useId, useRef, useState, type DragEvent } from 'react';
import { FileCheck2, Upload, X } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../../i18n';

export function ImportFileInput({
  file,
  disabled,
  onChange,
  hint,
  csvOnly = false,
}: {
  file: File | null;
  disabled: boolean;
  onChange: (file: File | null) => void;
  hint?: string;
  csvOnly?: boolean;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  function choose(files: File[]) {
    if (disabled || !files.length) return;
    const selected = files[0]!;
    if (files.length !== 1) {
      setError(t('transfer.oneFile'));
      return;
    }
    if (!(csvOnly ? /\.csv$/i : /\.(zip|csv|xlsx|json)$/i).test(selected.name)) {
      setError(t(csvOnly ? 'transfer.goodreads.invalidFile' : 'transfer.invalidFile'));
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setError(t('transfer.tooLarge'));
      return;
    }
    if (!selected.size) {
      setError(t('transfer.emptyFile'));
      return;
    }
    setError('');
    onChange(selected);
  }
  function dragEnter(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (!disabled) {
      dragDepth.current++;
      setDragging(true);
    }
  }
  const size = file
    ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
        file.size < 1024 * 1024
          ? Math.max(1, Math.ceil(file.size / 1024))
          : file.size / (1024 * 1024),
      ) + (file.size < 1024 * 1024 ? ' KB' : ' MB')
    : '';
  return (
    <div className="transfer-file-field">
      <label id={id + '-label'} htmlFor={id}>
        {t('transfer.file')}
      </label>
      <input
        ref={input}
        id={id}
        className="transfer-file-native"
        hidden
        type="file"
        accept={csvOnly ? '.csv' : '.zip,.csv,.xlsx,.json'}
        aria-label={t('transfer.file')}
        aria-describedby={hint ? id + '-hint' : undefined}
        tabIndex={-1}
        disabled={disabled}
        onChange={(event) => {
          choose(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = '';
        }}
      />
      <div
        className="transfer-dropzone"
        data-dragging={dragging && !disabled ? 'true' : undefined}
        role="group"
        aria-labelledby={id + '-label'}
        aria-describedby={hint ? id + '-hint' : undefined}
        aria-disabled={disabled}
        onDragEnter={dragEnter}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          choose(Array.from(event.dataTransfer.files));
        }}
      >
        {file ? (
          <div className="transfer-file-info" role="status">
            <FileCheck2 size={24} aria-hidden="true" />
            <span>
              <strong>{file.name}</strong>
              <span className="muted small">{size}</span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label={t('transfer.removeFile')}
              onClick={() => {
                setError('');
                onChange(null);
              }}
            >
              <X size={17} />
            </Button>
          </div>
        ) : (
          <>
            <span className="transfer-drop-icon">
              <Upload size={23} aria-hidden="true" />
            </span>
            <strong>{t(dragging ? 'transfer.dropActive' : 'transfer.dropTitle')}</strong>
            <span className="muted small">
              {t(csvOnly ? 'transfer.goodreads.dropHint' : 'transfer.dropHint')}
            </span>
          </>
        )}
        <Button variant="secondary" disabled={disabled} onClick={() => input.current?.click()}>
          {t(file ? 'transfer.chooseAnother' : 'transfer.chooseFile')}
        </Button>
      </div>
      {hint && (
        <p id={id + '-hint'} className="muted small">
          {hint}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
