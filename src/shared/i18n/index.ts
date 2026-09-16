// 🌐 Переводчик агента печати.
// Используется ТОЛЬКО в main-процессе: tsconfig.renderer.json собирает src/shared
// как ES-модули в тот же out/, и CommonJS-версия этого файла была бы перезаписана.
// Поэтому renderer получает готовый словарь через IPC (см. preload getI18n).
import ru from './ru.json';
import ro from './ro.json';
import uk from './uk.json';
import pl from './pl.json';
import type { AgentLocale } from '../types';

export type Locale = AgentLocale;
export const SUPPORTED_LOCALES: readonly Locale[] = ['ru', 'ro', 'uk', 'pl'];
export const DEFAULT_LOCALE: Locale = 'ru';

export interface Messages {
  [key: string]: string | Messages;
}

export type TranslateVars = Record<string, string | number>;

// Полезная нагрузка для renderer: словарь языка + эталон для fallback
export interface I18nPayload {
  locale: Locale;
  messages: Messages;
  fallback: Messages;
}

const dictionaries: Record<Locale, Messages> = { ru, ro, uk, pl };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function lookupMessage(messages: Messages, key: string): string | undefined {
  let node: string | Messages | undefined = messages;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

export function formatMessage(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  );
}

export function translate(locale: Locale, key: string, vars?: TranslateVars): string {
  const template = lookupMessage(dictionaries[locale], key)
    ?? lookupMessage(dictionaries[DEFAULT_LOCALE], key)
    ?? key;
  return formatMessage(template, vars);
}

let currentLocale: Locale = DEFAULT_LOCALE;

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

// Перевод на текущем языке интерфейса агента
export function t(key: string, vars?: TranslateVars): string {
  return translate(currentLocale, key, vars);
}

export function getI18nPayload(locale: Locale = currentLocale): I18nPayload {
  return { locale, messages: dictionaries[locale], fallback: dictionaries[DEFAULT_LOCALE] };
}
