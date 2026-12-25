'use client';
import { useState } from 'react';

/** Number of a row in an ordered list. Typing another one moves the row there. */
export function PositionInput({
  position,
  count,
  label,
  onMove,
}: {
  /** Counted from 0. */
  position: number;
  count: number;
  label: string;
  onMove: (to: number) => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const commit = () => {
    const to = Math.min(count, Math.round(Number(value))) - 1;
    if (value && Number.isFinite(to) && to >= 0 && to !== position) onMove(to);
    setValue(null);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      className="position-input"
      value={value ?? String(position + 1)}
      maxLength={3}
      aria-label={label}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setValue(event.target.value.replace(/\D/g, ''))}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
    />
  );
}
