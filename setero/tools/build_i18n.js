#!/usr/bin/env node
/* Convierte cada i18n/<lang>.json (misma forma que i18n/source.json, con las traducciones)
   en i18n/<lang>.js, el paquete que carga el juego:
     (window.SETERO_I18N = window.SETERO_I18N || {}).<lang> = { ui: {...}, data: {...} };
   Las entradas vacías o que faltan se omiten (el juego usa entonces el castellano).
   Uso: node tools/build_i18n.js [lang ...]   (sin argumentos: todos los .json salvo source.json) */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = path.resolve(__dirname, '..', 'i18n');
const LANGS = ['es', 'ca', 'en', 'eu', 'gl', 'fr', 'it', 'de', 'pl'];
const source = JSON.parse(fs.readFileSync(path.join(DIR, 'source.json'), 'utf8'));

// Deja solo textos no vacíos; quita objetos que se quedan vacíos
function prune(v) {
  if (typeof v === 'string') return v.trim() === '' ? undefined : v;
  if (Array.isArray(v)) { const a = v.filter(x => typeof x === 'string' && x.trim() !== ''); return a.length ? a : undefined; }
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) { const p = prune(v[k]); if (p !== undefined) o[k] = p; }
    return Object.keys(o).length ? o : undefined;
  }
  return undefined;
}
// Avisa de claves que ya no existen en source.json (texto fuente cambiado o borrado)
function stale(tr, src, at, out) {
  if (!tr || typeof tr !== 'object' || Array.isArray(tr)) return out;
  for (const k of Object.keys(tr)) {
    if (!src || !(k in src)) out.push(at + k);
    else if (typeof tr[k] === 'object' && !Array.isArray(tr[k])) stale(tr[k], src[k], at + k + '.', out);
  }
  return out;
}

const args = process.argv.slice(2);
const files = args.length ? args.map(l => l + '.json') : fs.readdirSync(DIR).filter(f => /^[a-z]{2}\.json$/.test(f));
if (!files.length) console.log('No hay ficheros i18n/<lang>.json que convertir.');
for (const f of files) {
  const lang = path.basename(f, '.json');
  if (!LANGS.includes(lang) || lang === 'es') { console.log(`- ${f}: idioma no admitido, se omite`); continue; }
  const tr = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const pack = { ui: prune(tr.ui) || {}, data: prune(tr.data) || {} };
  const old = stale(tr.ui, source.ui, 'ui.', []).concat(stale(tr.data, source.data, 'data.', []));
  const body = `/* Generado por tools/build_i18n.js a partir de i18n/${f}. No editar a mano. */\n` +
    `(window.SETERO_I18N = window.SETERO_I18N || {}).${lang} = ${JSON.stringify(pack, null, 1)};\n`;
  fs.writeFileSync(path.join(DIR, lang + '.js'), body, 'utf8');
  const nUi = Object.keys(pack.ui).length, totalUi = Object.keys(source.ui).length;
  console.log(`- ${lang}.js: ${nUi}/${totalUi} textos de interfaz, tablas: ${Object.keys(pack.data).join(', ') || 'ninguna'}`);
  if (old.length) console.log(`  aviso: ${old.length} claves ya no están en source.json: ${old.slice(0, 8).join(' | ')}${old.length > 8 ? ' …' : ''}`);
}
