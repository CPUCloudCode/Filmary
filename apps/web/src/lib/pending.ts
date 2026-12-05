'use client';
import { useSyncExternalStore } from 'react';

/**
 * Running personal mutations (library, tracking, …). Drives the global top progress bar and
 * lets buttons for a title stay busy while a slow save (e.g. completing a long series) runs.
 */
const running = new Map<number, string | null>();
const listeners = new Set<() => void>();
let nextId = 0;
let version = 0;

function emit() {
  version++;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const uuid = /\/(?:library|tracking)\/([0-9a-f-]{36})(?:\/|$)/i;

/** Tracks a request; the media id is taken from `/library/:id` or `/tracking/:id` paths. */
export function trackPending<T>(path: string, request: Promise<T>): Promise<T> {
  const id = nextId++;
  running.set(id, uuid.exec(path)?.[1] ?? null);
  emit();
  return request.finally(() => {
    running.delete(id);
    emit();
  });
}
export function usePendingCount() {
  return useSyncExternalStore(
    subscribe,
    () => running.size,
    () => 0,
  );
}
/** True while a mutation for this title is in flight. */
export function useMediaPending(mediaId: string) {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  for (const value of running.values()) if (value === mediaId) return true;
  return false;
}
