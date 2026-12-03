/* Extrae texto de TXT, Markdown, PDF, Word y EPUB, y lo divide en palabras.
   Todo ocurre en el dispositivo: ningún archivo se envía a internet. */
(function () {
  'use strict';

  class ErrorLectura extends Error {}

  // ---------- Texto plano ----------

  function decodificar(buffer) {
    const b = new Uint8Array(buffer);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      return new TextDecoder('windows-1252').decode(b); // TXT antiguos de Windows
    }
  }

  // Un TXT puede traer líneas cortadas a ancho fijo: solo una línea en blanco
  // separa párrafos si el archivo las usa.
  function unirLineas(texto) {
    const t = texto.replace(/\r\n?/g, '\n');
    const lineas = t.split('\n').filter((l) => l.trim());
    const largo = lineas.reduce((s, l) => s + l.length, 0) / (lineas.length || 1);
    if (/\n[ \t]*\n/.test(t) && largo > 40 && largo < 100) {
      return t.split(/\n[ \t]*\n+/).map((p) => p.replace(/\n/g, ' ')).join('\n');
    }
    return t;
  }

  function limpiarMarkdown(t) {
    return t
      .replace(/\r\n?/g, '\n')
      .replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/^[ \t]*(```|~~~).*$/gm, '')
      .replace(/!\[\[[^\]]*\]\]/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t|:\-]*$/gm, '')
      .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, '')
      .replace(/^[ \t]*(?:>[ \t]*)+/gm, '')
      .replace(/^\[![^\]]*\][+-]?[ \t]*/gm, '')
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
      .replace(/^[ \t]*[-*+][ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
      .replace(/(\*\*|__|~~|==)(?=\S)([\s\S]*?\S)\1/g, '$2')
      .replace(/(^|[^\w*])[*_](?=\S)([^*_\n]*\S)[*_](?![\w*])/g, '$1$2')
      .replace(/`([^`\n]*)`/g, '$1')
      .replace(/<\/?[a-zA-Z][^>\n]*>/g, '')
      .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, f) => f.replace(/\|/g, ' '));
  }

  // ---------- ZIP (contenedor de Word y EPUB) ----------

  function abrirZip(buffer) {
    const v = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    let fin = -1;
    for (let i = buffer.byteLength - 22; i >= 0 && i > buffer.byteLength - 65558; i--) {
      if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    }
    if (fin < 0) throw new ErrorLectura('El archivo está dañado o no corresponde a su extensión.');
    const entradas = new Map();
    let p = v.getUint32(fin + 16, true);
    for (let n = v.getUint16(fin + 10, true); n > 0; n--) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const largo = v.getUint16(p + 28, true);
      const nombre = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + largo));
      entradas.set(nombre, {
        metodo: v.getUint16(p + 10, true),
        tam: v.getUint32(p + 20, true),
        inicio: v.getUint32(p + 42, true),
      });
      p += 46 + largo + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return {
      tiene: (n) => entradas.has(n),
      async leer(nombre) {
        const e = entradas.get(nombre);
        if (!e) return null;
        const ini = e.inicio + 30 + v.getUint16(e.inicio + 26, true) + v.getUint16(e.inicio + 28, true);
        const datos = bytes.subarray(ini, ini + e.tam);
        if (e.metodo === 0) return decodificar(datos.slice().buffer);
        if (e.metodo !== 8) throw new ErrorLectura('El archivo usa una compresión que no se puede leer.');
        if (typeof DecompressionStream === 'undefined') {
          throw new ErrorLectura('Actualiza tu navegador para abrir archivos de Word y EPUB.');
        }
        const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return decodificar(await new Response(flujo).arrayBuffer());
      },
    };
  }

  const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
  const porNombre = (raiz, n) => Array.from(raiz.getElementsByTagNameNS('*', n));

  // ---------- Word ----------

  async function leerDocx(buffer) {
    const zip = abrirZip(buffer);
    const fuente = await zip.leer('word/document.xml');
    if (!fuente) throw new ErrorLectura('Este archivo no es un documento de Word válido.');
    const omitir = new Set(['pPr', 'rPr', 'sectPr', 'Fallback', 'del', 'moveFrom', 'instrText']);
    const parrafos = [];
    let actual = '';
    const cerrar = () => { if (actual.trim()) parrafos.push(actual); actual = ''; };
    (function recorrer(nodo) {
      for (const h of nodo.children) {
        const n = h.localName;
        if (omitir.has(n)) continue;
        if (n === 't') actual += h.textContent;
        else if (n === 'tab' || n === 'br' || n === 'cr') actual += ' ';
        else if (n === 'noBreakHyphen') actual += '-';
        else if (n === 'p') { cerrar(); recorrer(h); cerrar(); }
        else recorrer(h);
      }
    })(xml(fuente).documentElement);
    cerrar();
    return { texto: parrafos.join('\n') };
  }

  // ---------- EPUB ----------

  const BLOQUES = new Set(('p div h1 h2 h3 h4 h5 h6 li ul ol dl dt dd blockquote section article aside ' +
    'header footer table tr figure figcaption pre hr').split(' '));
  const OMITIR_HTML = new Set('head script style nav rt rp svg math template'.split(' '));

  function textoDeHtml(fuente) {
    let doc = new DOMParser().parseFromString(fuente, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) {
      // Como HTML, un <title/> o <a/> autocerrado se tragaría lo que sigue.
      const abierto = fuente.replace(/<(title|script|style|a|span|p|div|i|b|em)(\s[^<>]*)?\/>/gi, '<$1$2></$1>');
      doc = new DOMParser().parseFromString(abierto, 'text/html');
    }
    const salida = [];
    let actual = '';
    const cerrar = () => { if (actual.trim()) salida.push(actual.replace(/\s+/g, ' ')); actual = ''; };
    (function recorrer(nodo) {
      for (const h of nodo.childNodes) {
        if (h.nodeType === 3 || h.nodeType === 4) { actual += h.data; continue; }
        if (h.nodeType !== 1) continue;
        const n = h.localName.toLowerCase();
        if (OMITIR_HTML.has(n)) continue;
        if (n === 'br' || n === 'td' || n === 'th') actual += ' ';
        const bloque = BLOQUES.has(n);
        if (bloque) cerrar();
        recorrer(h);
        if (bloque) cerrar();
      }
    })(doc.documentElement);
    cerrar();
    return salida.join('\n');
  }

  function rutaRelativa(base, href) {
    let limpio = href.split('#')[0];
    try { limpio = decodeURIComponent(limpio); } catch { /* se usa tal cual */ }
    const partes = base.split('/').slice(0, -1);
    for (const s of limpio.split('/')) {
      if (s === '..') partes.pop();
      else if (s && s !== '.') partes.push(s);
    }
    return partes.join('/');
  }

  async function leerEpub(buffer) {
    const zip = abrirZip(buffer);
    const cifrado = await zip.leer('META-INF/encryption.xml');
    if (cifrado) {
      const protegido = porNombre(xml(cifrado), 'EncryptionMethod')
        .some((m) => !/obfuscation|RC$/i.test(m.getAttribute('Algorithm') || ''));
      if (protegido) throw new ErrorLectura('Este EPUB tiene protección DRM y no se puede abrir.');
    }
    const contenedor = await zip.leer('META-INF/container.xml');
    const raiz = contenedor && porNombre(xml(contenedor), 'rootfile')[0];
    const rutaOpf = raiz && raiz.getAttribute('full-path');
    const opfTexto = rutaOpf && await zip.leer(rutaOpf);
    if (!opfTexto) throw new ErrorLectura('Este archivo no es un EPUB válido.');
    const opf = xml(opfTexto);
    const items = new Map(porNombre(opf, 'item').map((i) => [i.getAttribute('id'), i]));
    const capitulos = [];
    for (const ref of porNombre(opf, 'itemref')) {
      const item = items.get(ref.getAttribute('idref'));
      if (!item || ref.getAttribute('linear') === 'no') continue;
      if (/\bnav\b/.test(item.getAttribute('properties') || '')) continue;
      const html = await zip.leer(rutaRelativa(rutaOpf, item.getAttribute('href') || ''));
      if (html) capitulos.push(textoDeHtml(html));
    }
    const titulo = porNombre(opf, 'title')[0];
    return { texto: capitulos.join('\n'), titulo: titulo && titulo.textContent.trim() };
  }

  // ---------- PDF ----------

  let pdfjs = null;
  async function cargarPdfjs() {
    if (pdfjs) return pdfjs;
    if (location.protocol === 'file:') {
      throw new ErrorLectura('Para abrir PDF, inicia la aplicación con "Abrir en esta PC.cmd" o desde su enlace web.');
    }
    pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', document.baseURI).href;
    return pdfjs;
  }

  // paginas: [{ alto, lineas: [{ texto, x, y, tam }] }]  (y crece hacia arriba)
  function armarPdf(paginas) {
    const clave = (t) => t.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
    const enMargen = (l, pag) => {
      const i = pag.lineas.indexOf(l);
      return (i < 3 && l.y > pag.alto * 0.85) || (i >= pag.lineas.length - 3 && l.y < pag.alto * 0.15);
    };
    const repetidas = new Map();
    for (const pag of paginas) {
      const vistas = new Set(pag.lineas.filter((l) => enMargen(l, pag)).map((l) => clave(l.texto)));
      for (const k of vistas) repetidas.set(k, (repetidas.get(k) || 0) + 1);
    }
    const minimo = Math.max(3, paginas.length * 0.2);
    const sobra = (l, pag) => enMargen(l, pag) &&
      (/^[\s\-–—]*(?:p[aá]g(?:ina)?\.?\s*)?(?:\d+|[ivxlc]+)(?:\s*(?:de|\/)\s*\d+)?[\s\-–—]*$/i.test(l.texto) ||
        repetidas.get(clave(l.texto)) >= minimo);

    let salida = '';
    let previa = null;
    for (const pag of paginas) {
      const lineas = pag.lineas.filter((l) => !sobra(l, pag));
      const saltos = [];
      for (let i = 1; i < lineas.length; i++) {
        const s = lineas[i - 1].y - lineas[i].y;
        if (s > 1) saltos.push(s);
      }
      saltos.sort((a, b) => a - b);
      const normal = saltos[Math.floor(saltos.length / 2)] || 0;
      lineas.forEach((l, i) => {
        const t = l.texto.trim();
        if (!previa) { salida = t; previa = l; return; }
        const salto = i > 0 ? previa.y - l.y : 0;
        const titulo = Math.abs(l.tam - previa.tam) > 1.5;
        const cierra = /[.!?:…]["»”')\]]*$/.test(previa.texto.trim());
        const sangria = i > 0 && cierra && l.x - previa.x > 6 && salto > 0;
        const vineta = /^[•▪●◦‣]/.test(t) || (cierra && /^(?:\d+(?:\.\d+)*[.)]?|[a-z]\))\s+\p{Lu}/u.test(t));
        if (vineta) salida += '\n' + t;
        else if (/[\p{L}]-$/u.test(salida) && /^\p{Ll}/u.test(t)) salida = salida.slice(0, -1) + t;
        else if ((i > 0 && normal && salto > normal * 1.4) || (titulo && salto > 0) || sangria) salida += '\n' + t;
        else salida += ' ' + t;
        previa = l;
      });
    }
    return salida;
  }

  async function leerPdf(buffer, avance) {
    const lib = await cargarPdfjs();
    const tarea = lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false });
    try {
      const pdf = await tarea.promise;
      const paginas = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const pagina = await pdf.getPage(n);
        const [, y0, , y1] = pagina.view;
        const contenido = await pagina.getTextContent();
        const lineas = [];
        let l = null;
        for (const it of contenido.items) {
          if (it.str === undefined) continue;
          if (it.str) {
            if (!l) l = { texto: '', x: it.transform[4], y: it.transform[5] - y0, tam: 0 };
            l.texto += it.str;
            if (it.str.trim()) l.tam = Math.max(l.tam, it.height);
          }
          if (it.hasEOL && l) { if (l.texto.trim()) lineas.push(l); l = null; }
        }
        if (l && l.texto.trim()) lineas.push(l);
        paginas.push({ alto: y1 - y0, lineas });
        pagina.cleanup();
        if (avance) avance(n, pdf.numPages);
      }
      const texto = armarPdf(paginas);
      if (!/\p{L}{2}/u.test(texto)) {
        throw new ErrorLectura('Este PDF no contiene texto: parece escaneado. Conviértelo con OCR y vuelve a abrirlo.');
      }
      return { texto };
    } catch (e) {
      if (e && e.name === 'PasswordException') throw new ErrorLectura('Este PDF tiene contraseña. Guarda una copia sin ella y ábrela.');
      if (e && e.name === 'InvalidPDFException') throw new ErrorLectura('El PDF está dañado o incompleto.');
      throw e;
    } finally {
      tarea.destroy();
    }
  }

  // ---------- Entrada única ----------

  async function extraer(archivo, avance) {
    const ext = (archivo.name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    const nombre = archivo.name.replace(/\.[^.]+$/, '');
    const buffer = await archivo.arrayBuffer();
    let r;
    let tipo;
    if (ext === 'pdf' || archivo.type === 'application/pdf') { tipo = 'PDF'; r = await leerPdf(buffer, avance); }
    else if (ext === 'docx') { tipo = 'Word'; r = await leerDocx(buffer); }
    else if (ext === 'epub') { tipo = 'EPUB'; r = await leerEpub(buffer); }
    else if (ext === 'md' || ext === 'markdown') { tipo = 'Markdown'; r = { texto: limpiarMarkdown(decodificar(buffer)) }; }
    else if (ext === 'txt' || ext === 'text' || archivo.type === 'text/plain') { tipo = 'TXT'; r = { texto: unirLineas(decodificar(buffer)) }; }
    else if (ext === 'doc') throw new ErrorLectura('El formato .doc es antiguo. Ábrelo en Word y guárdalo como .docx.');
    else throw new ErrorLectura('Ese formato no se puede abrir. Usa TXT, Markdown, PDF, Word (.docx) o EPUB.');
    return { titulo: r.titulo || nombre, tipo, texto: normalizar(r.texto) };
  }

  function normalizar(t) {
    return t
      .replace(/[­​⁠﻿\u0000]/g, '')
      .replace(/[ﬀ-ﬆ]/g, (c) => c.normalize('NFKC'))
      .normalize('NFC')
      .replace(/\r\n?/g, '\n')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n[\n ]*/g, '\n')
      .trim();
  }

  // ---------- Palabras y ritmo ----------

  const COMA = 1;
  const FRASE = 2;
  const PARRAFO = 3;
  const ABREV = /^[("«“¿¡]*(?:sra?|dra?|ing|lic|arq|prof|mtr[oa]|ud|uds|vs|fig|figs|núm|pág|págs|art|cap|vol|ed|aprox|ej|av|mr|mrs|ms|st)\.$/iu;
  const ABREV_INICIAL = /^[("«“]*\p{Lu}\.$/u;

  function finDe(p) {
    if (/[.!?…]["»”’')\]]*$/.test(p)) {
      const soloLetra = /^[("«“¿¡]*\p{L}\.$/u.test(p);
      if (soloLetra ? ABREV_INICIAL.test(p) : ABREV.test(p)) return 0;
      return FRASE;
    }
    return /[,;:—–)]["»”’']*$/.test(p) ? COMA : 0;
  }

  function trozos(p) {
    if (p.length <= 24) return [p];
    const r = [];
    let resto = p;
    while (resto.length > 24) {
      const corte = Math.max(...['/', '-', '_', '.', '—', '&', '='].map((c) => resto.lastIndexOf(c, 19))) + 1;
      const n = corte > 5 ? corte : 18;
      r.push(resto.slice(0, n));
      resto = resto.slice(n);
    }
    r.push(resto);
    return r;
  }

  /* Devuelve las palabras, dónde termina cada frase y el peso acumulado de cada
     palabra. El peso promedio es 1, así que el ritmo con pausas conserva las PPM. */
  function preparar(texto) {
    const palabras = [];
    const fines = [];
    for (const parrafo of texto.split('\n')) {
      const inicio = palabras.length;
      const piezas = parrafo.replace(/([\p{L}\d])([—…])(?=[\p{L}¿¡])/gu, '$1$2 ').split(/\s+/).filter(Boolean);
      for (const pieza of piezas) {
        // Un signo suelto acompaña a la palabra anterior.
        if (!/[\p{L}\p{N}]/u.test(pieza) && palabras.length > inicio) {
          const u = palabras.length - 1;
          palabras[u] += (/^[.,;:!?…)\]»”]/.test(pieza) ? '' : ' ') + pieza.slice(0, 12);
          fines[u] = Math.max(fines[u], finDe(palabras[u]));
          continue;
        }
        for (const t of trozos(pieza)) { palabras.push(t); fines.push(finDe(t)); }
      }
      if (palabras.length > inicio) fines[palabras.length - 1] = PARRAFO;
    }
    const n = palabras.length;
    const acumulado = new Float64Array(n + 1);
    const extra = [0, 0.5, 1.1, 1.5];
    for (let i = 0; i < n; i++) {
      const largo = palabras[i].replace(/[^\p{L}\p{N}]/gu, '').length;
      const digitos = /\d{3,}/.test(palabras[i]) ? 0.4 : 0;
      acumulado[i + 1] = acumulado[i] + 0.85 + Math.max(0, largo - 5) * 0.06 + digitos + extra[fines[i]];
    }
    const media = n ? acumulado[n] / n : 1;
    for (let i = 1; i <= n; i++) acumulado[i] /= media;
    return { palabras, fines, acumulado };
  }

  function grupo(doc, i, max) {
    let f = i + 1;
    while (f < doc.palabras.length && f - i < max && doc.fines[f - 1] < FRASE) f++;
    return f;
  }

  /* Letra de enfoque: un poco a la izquierda del centro, como en el video
     (leemos -> e, muy -> u). */
  function partir(texto) {
    const letras = Array.from(texto);
    const util = letras.map((c, i) => (/[\p{L}\p{N}]/u.test(c) ? i : -1)).filter((i) => i >= 0);
    let k;
    if (!util.length) k = Math.floor(letras.length / 2);
    else if (texto.includes(' ')) {
      const meta = letras.length * 0.42;
      k = util.reduce((a, b) => (Math.abs(b - meta) < Math.abs(a - meta) ? b : a));
    } else {
      const n = util.length;
      k = util[n <= 1 ? 0 : n <= 5 ? 1 : n <= 9 ? 2 : n <= 13 ? 3 : 4];
    }
    return [letras.slice(0, k).join(''), letras[k] || '', letras.slice(k + 1).join('')];
  }

  window.Texto = { extraer, normalizar, unirLineas, preparar, grupo, partir, armarPdf, limpiarMarkdown, ErrorLectura, FRASE };
})();
