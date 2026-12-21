import type { SupportAttachment, SupportAttachmentType } from '@taleshelf/contracts';

/** Columns a ticket view needs; the bytes are only read by the download route. */
export const attachmentSelect = { id: true, name: true, mime: true, size: true } as const;

export const toAttachment = (row: {
  id: string;
  name: string;
  mime: string;
  size: number;
}): SupportAttachment => ({
  id: row.id,
  name: row.name,
  mime: row.mime as SupportAttachmentType,
  size: row.size,
});
