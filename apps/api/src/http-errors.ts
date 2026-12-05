import { HttpException } from '@nestjs/common';

/** Only recognised body-parser errors may supply an HTTP status outside Nest. */
export function publicError(error: unknown): { status: number; message: string } {
  if (error instanceof HttpException) return { status: error.getStatus(), message: error.message };
  const type = error && typeof error === 'object' && 'type' in error ? error.type : null;
  if (type === 'entity.too.large' || type === 'parameters.too.many')
    return { status: 413, message: 'Der Anfrageinhalt ist zu groß.' };
  if (type === 'charset.unsupported' || type === 'encoding.unsupported')
    return { status: 415, message: 'Nicht unterstützte Zeichen- oder Inhaltskodierung.' };
  if (['entity.parse.failed', 'request.aborted', 'request.size.invalid'].includes(String(type)))
    return { status: 400, message: 'Ungültiger Anfrageinhalt.' };
  return { status: 500, message: 'Ein interner Fehler ist aufgetreten.' };
}

/** Capability URLs are credentials, including when an unrelated dependency fails. */
export function redactedPath(path: string) {
  return path
    .replace(/(\/calendar\/ical\/)\/?[^/]+/, '$1[token]')
    .replace(/(\/year-review\/shared\/)[^/]+/, '$1[token]');
}
