'use client';
import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';

/** Small "i" next to a label; the explanation opens in a popover instead of taking up room. */
export function InfoTip({
  label,
  title = label,
  children,
}: {
  label: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="icon-button small watch-info-trigger"
          aria-label={label}
          title={label}
        >
          <Info size={15} />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          className="info-pop"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label={label}
        >
          <strong>{title}</strong>
          {children}
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
