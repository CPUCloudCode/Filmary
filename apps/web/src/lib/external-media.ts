'use client';
import { useSyncExternalStore } from 'react';

/**
 * "Always load external media" of this browser. Images and videos that members link lie on other
 * people's servers, which see the visitor's IP address, so they wait for a click unless the visitor
 * chose otherwise here. Kept in local storage and never sent to Taleshelf.
 */
const KEY = 'taleshelf-external-media';
const listeners = new Set<() => void>();
/** Holds the choice for this visit where storage is blocked. */
let fallback = false;

function read() {
  try {
    return localStorage.getItem(KEY) === 'always';
  } catch {
    return fallback;
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
export function setExternalMediaAlways(value: boolean) {
  fallback = value;
  try {
    if (value) localStorage.setItem(KEY, 'always');
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: valid until the page is closed.
  }
  listeners.forEach((listener) => listener());
}
export const useExternalMediaAlways = () => useSyncExternalStore(subscribe, read, () => false);

const never = () => () => {};
/** Host of this Taleshelf; empty on the server. Its own images never wait for a click. */
export const useOwnHost = () =>
  useSyncExternalStore(
    never,
    () => location.host,
    () => '',
  );
