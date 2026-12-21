import { cookies, headers } from 'next/headers';
import { localeCookie } from '@taleshelf/contracts';
import { createTranslator, resolveLocale, type MessageKey } from './core';

export async function getLocale() {
  const [store, list] = await Promise.all([cookies(), headers()]);
  return resolveLocale(store.get(localeCookie)?.value, list.get('accept-language'));
}
export async function pageTitle(key: MessageKey) {
  return { title: createTranslator(await getLocale()).t(key) };
}
