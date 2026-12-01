#!/usr/bin/env node
/* Genera i18n/source.json a partir de setero.html.
   Uso: node tools/extract_i18n.js   (desde la carpeta setero/ o desde cualquier sitio)
   - ui: primeros argumentos literales de t('...') y atributos data-i18n / data-i18n-attr.
   - data: campos de texto de las tablas listadas en I18N_TABLES (dentro de setero.html),
     sacando el literal de cada tabla del código y evaluándolo. */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HTML = path.join(ROOT, 'setero.html');
const OUT = path.join(ROOT, 'i18n', 'source.json');
const src = fs.readFileSync(HTML, 'utf8');

const warnings = [];
const lineOf = i => src.slice(0, i).split('\n').length;
const decode = s => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const evalLit = lit => new Function('"use strict"; return (' + lit + ');')();

/* ---------- ui ---------- */
const ui = {};
const sStart = src.indexOf('<script>'), sEnd = src.lastIndexOf('</script>');
if (sStart < 0 || sEnd < 0) throw new Error('No se encuentra el <script> principal');
const markup = src.slice(0, sStart), code = src.slice(sStart, sEnd);

// t('literal' ...) / t("literal" ...)
const reT = /(?<![\w$.])t\(/g;
let m;
while ((m = reT.exec(code))) {
  const at = m.index, before = code.slice(Math.max(0, at - 9), at);
  if (/function\s*$/.test(before)) continue; // la propia definición
  const rest = code.slice(at + 2);
  const lm = /^\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")\s*[,)]/.exec(rest);
  if (!lm) { warnings.push(`línea ${lineOf(sStart + at)}: t( sin literal: ${code.slice(at, at + 70).replace(/\n/g, ' ')}`); continue; }
  try { const k = evalLit(lm[1]); ui[k] = k; } catch (e) { warnings.push(`línea ${lineOf(sStart + at)}: literal no válido ${lm[1].slice(0, 60)}`); }
}
// data-i18n="..." y data-i18n-attr="attr:texto;attr:texto"
for (const mm of markup.matchAll(/\sdata-i18n="([^"]*)"/g)) { const k = decode(mm[1]); ui[k] = k; }
for (const mm of markup.matchAll(/\sdata-i18n-attr="([^"]*)"/g)) {
  decode(mm[1]).split(';').forEach(p => { const i = p.indexOf(':'); if (i > 0) { const k = p.slice(i + 1); ui[k] = k; } else warnings.push(`data-i18n-attr mal formado: ${mm[1]}`); });
}

/* ---------- data ---------- */
// Lee la definición de I18N_TABLES del propio HTML (única fuente de verdad)
const tStart = code.indexOf('const I18N_TABLES = {');
if (tStart < 0) throw new Error('No se encuentra I18N_TABLES');
const tBody = code.slice(tStart, code.indexOf('\n};', tStart));
const tables = {};
for (const mm of tBody.matchAll(/^\s*(\w+):\s*\{\s*rows:.*?fields:\s*\[([^\]]*)\]/gm)) tables[mm[1]] = { kind: 'rows', fields: evalLit('[' + mm[2] + ']') };
for (const mm of tBody.matchAll(/^\s*(\w+):\s*\{\s*(map|list):/gm)) tables[mm[1]] = { kind: mm[2] };

// Saca el literal completo de `const NAME = ...;` respetando cadenas, comentarios y anidamiento
function sliceLiteral(name) {
  const re = new RegExp('(?:^|\\n)const ' + name + '\\s*=\\s*');
  const mm = re.exec(code); if (!mm) throw new Error('No se encuentra la tabla ' + name);
  let i = mm.index + mm[0].length; const start = i; let depth = 0;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"' || c === '`') { const q = c; for (i++; i < code.length && code[i] !== q; i++) if (code[i] === '\\') i++; continue; }
    if (c === '/' && code[i + 1] === '/') { i = code.indexOf('\n', i); continue; }
    if (c === '/' && code[i + 1] === '*') { i = code.indexOf('*/', i) + 1; continue; }
    if (c === '[' || c === '{' || c === '(') depth++;
    else if (c === ']' || c === '}' || c === ')') { depth--; if (depth === 0) return code.slice(start, i + 1); }
  }
  throw new Error('Tabla sin cerrar: ' + name);
}

const clone = v => JSON.parse(JSON.stringify(v));
const data = {}, counts = {};
for (const name of Object.keys(tables)) {
  const def = tables[name];
  let val;
  try { val = evalLit(sliceLiteral(name)); }
  catch (e) { // tabla que referencia otros identificadores: se evalúa con stubs vacíos
    const lit = sliceLiteral(name);
    const ids = [...new Set((lit.match(/\b[A-Z_][A-Z0-9_]{1,}\b/g) || []))];
    val = new Function(...ids, '"use strict"; return (' + lit + ');')(...ids.map(() => new Proxy({}, { get: () => undefined })));
  }
  const o = data[name] = {};
  if (def.kind === 'map') for (const k in val) o[k] = val[k];
  else if (def.kind === 'list') val.forEach(v => { o[v] = v; });
  else {
    const rows = Array.isArray(val) ? Object.fromEntries(val.map(r => [r.id, r])) : val;
    for (const id in rows) { const e = {}; def.fields.forEach(f => { if (rows[id][f] != null) e[f] = clone(rows[id][f]); }); o[id] = e; }
  }
  counts[name] = Object.keys(o).length;
}

/* ---------- salida ---------- */
const sortDeep = v => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((r, k) => { r[k] = sortDeep(v[k]); return r; }, {}) : v);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(sortDeep({ ui, data }), null, 2) + '\n', 'utf8');

const countStrings = v => (typeof v === 'string' ? 1 : Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.values(v).reduce((a, x) => a + countStrings(x), 0) : 0);
console.log(`Escrito ${path.relative(process.cwd(), OUT) || OUT}`);
console.log(`ui: ${Object.keys(ui).length} claves`);
for (const name of Object.keys(data)) console.log(`data.${name}: ${counts[name]} entradas, ${countStrings(data[name])} textos (${tables[name].kind === 'rows' ? 'campos ' + tables[name].fields.join(', ') : tables[name].kind})`);
if (warnings.length) { console.log(`\nAVISOS (${warnings.length}):`); warnings.forEach(w => console.log('  - ' + w)); process.exitCode = 1; }
else console.log('Sin avisos: todas las llamadas a t( tienen un literal.');
