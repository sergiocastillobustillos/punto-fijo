(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const T = window.Texto;
  const num = new Intl.NumberFormat('es-MX');
  const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
  const PPM_MIN = 50;
  const PPM_MAX = 1500;
  const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- Ajustes ----------

  const ajustes = {
    ppm: 300, ritmo: 'pausas', grupo: 1, tema: 'auto', letra: 'sans', tam: 64, cuenta: true,
    eInicio: 250, eMeta: 400, ePaso: 25, eCada: 30,
  };
  try { Object.assign(ajustes, JSON.parse(localStorage.getItem('puntofijo') || '{}')); } catch { /* valores iniciales */ }
  function guardarAjustes() {
    try { localStorage.setItem('puntofijo', JSON.stringify(ajustes)); } catch { /* sin almacenamiento */ }
  }

  // ---------- Almacenamiento (IndexedDB; si falla, solo memoria) ----------

  const memoria = { docs: new Map(), textos: new Map(), sesiones: new Map() };
  let persistente = true;
  const bd = new Promise((ok) => {
    try {
      const r = indexedDB.open('puntofijo', 1);
      r.onupgradeneeded = () => ['docs', 'textos', 'sesiones'].forEach((n) => r.result.createObjectStore(n, { keyPath: 'id' }));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { persistente = false; ok(null); };
    } catch { persistente = false; ok(null); }
  });
  async function operar(almacenes, modo, fn) {
    const b = await bd;
    return new Promise((ok, mal) => {
      const t = b.transaction(almacenes, modo);
      const r = fn(t);
      t.oncomplete = () => ok(r && r.result);
      t.onerror = t.onabort = () => mal(t.error);
    });
  }
  const todos = async (n) => ((await bd) ? operar([n], 'readonly', (t) => t.objectStore(n).getAll()) : [...memoria[n].values()]);
  const obtener = async (n, id) => ((await bd) ? operar([n], 'readonly', (t) => t.objectStore(n).get(id)) : memoria[n].get(id));
  async function poner(cambios) {
    const nombres = Object.keys(cambios);
    if (await bd) return operar(nombres, 'readwrite', (t) => { nombres.forEach((n) => t.objectStore(n).put(cambios[n])); });
    nombres.forEach((n) => memoria[n].set(cambios[n].id, cambios[n]));
  }
  async function quitarDoc(id) {
    if (await bd) return operar(['docs', 'textos'], 'readwrite', (t) => { t.objectStore('docs').delete(id); t.objectStore('textos').delete(id); });
    memoria.docs.delete(id); memoria.textos.delete(id);
  }

  // ---------- Mensajes ----------

  let relojMensaje = 0;
  function avisar(texto, deshacer, fijo) {
    const m = $('mensaje');
    m.querySelector('span').textContent = texto;
    const b = m.querySelector('button');
    b.hidden = !deshacer;
    b.onclick = deshacer ? () => { m.hidden = true; deshacer(); } : null;
    m.hidden = false;
    clearTimeout(relojMensaje);
    if (!fijo) relojMensaje = setTimeout(() => { m.hidden = true; }, Math.max(5000, texto.length * 75));
  }

  // ---------- Dibujo de la palabra ----------

  const lienzo = document.createElement('canvas').getContext('2d');
  const FUENTES = { sans: '--f-sans', ancha: '--f-ancha', serif: '--f-serif', mono: '--f-mono' };
  let familia = 'sans-serif';
  const anchos = new Map();

  function dibujar(visor, texto, tam) {
    const [a, b, c] = T.partir(texto);
    const caja = visor.firstElementChild;
    const [ea, eb, ec] = caja.children;
    ea.textContent = a; eb.textContent = b; ec.textContent = c;
    let ancho = anchos.get(visor);
    if (!ancho) { ancho = visor.clientWidth; if (ancho) anchos.set(visor, ancho); }
    if (!ancho) return;
    const med = (s) => lienzo.measureText(s).width / 100;
    const wa = med(a); const wb = med(b); const wc = med(c);
    // En pantallas angostas el foco va a la izquierda para que quepan palabras largas.
    const x = ancho >= 600 ? 0.5 : 0.4;
    visor.style.setProperty('--x', x * 100 + '%');
    const foco = ancho * x;
    const margen = 6;
    // Una palabra larga se reduce para caber sin mover el punto de enfoque.
    const t = Math.min(tam, (foco - margen) / (wa + wb / 2 || 1), (ancho - foco - margen) / (wc + wb / 2 || 1));
    caja.style.fontSize = t + 'px';
    caja.style.transform = `translateX(${foco - (wa + wb / 2) * t}px)`;
  }

  function aplicarAjustes() {
    const raiz = document.documentElement;
    if (ajustes.tema === 'auto') raiz.removeAttribute('data-tema'); else raiz.dataset.tema = ajustes.tema;
    raiz.style.setProperty('--f-lectura', `var(${FUENTES[ajustes.letra] || '--f-sans'})`);
    $('visor').style.setProperty('--alto', Math.round(ajustes.tam * 1.5 + 60) + 'px');
    familia = getComputedStyle($('visor').firstElementChild).fontFamily;
    lienzo.font = `100px ${familia}`;
    if ('fontKerning' in lienzo) lienzo.fontKerning = 'none';
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(raiz).getPropertyValue('--fondo').trim();
    for (const n of ['ritmo', 'grupo', 'tema', 'letra']) {
      const r = document.querySelector(`input[name="${n}"][value="${ajustes[n]}"]`);
      if (r) r.checked = true;
    }
    $('tam').value = ajustes.tam;
    $('cuenta').checked = ajustes.cuenta;
    mostrarPpm();
    redibujar();
  }

  function mostrarPpm() {
    if (document.activeElement !== $('ppm')) $('ppm').value = ajustes.ppm;
    $('ppm-barra').value = ajustes.ppm;
    if (doc) mostrarPosicion();
  }

  function fijarPpm(v) {
    if (!Number.isFinite(v)) { $('ppm').value = ajustes.ppm; return; }
    ajustes.ppm = limitar(Math.round(v), PPM_MIN, PPM_MAX);
    guardarAjustes();
    mostrarPpm();
  }

  // ---------- Biblioteca ----------

  let docs = [];
  let reciente = null; // { meta, palabra }

  const duracion = (min) => {
    if (min < 1) return 'menos de 1 min';
    const m = Math.round(min);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim();
  };
  const porciento = (d) => (d.pos >= d.palabras ? 100 : Math.floor((d.pos / d.palabras) * 100));
  const datosDoc = (d) => {
    const p = porciento(d);
    const resta = p === 100 ? 'Terminado' : `${p} % leído, faltan ${duracion((d.palabras - d.pos) / ajustes.ppm)}`;
    return `${d.tipo} · ${num.format(d.palabras)} palabras · ${resta}`;
  };
  const el = (etiqueta, clase, texto) => {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
  };

  async function pintarBiblioteca() {
    docs = (await todos('docs')).sort((a, b) => b.abierto - a.abierto);
    const lista = $('lista');
    lista.textContent = '';
    for (const d of docs) {
      const li = el('li');
      const abrir = el('button', 'abrir');
      abrir.type = 'button';
      const barra = el('span', 'progreso');
      const i = el('i');
      i.style.width = porciento(d) + '%';
      barra.append(i);
      abrir.append(el('span', 'titulo-doc', d.titulo), el('span', 'datos', datosDoc(d)), barra);
      abrir.onclick = () => abrirDoc(d.id);
      const quitar = el('button', 'icono');
      quitar.type = 'button';
      quitar.setAttribute('aria-label', `Quitar ${d.titulo}`);
      quitar.innerHTML = '<svg><use href="#i-borrar"/></svg>';
      quitar.onclick = () => borrar(d);
      li.append(abrir, quitar);
      lista.append(li);
    }
    $('lista-vacia').hidden = docs.length > 0;

    const ultimo = docs.find((d) => d.pos < d.palabras);
    $('continuar').hidden = !ultimo;
    if (!ultimo) { reciente = null; return; }
    $('cont-titulo').textContent = ultimo.titulo;
    $('cont-datos').textContent = datosDoc(ultimo);
    $('cont-boton').textContent = ultimo.pos ? 'Seguir leyendo' : 'Empezar a leer';
    $('cont-boton').onclick = () => abrirDoc(ultimo.id);
    reciente = { palabra: ultimo.palabra || '' };
    redibujar();
  }

  async function borrar(d) {
    const texto = await obtener('textos', d.id);
    await quitarDoc(d.id);
    await pintarBiblioteca();
    avisar(`Se quitó "${d.titulo}".`, async () => { await poner({ docs: d, textos: texto }); pintarBiblioteca(); });
  }

  async function agregar({ titulo, tipo, texto }) {
    const p = T.preparar(texto);
    if (!p.palabras.length) throw new T.ErrorLectura('No se encontró texto para leer.');
    const ahora = Date.now();
    const meta = { id: nuevoId(), titulo: titulo || 'Sin título', tipo, palabras: p.palabras.length, pos: 0, palabra: p.palabras[0], abierto: ahora };
    await poner({ docs: meta, textos: { id: meta.id, texto } });
    return meta;
  }

  let importando = false;
  async function importar(archivos) {
    if (!archivos.length || importando) return;
    importando = true;
    const errores = [];
    let ultimo = null;
    let hechos = 0;
    for (const a of archivos) {
      avisar(`Abriendo "${a.name}"…`, null, true);
      try {
        const r = await T.extraer(a, (n, total) => avisar(`Abriendo "${a.name}": página ${n} de ${total}`, null, true));
        ultimo = await agregar(r);
        hechos++;
      } catch (e) {
        console.error(e);
        const lleno = e && e.name === 'QuotaExceededError';
        errores.push(`${a.name}: ${e instanceof T.ErrorLectura ? e.message : lleno ? 'no queda espacio en el dispositivo.' : 'no se pudo leer. El archivo puede estar dañado.'}`);
      }
    }
    importando = false;
    $('mensaje').hidden = true;
    if (hechos && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await pintarBiblioteca();
    if (errores.length) avisar(errores.join(' '));
    else if (!persistente) avisar('Este navegador no permite guardar. El documento se perderá al cerrar.');
    if (hechos === 1 && archivos.length === 1) abrirDoc(ultimo.id);
  }

  // ---------- Progreso ----------

  async function pintarProgreso() {
    const s = (await todos('sesiones')).sort((a, b) => b.fecha - a.fecha);
    const ritmo = (x) => Math.round(x.palabras / (x.ms / 60000));
    const suma = (l, k) => l.reduce((t, x) => t + x[k], 0);
    const ult = s.slice(0, 5);
    $('t-ppm').textContent = ult.length ? `${ritmo({ palabras: suma(ult, 'palabras'), ms: suma(ult, 'ms') })} PPM` : '0 PPM';
    $('t-mejor').textContent = `${s.length ? Math.max(...s.map(ritmo)) : 0} PPM`;
    $('t-palabras').textContent = num.format(suma(s, 'palabras'));
    $('t-tiempo').textContent = s.length ? duracion(suma(s, 'ms') / 60000).replace('menos de', '<') : '0 min';
    const fecha = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const lista = $('sesiones');
    lista.textContent = '';
    for (const x of s.slice(0, 50)) {
      const li = el('li');
      const izq = el('div', 'texto-min');
      izq.append(el('p', 'titulo-doc', x.titulo), el('p', 'datos',
        `${fecha.format(x.fecha)} · ${num.format(x.palabras)} palabras en ${duracion(x.ms / 60000)}${x.entreno ? ' · Entrenamiento' : ''}`));
      li.append(izq, el('p', 'sesion-ppm', `${ritmo(x)} PPM`));
      lista.append(li);
    }
    $('sesiones-vacia').hidden = s.length > 0;
  }

  function verSeccion(progreso) {
    $('vista-biblioteca').hidden = progreso;
    $('vista-progreso').hidden = !progreso;
    $('tab-biblioteca').setAttribute('aria-pressed', String(!progreso));
    $('tab-progreso').setAttribute('aria-pressed', String(progreso));
    if (progreso) pintarProgreso(); else pintarBiblioteca();
  }

  // ---------- Lector ----------

  let doc = null;      // { meta, palabras, fines, acumulado }
  let pos = 0;         // primera palabra en pantalla
  let fin = 0;         // primera palabra del siguiente grupo
  let leyendo = false;
  let contando = false;
  let cuentaHecha = false;
  let reloj = 0;
  let limite = 0;      // momento en que cambia la palabra
  let dura = 0;
  let sesion = null;
  let entreno = null;  // { meta, paso, cada, ms }
  let guardado = 0;
  let bloqueo = null;

  async function abrirDoc(id) {
    const [meta, t] = await Promise.all([obtener('docs', id), obtener('textos', id)]);
    if (!meta || !t) { avisar('No se encontró el documento.'); return; }
    doc = { meta, ...T.preparar(t.texto) };
    pos = meta.pos >= doc.palabras.length ? 0 : meta.pos;
    meta.abierto = Date.now();
    sesion = { id: nuevoId(), fecha: Date.now(), titulo: meta.titulo, palabras: 0, ms: 0, entreno: false };
    entreno = null;
    cuentaHecha = false;
    $('lector-titulo').textContent = meta.titulo;
    $('posicion').max = doc.palabras.length - 1;
    $('inicio').hidden = true;
    $('lector').hidden = false;
    anchos.clear();
    if (location.hash !== '#leer') history.pushState(null, '', '#leer');
    mostrarEntreno();
    mostrar();
    guardarPos();
    $('play').focus({ preventScroll: true });
  }

  async function cerrarDoc() {
    if (!doc) return;
    pausar();
    await guardarPos();
    doc = null;
    entreno = null;
    $('lector').hidden = true;
    $('inicio').hidden = false;
    anchos.clear();
    verSeccion(false);
  }

  function guardarPos() {
    if (!doc) return Promise.resolve();
    guardado = performance.now();
    doc.meta.pos = pos;
    doc.meta.palabras = doc.palabras.length;
    doc.meta.palabra = doc.palabras[Math.min(pos, doc.palabras.length - 1)];
    const cambios = { docs: doc.meta };
    if (sesion.palabras >= 20) cambios.sesiones = sesion;
    return poner(cambios).catch((e) => console.error(e));
  }

  function mostrar() {
    const total = doc.palabras.length;
    if (pos >= total) {
      fin = total;
      dibujar($('visor'), 'Fin', ajustes.tam);
    } else {
      fin = T.grupo(doc, pos, Number(ajustes.grupo));
      dibujar($('visor'), doc.palabras.slice(pos, fin).join(' '), ajustes.tam);
    }
    mostrarPosicion();
  }

  function mostrarPosicion() {
    const total = doc.palabras.length;
    const p = Math.min(pos, total);
    $('posicion').value = p;
    $('posicion').setAttribute('aria-valuetext', `Palabra ${p} de ${total}`);
    $('pos-palabras').textContent = `${num.format(Math.min(p + 1, total))} de ${num.format(total)}`;
    const peso = ajustes.ritmo === 'pausas' ? doc.acumulado[total] - doc.acumulado[p] : total - p;
    const seg = Math.round((peso / ajustes.ppm) * 60);
    const mm = Math.floor(seg / 60);
    const h = Math.floor(mm / 60);
    const dos = (x) => String(x).padStart(2, '0');
    $('pos-resta').textContent = `Faltan ${h ? `${h}:${dos(mm % 60)}` : mm}:${dos(seg % 60)}`;
  }

  function duracionGrupo() {
    const peso = ajustes.ritmo === 'pausas' ? doc.acumulado[fin] - doc.acumulado[pos] : fin - pos;
    return (peso * 60000) / ajustes.ppm;
  }

  // Temporizador con hora límite absoluta: los retrasos no se acumulan.
  function programar() {
    clearTimeout(reloj);
    reloj = setTimeout(paso, Math.max(0, limite - performance.now()));
  }

  function paso() {
    if (!leyendo) return;
    const ahora = performance.now();
    if (ahora - limite > 500) limite = ahora; // el equipo se detuvo un momento
    while (ahora >= limite) {
      sesion.palabras += fin - pos;
      sesion.ms += dura;
      if (entreno) avanzarEntreno(dura);
      pos = fin;
      if (pos >= doc.palabras.length) { mostrar(); pausar(); $('aviso').textContent = 'Terminaste el documento.'; return; }
      fin = T.grupo(doc, pos, Number(ajustes.grupo));
      dura = duracionGrupo();
      limite += dura;
    }
    mostrar();
    if (ahora - guardado > 5000) guardarPos();
    programar();
  }

  function arrancar() {
    contando = false;
    $('aviso').textContent = '';
    mostrar();
    dura = duracionGrupo();
    limite = performance.now() + dura;
    guardado = performance.now();
    leyendo = true;
    programar();
  }

  function leer() {
    if (leyendo || contando || !doc) return;
    if (pos >= doc.palabras.length) pos = 0;
    marcarLeyendo(true);
    pedirPantalla();
    if (!ajustes.cuenta || cuentaHecha) { arrancar(); return; }
    contando = true;
    cuentaHecha = true;
    let n = 3;
    const tic = () => {
      if (!contando) return;
      if (n === 0) { arrancar(); return; }
      dibujar($('visor'), String(n--), ajustes.tam);
      tic.reloj = setTimeout(tic, 600);
    };
    $('aviso').textContent = 'Fija la vista en la letra roja';
    tic();
  }

  function pausar() {
    if (contando) { contando = false; cuentaHecha = false; $('aviso').textContent = ''; mostrar(); }
    const estaba = leyendo;
    leyendo = false;
    clearTimeout(reloj);
    marcarLeyendo(false);
    if (bloqueo) { bloqueo.release().catch(() => {}); bloqueo = null; }
    if (estaba) guardarPos();
  }

  const alternar = () => (leyendo || contando ? pausar() : leer());

  function marcarLeyendo(si) {
    $('lector').classList.toggle('leyendo', si);
    $('play-icono').setAttribute('href', si ? '#i-pausa' : '#i-play');
    $('play').setAttribute('aria-label', si ? 'Pausar' : 'Leer');
  }

  async function pedirPantalla() {
    try {
      const b = await navigator.wakeLock.request('screen');
      if (leyendo || contando) bloqueo = b; else b.release();
    } catch { /* la pantalla puede apagarse sola */ }
  }

  function irA(n) {
    if (contando) pausar();
    pos = limitar(n, 0, doc.palabras.length - 1);
    $('aviso').textContent = '';
    mostrar();
    if (leyendo) { dura = duracionGrupo(); limite = performance.now() + dura; programar(); } else guardarPos();
  }

  function inicioFrase(i) {
    while (i > 0 && doc.fines[i - 1] < T.FRASE) i--;
    return i;
  }
  function fraseAnterior() {
    const p = Math.min(pos, doc.palabras.length - 1);
    const i = inicioFrase(p);
    irA(p - i > 2 || i === 0 ? i : inicioFrase(i - 1));
  }
  function fraseSiguiente() {
    let i = pos;
    while (i < doc.palabras.length && doc.fines[i] < T.FRASE) i++;
    if (i + 1 < doc.palabras.length) irA(i + 1);
  }

  // ---------- Entrenamiento ----------

  function avanzarEntreno(ms) {
    entreno.ms += ms;
    if (entreno.ms < entreno.cada * 1000) return;
    entreno.ms = 0;
    if (ajustes.ppm < entreno.meta) {
      fijarPpm(Math.min(entreno.meta, ajustes.ppm + entreno.paso));
      mostrarEntreno();
    }
  }
  function mostrarEntreno() {
    $('abrir-entreno').setAttribute('aria-pressed', String(!!entreno));
    $('aviso').textContent = !entreno ? '' : ajustes.ppm >= entreno.meta
      ? `Llegaste a tu meta de ${entreno.meta} PPM`
      : `Entrenamiento: ${ajustes.ppm} PPM, meta ${entreno.meta}`;
  }

  // ---------- Eventos ----------

  $('elegir').onclick = () => $('archivo').click();
  $('archivo').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; importar(f); };
  $('tab-biblioteca').onclick = () => verSeccion(false);
  $('tab-progreso').onclick = () => verSeccion(true);
  $('salir').onclick = () => history.back();
  window.addEventListener('popstate', () => { if (location.hash !== '#leer') { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); cerrarDoc(); } });

  $('escena').onclick = alternar;
  $('play').onclick = alternar;
  $('frase-antes').onclick = fraseAnterior;
  $('frase-despues').onclick = fraseSiguiente;
  $('diez-antes').onclick = () => irA(pos - 10);
  $('diez-despues').onclick = () => irA(pos + 10);
  $('posicion').oninput = (e) => irA(Number(e.target.value));
  $('ppm-menos').onclick = () => fijarPpm(ajustes.ppm - 25);
  $('ppm-mas').onclick = () => fijarPpm(ajustes.ppm + 25);
  $('ppm-barra').oninput = (e) => fijarPpm(Number(e.target.value));
  $('ppm').onchange = (e) => { fijarPpm(e.target.value === '' ? NaN : Number(e.target.value)); e.target.value = ajustes.ppm; };
  $('ppm').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };

  document.addEventListener('keydown', (e) => {
    if (!doc || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t.id === 'ppm' || (t.type === 'range' && e.key.startsWith('Arrow'))) return;
    const acciones = {
      ' ': () => { if (!e.repeat) alternar(); },
      ArrowLeft: () => (e.shiftKey ? fraseAnterior() : irA(pos - 10)),
      ArrowRight: () => (e.shiftKey ? fraseSiguiente() : irA(pos + 10)),
      ArrowUp: () => fijarPpm(ajustes.ppm + 25),
      ArrowDown: () => fijarPpm(ajustes.ppm - 25),
      Escape: () => history.back(),
    };
    // La barra espaciadora activa el botón enfocado, salvo el de lectura.
    if (e.key === ' ' && t.tagName === 'BUTTON' && t.id !== 'play') return;
    if (acciones[e.key]) { e.preventDefault(); acciones[e.key](); }
  });
  // Evita que el botón de lectura se active otra vez al soltar la barra.
  $('play').addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });

  const abrirAjustes = () => { pausar(); $('d-ajustes').showModal(); };
  $('abrir-ajustes').onclick = abrirAjustes;
  $('abrir-ajustes-inicio').onclick = abrirAjustes;
  $('d-ajustes').addEventListener('input', (e) => {
    const t = e.target;
    if (t.type === 'radio') ajustes[t.name] = t.name === 'grupo' ? Number(t.value) : t.value;
    else if (t.id === 'tam') ajustes.tam = Number(t.value);
    else if (t.id === 'cuenta') ajustes.cuenta = t.checked;
    guardarAjustes();
    aplicarAjustes();
  });

  $('abrir-entreno').onclick = () => {
    pausar();
    $('e-inicio').value = entreno ? ajustes.ppm : ajustes.eInicio;
    $('e-meta').value = ajustes.eMeta;
    $('e-paso').value = ajustes.ePaso;
    $('e-cada').value = ajustes.eCada;
    $('e-error').hidden = true;
    $('e-detener').hidden = !entreno;
    $('d-entreno').showModal();
  };
  $('e-cancelar').onclick = () => $('d-entreno').close();
  $('e-detener').onclick = () => { entreno = null; mostrarEntreno(); $('d-entreno').close(); };
  $('f-entreno').onsubmit = (e) => {
    e.preventDefault();
    const inicio = Number($('e-inicio').value);
    const meta = Number($('e-meta').value);
    if (meta <= inicio) {
      $('e-error').textContent = 'La meta debe ser mayor que la velocidad inicial.';
      $('e-error').hidden = false;
      return;
    }
    Object.assign(ajustes, { eInicio: inicio, eMeta: meta, ePaso: Number($('e-paso').value), eCada: Number($('e-cada').value) });
    entreno = { meta, paso: ajustes.ePaso, cada: ajustes.eCada, ms: 0 };
    fijarPpm(inicio);
    // El entrenamiento se registra como una sesión propia.
    guardarPos();
    sesion = { id: nuevoId(), fecha: Date.now(), titulo: doc.meta.titulo, palabras: 0, ms: 0, entreno: true };
    $('d-entreno').close();
    cuentaHecha = false;
    leer();
    if (!contando) mostrarEntreno(); else $('abrir-entreno').setAttribute('aria-pressed', 'true');
  };

  $('pegar').onclick = () => { $('f-pegar').reset(); $('d-pegar').showModal(); $('p-texto').focus(); };
  $('p-cancelar').onclick = () => $('d-pegar').close();
  $('f-pegar').onsubmit = async (e) => {
    e.preventDefault();
    const texto = T.normalizar(T.unirLineas($('p-texto').value));
    const titulo = $('p-titulo').value.trim() || texto.split(/\s+/).slice(0, 5).join(' ').slice(0, 80);
    try {
      const meta = await agregar({ titulo, tipo: 'Texto pegado', texto });
      $('d-pegar').close();
      abrirDoc(meta.id);
    } catch (err) {
      avisar(err instanceof T.ErrorLectura ? err.message : 'No se pudo guardar el texto.');
    }
  };

  // Arrastrar archivos
  const traeArchivos = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  addEventListener('dragover', (e) => { if (traeArchivos(e)) { e.preventDefault(); $('soltar').hidden = !!doc; } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('soltar').hidden = true; });
  addEventListener('drop', (e) => {
    if (!traeArchivos(e)) return;
    e.preventDefault();
    $('soltar').hidden = true;
    if (!doc) importar([...e.dataTransfer.files]);
  });

  function redibujar() {
    if (doc && !contando) { if (!leyendo) mostrar(); else dibujar($('visor'), doc.palabras.slice(pos, fin).join(' '), ajustes.tam); }
    else if (!doc && reciente) dibujar($('visor-inicio'), reciente.palabra, 52);
  }
  const observador = new ResizeObserver(() => { anchos.clear(); redibujar(); });
  observador.observe($('visor'));
  observador.observe($('visor-inicio'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', aplicarAjustes);
  document.addEventListener('visibilitychange', () => { if (document.hidden && doc) { pausar(); guardarPos(); } });
  addEventListener('pagehide', () => { if (doc) guardarPos(); });

  // ---------- Inicio ----------

  const EJEMPLO = `Este es un texto de ejemplo para que pruebes la lectura centrada.
Al leer una página, tus ojos no se deslizan: saltan de un punto a otro y regresan al inicio de cada línea. Aquí las palabras llegan a ti, siempre al mismo lugar. Mantén la vista en la letra roja y deja que pasen.
Empieza con una velocidad cómoda, por ejemplo 250 o 300 palabras por minuto. Cuando la sientas lenta, súbela un poco. Si pierdes el hilo, retrocede una frase o baja la velocidad.
Ir más rápido tiene un costo: a velocidades altas se comprende y se recuerda menos. Usa un ritmo alto para repasar o explorar un documento, y uno tranquilo para estudiar algo difícil.
Cuando termines, abre tu propio archivo. Punto Fijo recordará en qué palabra te quedaste.`;

  (async function iniciar() {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    aplicarAjustes();
    await bd;
    if (!ajustes.ejemplo) {
      ajustes.ejemplo = true;
      guardarAjustes();
      if (!(await todos('docs')).length) await agregar({ titulo: 'Prueba la lectura centrada', tipo: 'Ejemplo', texto: EJEMPLO });
    }
    await pintarBiblioteca();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo sin conexión:', e));
    }
  })();
})();
