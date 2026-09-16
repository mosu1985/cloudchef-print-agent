"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_LOCALE = exports.SUPPORTED_LOCALES = void 0;
exports.isLocale = isLocale;
exports.lookupMessage = lookupMessage;
exports.formatMessage = formatMessage;
exports.translate = translate;
exports.getLocale = getLocale;
exports.setLocale = setLocale;
exports.t = t;
exports.getI18nPayload = getI18nPayload;
// 🌐 Переводчик агента печати.
// Используется ТОЛЬКО в main-процессе: tsconfig.renderer.json собирает src/shared
// как ES-модули в тот же out/, и CommonJS-версия этого файла была бы перезаписана.
// Поэтому renderer получает готовый словарь через IPC (см. preload getI18n).
const ru_json_1 = __importDefault(require("./ru.json"));
const ro_json_1 = __importDefault(require("./ro.json"));
const uk_json_1 = __importDefault(require("./uk.json"));
const pl_json_1 = __importDefault(require("./pl.json"));
exports.SUPPORTED_LOCALES = ['ru', 'ro', 'uk', 'pl'];
exports.DEFAULT_LOCALE = 'ru';
const dictionaries = { ru: ru_json_1.default, ro: ro_json_1.default, uk: uk_json_1.default, pl: pl_json_1.default };
function isLocale(value) {
    return typeof value === 'string' && exports.SUPPORTED_LOCALES.includes(value);
}
function lookupMessage(messages, key) {
    let node = messages;
    for (const part of key.split('.')) {
        if (node === undefined || typeof node === 'string')
            return undefined;
        node = node[part];
    }
    return typeof node === 'string' ? node : undefined;
}
function formatMessage(template, vars) {
    if (!vars)
        return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
}
function translate(locale, key, vars) {
    const template = lookupMessage(dictionaries[locale], key)
        ?? lookupMessage(dictionaries[exports.DEFAULT_LOCALE], key)
        ?? key;
    return formatMessage(template, vars);
}
let currentLocale = exports.DEFAULT_LOCALE;
function getLocale() {
    return currentLocale;
}
function setLocale(locale) {
    currentLocale = locale;
}
// Перевод на текущем языке интерфейса агента
function t(key, vars) {
    return translate(currentLocale, key, vars);
}
function getI18nPayload(locale = currentLocale) {
    return { locale, messages: dictionaries[locale], fallback: dictionaries[exports.DEFAULT_LOCALE] };
}
//# sourceMappingURL=index.js.map