# Traducciones de Setero

El texto fuente está en castellano dentro de `setero.html`. Cada idioma es un paquete
`i18n/<lang>.js` que el juego carga con una etiqueta `<script>` (funciona por http y por `file://`).
Idiomas: `ca`, `en`, `eu`, `gl`, `fr`, `it`, `de`, `pl` (el castellano, `es`, no necesita paquete).
Si falta un paquete o un texto, se muestra el castellano.

## Flujo de trabajo

1. **Editar** `setero.html`. Todo texto visible nuevo:
   - en JS, con `t('Texto en castellano')`, siempre con un literal como primer argumento;
     los valores variables van como marcadores: `t('Coche a {m} m', { m: dist })`.
     Singular y plural son dos claves distintas.
   - en el HTML, con `data-i18n="texto"` (contenido) o
     `data-i18n-attr="aria-label:texto;title:texto"` (atributos).
   - en las tablas de datos, en los campos listados en `I18N_TABLES`.
2. **Extraer**: `node tools/extract_i18n.js` → regenera `i18n/source.json` y avisa de
   las llamadas a `t(` que no puede leer (no debería haber ninguna).
3. **Traducir**: copiar `source.json` a `i18n/<lang>.json` y sustituir los valores
   (nunca las claves). Lo que se deje vacío o se borre se verá en castellano.
   - `ui`: clave = texto castellano exacto. Conservar los marcadores `{...}` y el HTML
     (`<b>`, `<kbd>`…).
   - `data`: `SP` (setas: `n`, `alt`, `nota`, `r.s/h/p/c`), `SCEN` (`n`, `lugar`, `desc`),
     `TREES` (`n`, `hint`), `ARB` (`n`, `hoja`, `corteza`, `fruto`, `porte`), `WEATHER` (`n`),
     `ED` (`t`), `PJS` (`d`), `SEASON_N`, `ESTADO_T` y `GNAME` (clave → texto).
     No se traducen ids, nombres científicos, números, rutas ni créditos de fotos.
   - En catalán, si no se da `n` para una seta o un árbol, se usa el nombre catalán que ya
     está en el código (`CA`, `ARB.ca`).
4. **Construir**: `node tools/build_i18n.js` (o `node tools/build_i18n.js fr de`) → genera
   `i18n/<lang>.js` a partir de cada `<lang>.json` y avisa de claves obsoletas.

`en.json` / `en.js` son solo una muestra de 3 textos para probar el selector; se sobrescribirán
con la traducción real.

En la consola del navegador, `__setero.i18nSource()` devuelve el catálogo fuente y
`__setero.setLang('fr')` cambia el idioma.
