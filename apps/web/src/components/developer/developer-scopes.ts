import type { DeveloperScope } from '@taleshelf/contracts';
import type { MessageKey } from '../../i18n';

export const scopeLabel: Record<DeveloperScope, MessageKey> = {
  'library:read': 'developer.library',
  'history:read': 'developer.history',
};

export const scopeHint: Record<DeveloperScope, MessageKey> = {
  'library:read': 'developer.libraryHint',
  'history:read': 'developer.historyHint',
};
