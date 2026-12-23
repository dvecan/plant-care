const { Plugin, ItemView, Modal, Notice, Menu, MarkdownRenderer, PluginSettingTab, Setting, setIcon } = require('obsidian');

const VIEW_TYPE = 'plant-care-view';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_SEMANA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const ESTACIONES = [
    { id: 'primavera', nombre: 'Primavera', meses: 'mar – may', defecto: 7 },
    { id: 'verano', nombre: 'Verano', meses: 'jun – ago', defecto: 5 },
    { id: 'otono', nombre: 'Otoño', meses: 'sep – nov', defecto: 10 },
    { id: 'invierno', nombre: 'Invierno', meses: 'dic – feb', defecto: 14 }
];

// Cuidados que se registran aparte del riego. Se guardan en planta.eventos con su tipo.
const CUIDADOS = {
    abono: { nombre: 'Abono', hecho: 'Abonada', icono: 'flask-conical' },
    trasplante: { nombre: 'Trasplante', hecho: 'Trasplantada', icono: 'shovel' },
    poda: { nombre: 'Poda', hecho: 'Podada', icono: 'scissors' },
    tratamiento: { nombre: 'Plaga o tratamiento', hecho: 'Tratada', icono: 'bug' },
    nota: { nombre: 'Nota', hecho: 'Nota', icono: 'pencil' }
};

const CAMPOS = [
    { id: 'luz', nombre: 'Luz', ayuda: 'Ej.: mucha luz, sin sol directo' },
    { id: 'modoRiegoPreferido', nombre: 'Cómo regar', ayuda: 'Ej.: cuando se seque la superficie' },
    { id: 'sustrato', nombre: 'Sustrato', ayuda: 'Ej.: universal con perlita' },
    { id: 'preferenciaHumedad', nombre: 'Humedad', ayuda: 'Ej.: ambiente húmedo' },
    { id: 'senalesFisicasDisponibles', nombre: 'Señales de alarma', ayuda: 'Una por línea', lista: true },
    { id: 'informacionLibre', nombre: 'Notas', ayuda: 'Admite Markdown' }
];

/* ---------- Fechas: siempre 'AAAA-MM-DD' en hora local ---------- */

const aTexto = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const aFecha = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const hoy = () => aTexto(new Date());
const sumar = (s, n) => { const d = aFecha(s); d.setDate(d.getDate() + n); return aTexto(d); };
const distancia = (desde, hasta) => Math.round((aFecha(hasta) - aFecha(desde)) / 864e5);
const diaSemana = (s) => (aFecha(s).getDay() + 6) % 7;

function fechaCorta(s) {
    const d = aFecha(s);
    const anio = Math.abs(distancia(hoy(), s)) > 300 ? ` ${d.getFullYear()}` : '';
    return `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}${anio}`;
}
const fechaLarga = (s) => `${DIAS_SEMANA[diaSemana(s)]}, ${aFecha(s).getDate()} de ${MESES[aFecha(s).getMonth()]}`;

function fechaRelativa(s) {
    const n = distancia(hoy(), s);
    if (n === 0) return 'hoy';
    if (n === 1) return 'mañana';
    if (n === -1) return 'ayer';
    if (n > 1 && n < 7) return `el ${DIAS_SEMANA[diaSemana(s)]}`;
    return `el ${fechaCorta(s)}`;
}

function estacionDe(s) {
    const m = aFecha(s).getMonth();
    if (m >= 2 && m <= 4) return 'primavera';
    if (m >= 5 && m <= 7) return 'verano';
    if (m >= 8 && m <= 10) return 'otono';
    return 'invierno';
}

/* ---------- Lectura del estado de una planta ---------- */

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const sinAcentos = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nuevoId = (suf) => `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${suf}`;

function riegosDe(p) { return p.eventos.filter(e => e.tipo === 'riego').map(e => e.fecha).sort(); }

function frecuencia(p, fecha) {
    const est = ESTACIONES.find(e => e.id === estacionDe(fecha));
    return Math.max(1, parseInt((p.configRiego || {})[est.id], 10) || est.defecto);
}

function estado(p) {
    const riegos = riegosDe(p);
    const ultimo = riegos[riegos.length - 1] || null;
    // Un recordatorio anterior al último riego ya está cumplido: se ignora.
    const proximo = p.eventos
        .filter(e => e.tipo === 'recordatorio' && (!ultimo || e.fecha > ultimo))
        .map(e => e.fecha).sort()[0] || null;
    const faltan = proximo ? distancia(hoy(), proximo) : null;
    let nivel = 0;
    if (proximo && faltan > 0) {
        const total = ultimo ? Math.max(1, distancia(ultimo, proximo)) : frecuencia(p, hoy());
        nivel = Math.min(1, faltan / total);
    }
    return { ultimo, proximo, faltan, nivel, toca: faltan !== null && faltan <= 0 };
}

function textoEstado(p) {
    const e = estado(p);
    if (!e.proximo) return 'Sin fecha de riego';
    if (e.faltan < 0) return `${plural(-e.faltan, 'día', 'días')} de retraso`;
    if (e.faltan === 0) return 'Regar hoy';
    if (e.faltan === 1) return 'Regar mañana';
    return `Regar en ${e.faltan} días`;
}

function abonoPendiente(p) {
    const cada = parseInt(p.abonoCada, 10);
    if (!cada) return null;
    const ultimo = p.eventos.filter(e => e.tipo === 'abono').map(e => e.fecha).sort().pop();
    const proximo = ultimo ? sumar(ultimo, cada) : (p.abonoDesde || hoy());
    // En invierno la mayoría de plantas de interior no crece: el aviso espera a marzo.
    if (estacionDe(proximo) === 'invierno') {
        const d = aFecha(proximo);
        return `${d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear()}-03-01`;
    }
    return proximo;
}
const tocaAbono = (p) => { const f = abonoPendiente(p); return !!f && f <= hoy() && estacionDe(hoy()) !== 'invierno'; };

// "Ficus lyrata (Ficus lira)" se lee mejor en dos líneas.
function nombres(p) {
    const m = (p.nombre || '').match(/^(.*?)\s*\((.+)\)\s*$/);
    const principal = m ? m[1] : (p.nombre || 'Sin nombre');
    const especie = ['', 'variedad', 'indeterminada'].includes((p.especie || '').trim().toLowerCase()) ? '' : p.especie;
    return { principal, secundario: m ? m[2] : especie };
}
const lugares = (p) => (p.ubicacion || '').split(',').map(s => s.trim()).filter(Boolean);
const lugarConcreto = (p) => lugares(p).pop() || '';

/* ---------- Ayudas de interfaz ---------- */

function boton(padre, { texto, icono, cls = '', etiqueta, alPulsar }) {
    const b = padre.createEl('button', { cls: `ptt-btn ${cls}`, attr: { type: 'button' } });
    if (icono) setIcon(b.createSpan({ cls: 'ptt-btn-icono' }), icono);
    if (texto) b.createSpan({ cls: 'ptt-btn-texto', text: texto });
    if (etiqueta) b.setAttribute('aria-label', etiqueta);
    if (alPulsar) b.addEventListener('click', alPulsar);
    return b;
}

function abrirMenu(ancla, opciones) {
    const menu = new Menu();
    opciones.forEach(o => {
        if (!o) { menu.addSeparator(); return; }
        menu.addItem(i => {
            i.setTitle(o.titulo).onClick(o.accion);
            if (o.icono) i.setIcon(o.icono);
            if (o.marcado !== undefined) i.setChecked(o.marcado);
            if (o.peligro && i.setWarning) i.setWarning(true);
        });
    });
    const r = ancla.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom + 4 });
}

function aviso(texto, acciones = []) {
    const f = document.createDocumentFragment();
    const caja = f.createDiv({ cls: 'ptt-aviso' });
    caja.createSpan({ text: texto });
    const n = new Notice(f, acciones.length ? 9000 : 4000);
    if (acciones.length) {
        const fila = caja.createDiv({ cls: 'ptt-aviso-acciones' });
        acciones.forEach(a => fila.createEl('button', { text: a.texto, attr: { type: 'button' } })
            .addEventListener('click', (ev) => { ev.stopPropagation(); n.hide(); a.accion(); }));
    }
}

// Reduce la foto antes de guardarla: una de iPhone pasa de unos 2 MB a unos 200 KB.
async function reducirFoto(archivo) {
    const url = URL.createObjectURL(archivo);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const escalar = async (lado) => {
            const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
            const c = document.createElement('canvas');
            c.width = Math.round(img.naturalWidth * k);
            c.height = Math.round(img.naturalHeight * k);
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
            return { bytes: await blob.arrayBuffer(), previa: c.toDataURL('image/jpeg', 0.82) };
        };
        const grande = await escalar(1400), mini = await escalar(640);
        return { bytes: grande.bytes, mini: mini.bytes, previa: mini.previa };
    } finally {
        URL.revokeObjectURL(url);
    }
}

function elegirFoto(alElegir) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.addEventListener('change', async () => {
        if (!inp.files[0]) return;
        try { alElegir(await reducirFoto(inp.files[0])); }
        catch (e) { aviso('No se ha podido leer esa imagen. Prueba con un JPG o un PNG.'); }
    });
    inp.click();
}

/* ================================================================== */

class PlantCarePlugin extends Plugin {
    async onload() {
        await this.cargar();
        this.registerView(VIEW_TYPE, (leaf) => new PlantCareView(leaf, this));
        this.addRibbonIcon('sprout', 'Plant Care', () => this.abrirVista());
        this.addCommand({ id: 'abrir', name: 'Abrir', callback: () => this.abrirVista() });
        this.addCommand({ id: 'ronda', name: 'Empezar ronda de riego', callback: () => new RondaModal(this).open() });
        this.addCommand({ id: 'nueva', name: 'Añadir planta', callback: () => new EditarModal(this, null).open() });
        this.addSettingTab(new Ajustes(this.app, this));

        this.barra = this.addStatusBarItem();
        this.barra.addClass('mod-clickable');
        this.barra.addEventListener('click', () => this.abrirVista());
        this.pintarBarra();

        // Si Obsidian se queda abierto de un día para otro, "hoy" tiene que cambiar.
        this.diaPintado = hoy();
        this.registerInterval(window.setInterval(() => {
            if (this.diaPintado !== hoy()) { this.diaPintado = hoy(); this.refrescar(); }
        }, 60000));

        this.app.workspace.onLayoutReady(() => {
            const n = this.pendientes().length;
            if (this.datos.ajustes.avisoAlAbrir && n) {
                aviso(`Hoy hay que regar ${plural(n, 'planta', 'plantas')}.`, [{ texto: 'Ver', accion: () => this.abrirVista() }]);
            }
        });
    }

    async cargar() {
        const d = (await this.loadData()) || {};
        this.datos = Object.assign({ plantas: [], recordatoriosLibres: [] }, d);
        this.datos.ajustes = Object.assign({ avisoAlAbrir: true }, d.ajustes);
        this.datos.plantas.forEach(p => { if (!p.eventos) p.eventos = []; });
    }

    // Obsidian avisa cuando data.json cambia fuera (p. ej. iCloud trae un riego del móvil).
    async onExternalSettingsChange() { await this.cargar(); this.refrescar(); }

    async guardar(espera = 0) {
        await this.saveData(this.datos);
        if (espera) window.setTimeout(() => this.refrescar(), espera); else this.refrescar();
    }

    refrescar() {
        this.pintarBarra();
        this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach(l => { if (l.view instanceof PlantCareView) l.view.pintar(); });
    }

    pintarBarra() {
        const n = this.pendientes().length;
        this.barra.setText(n ? `${plural(n, 'planta', 'plantas')} por regar` : '');
        this.barra.toggleClass('ptt-oculto', !n);
    }

    async abrirVista() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
        if (!leaf) {
            leaf = workspace.getLeaf(false);
            await leaf.setViewState({ type: VIEW_TYPE, active: true });
        }
        workspace.revealLeaf(leaf);
    }

    activas() { return this.datos.plantas.filter(p => !p.archivada); }
    porSed(lista) {
        return [...lista].sort((a, b) => {
            const x = estado(a).faltan, y = estado(b).faltan;
            return (x === null ? 1e6 : x) - (y === null ? 1e6 : y);
        });
    }
    pendientes() { return this.porSed(this.activas().filter(p => estado(p).toca)); }

    foto(ruta) {
        if (!ruta) return null;
        if (/^(data:|https?:|app:|blob:)/.test(ruta)) return ruta;
        return this.app.vault.adapter.getResourcePath(`${this.manifest.dir}/${ruta}`);
    }

    async guardarFoto(foto) {
        const { adapter } = this.app.vault;
        const carpeta = `${this.manifest.dir}/fotos`;
        if (!(await adapter.exists(carpeta))) await adapter.mkdir(carpeta);
        const base = `fotos/${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await adapter.writeBinary(`${this.manifest.dir}/${base}.jpg`, foto.bytes);
        await adapter.writeBinary(`${this.manifest.dir}/${base}_min.jpg`, foto.mini);
        return { ruta: `${base}.jpg`, mini: `${base}_min.jpg` };
    }

    // Guarda los eventos actuales y devuelve la función que los restaura.
    instantanea(plantas) {
        const antes = plantas.map(p => [p.id, JSON.stringify(p.eventos)]);
        return async () => {
            antes.forEach(([id, ev]) => { const p = this.datos.plantas.find(x => x.id === id); if (p) p.eventos = JSON.parse(ev); });
            await this.guardar();
        };
    }

    async regar(plantas, { fecha = hoy(), dias = null, espera = 0 } = {}) {
        if (!plantas.length) return;
        const deshacer = this.instantanea(plantas);
        plantas.forEach(p => {
            const ultimo = riegosDe(p).pop();
            if (!p.eventos.some(e => e.tipo === 'riego' && e.fecha === fecha)) p.eventos.push({ id: nuevoId('r'), tipo: 'riego', fecha });
            // Apuntar un riego antiguo no cambia el próximo si después hubo otro.
            if (ultimo && ultimo > fecha) return;
            p.eventos = p.eventos.filter(e => e.tipo !== 'recordatorio');
            p.eventos.push({ id: nuevoId('rec'), tipo: 'recordatorio', fecha: sumar(fecha, dias || frecuencia(p, fecha)) });
        });
        await this.guardar(espera);
        const una = plantas.length === 1 ? plantas[0] : null;
        const acciones = [{ texto: 'Deshacer', accion: deshacer }];
        if (una) acciones.push({ texto: 'Cambiar fecha', accion: () => new FechaModal(this, una).open() });
        const prox = una && estado(una).proximo;
        aviso(una
            ? `${nombres(una).principal}, regada.${prox ? ` Próximo riego ${fechaRelativa(prox)}.` : ''}`
            : `${plantas.length} plantas regadas.`, acciones);
    }

    async moverRiego(plantas, fecha) {
        const deshacer = this.instantanea(plantas);
        plantas.forEach(p => {
            p.eventos = p.eventos.filter(e => e.tipo !== 'recordatorio');
            p.eventos.push({ id: nuevoId('rec'), tipo: 'recordatorio', fecha });
        });
        await this.guardar();
        aviso(`${plantas.length === 1 ? nombres(plantas[0]).principal : `${plantas.length} plantas`}: próximo riego ${fechaRelativa(fecha)}.`,
            [{ texto: 'Deshacer', accion: deshacer }]);
    }

    async registrarCuidado(p, evento) {
        const deshacer = this.instantanea([p]);
        p.eventos.push(Object.assign({ id: nuevoId('c') }, evento));
        await this.guardar();
        aviso(evento.tipo === 'nota' ? 'Nota guardada.' : `${nombres(p).principal}: ${CUIDADOS[evento.tipo].nombre.toLowerCase()} registrado.`,
            [{ texto: 'Deshacer', accion: deshacer }]);
    }

    async borrarEvento(p, id) {
        const deshacer = this.instantanea([p]);
        p.eventos = p.eventos.filter(e => e.id !== id);
        await this.guardar();
        aviso('Registro eliminado.', [{ texto: 'Deshacer', accion: deshacer }]);
    }

    async cambiarRecordatorios(lista, texto) {
        const antes = this.datos.recordatoriosLibres;
        this.datos.recordatoriosLibres = lista;
        await this.guardar();
        aviso(texto, [{ texto: 'Deshacer', accion: async () => { this.datos.recordatoriosLibres = antes; await this.guardar(); } }]);
    }

    opcionesPosponer(plantas) {
        return [[1, 'Mañana'], [2, 'En 2 días'], [3, 'En 3 días'], [7, 'En una semana']].map(([n, titulo]) => ({
            titulo, icono: 'clock', accion: () => this.moverRiego(plantas, sumar(hoy(), n))
        }));
    }
}

/* ================================================================== */

class PlantCareView extends ItemView {
    constructor(leaf, plugin) {
        super(leaf);
        this.plugin = plugin;
        this.pestana = 'hoy';
        this.busqueda = '';
        this.lugar = 'Todas';
        this.orden = 'sed';
        this.irAMes(hoy());
    }
    getViewType() { return VIEW_TYPE; }
    getDisplayText() { return 'Plant Care'; }
    getIcon() { return 'sprout'; }

    async onOpen() {
        this.contentEl.empty();
        this.contentEl.addClass('ptt', 'ptt-vista');
        this.raiz = this.contentEl.createDiv({ cls: 'ptt-raiz' });
        this.pintar();
    }
    async onClose() { this.contentEl.empty(); }

    irAMes(s) { this.dia = s; this.mes = `${s.slice(0, 7)}-01`; }

    pintar() {
        if (!this.raiz) return;
        const scroll = this.contentEl.scrollTop;
        this.raiz.empty();
        this.pintarBarra();
        const cuerpo = this.raiz.createDiv({ cls: `ptt-cuerpo ptt-cuerpo-${this.pestana}` });
        if (this.pestana === 'hoy') this.pintarHoy(cuerpo);
        if (this.pestana === 'plantas') this.pintarPlantas(cuerpo);
        if (this.pestana === 'calendario') this.pintarCalendario(cuerpo);
        this.contentEl.scrollTop = scroll;
    }

    pintarBarra() {
        const barra = this.raiz.createDiv({ cls: 'ptt-barra' });
        const nav = barra.createEl('nav', { cls: 'ptt-pestanas', attr: { 'aria-label': 'Secciones' } });
        [['hoy', 'Hoy'], ['plantas', 'Plantas'], ['calendario', 'Calendario']].forEach(([id, texto]) => {
            const b = nav.createEl('button', { cls: 'ptt-pestana', text: texto, attr: { type: 'button' } });
            if (id === this.pestana) b.setAttribute('aria-current', 'page');
            b.addEventListener('click', () => {
                this.pestana = id;
                this.contentEl.scrollTop = 0;
                this.pintar();
                this.raiz.querySelector('.ptt-pestana[aria-current]').focus({ preventScroll: true });
            });
        });
        const acc = barra.createDiv({ cls: 'ptt-barra-acciones' });
        boton(acc, { texto: 'Ronda de riego', icono: 'droplets', cls: 'ptt-btn-suave ptt-colapsa', etiqueta: 'Ronda de riego', alPulsar: () => new RondaModal(this.plugin).open() });
        const mas = boton(acc, { icono: 'plus', cls: 'ptt-btn-suave ptt-btn-solo', etiqueta: 'Añadir' });
        mas.addEventListener('click', () => abrirMenu(mas, [
            { titulo: 'Añadir planta', icono: 'sprout', accion: () => new EditarModal(this.plugin, null).open() },
            { titulo: 'Añadir recordatorio', icono: 'bell', accion: () => new RecordatorioModal(this.plugin).open() }
        ]));
    }

    titulo(padre, texto, sub) {
        const t = padre.createDiv({ cls: 'ptt-titulo' });
        t.createEl('h1', { text: texto });
        if (sub) t.createEl('p', { text: sub });
        return t;
    }

    /* ----- Hoy ----- */

    pintarHoy(c) {
        const pl = this.plugin;
        const activas = pl.activas();
        const toca = pl.pendientes();
        const fecha = mayuscula(fechaLarga(hoy()));

        if (!activas.length) {
            this.titulo(c, 'Aún no hay plantas', fecha);
            const v = c.createDiv({ cls: 'ptt-vacio' });
            v.createEl('p', { text: 'Añade la primera y Plant Care te dirá cuándo regarla.' });
            boton(v, { texto: 'Añadir planta', cls: 'ptt-btn-agua', alPulsar: () => new EditarModal(pl, null).open() });
            return;
        }

        const cab = c.createDiv({ cls: 'ptt-cabecera' });
        this.titulo(cab, toca.length ? `Hoy hay que regar ${plural(toca.length, 'planta', 'plantas')}` : 'Hoy no hay que regar', fecha);
        if (toca.length > 1) {
            const f = cab.createDiv({ cls: 'ptt-fila' });
            const pos = boton(f, { texto: 'Posponer', cls: 'ptt-btn-suave' });
            pos.addEventListener('click', () => abrirMenu(pos, pl.opcionesPosponer(toca)));
            boton(f, { texto: 'Regar todas', icono: 'droplet', cls: 'ptt-btn-agua', alPulsar: () => pl.regar(toca) });
        }

        const cols = c.createDiv({ cls: 'ptt-hoy' });
        const izq = cols.createDiv({ cls: 'ptt-hoy-principal' });
        const der = cols.createDiv({ cls: 'ptt-hoy-lado' });

        if (toca.length) {
            const g = izq.createDiv({ cls: `ptt-rejilla ptt-rejilla-grande${toca.length === 1 ? ' ptt-rejilla-una' : ''}` });
            toca.forEach(p => this.tarjeta(g, p, true));
        } else {
            const sig = pl.porSed(activas).find(p => estado(p).proximo);
            if (sig) {
                const v = izq.createDiv({ cls: 'ptt-siguiente' });
                this.fotoPlanta(v, sig, 'ptt-siguiente-foto', () => new FichaModal(pl, sig).open());
                const t = v.createDiv();
                t.createEl('p', { cls: 'ptt-nota', text: `La siguiente, ${fechaRelativa(estado(sig).proximo)}` });
                t.createEl('h2', { text: nombres(sig).principal });
                boton(t, { texto: 'Regar ya', cls: 'ptt-btn-suave', alPulsar: () => pl.regar([sig]) });
            }
        }

        const libres = pl.datos.recordatoriosLibres.filter(r => r.fecha <= hoy());
        if (libres.length) {
            const s = this.seccion(izq, 'Recordatorios');
            libres.forEach(r => this.filaRecordatorio(s, r));
        }

        const abonar = activas.filter(tocaAbono);
        if (abonar.length) {
            const s = this.seccion(izq, 'Por abonar');
            abonar.forEach(p => {
                const f = this.filaPlanta(s, p, `Cada ${p.abonoCada} días`);
                boton(f, { texto: 'Abonada', cls: 'ptt-btn-suave', alPulsar: () => pl.registrarCuidado(p, { tipo: 'abono', fecha: hoy() }) });
            });
        }

        const hechas = activas.filter(p => p.eventos.some(e => e.tipo === 'riego' && e.fecha === hoy()));
        if (hechas.length) {
            const s = this.seccion(izq, `Regadas hoy: ${hechas.length}`);
            const t = s.createDiv({ cls: 'ptt-pila-fotos' });
            hechas.forEach(p => this.fotoPlanta(t, p, 'ptt-mini', () => new FichaModal(pl, p).open()));
        }

        this.pintarProximos(der, activas);
    }

    pintarProximos(padre, activas) {
        const s = this.seccion(padre, 'Próximos días');
        const porDia = {};
        const meter = (f, x) => { if (f > hoy() && f <= sumar(hoy(), 14)) (porDia[f] = porDia[f] || []).push(x); };
        activas.forEach(p => { const e = estado(p); if (e.proximo) meter(e.proximo, { planta: p }); });
        this.plugin.datos.recordatoriosLibres.forEach(r => meter(r.fecha, { rec: r }));
        const dias = Object.keys(porDia).sort();
        if (!dias.length) { s.createEl('p', { cls: 'ptt-nota', text: 'Nada previsto en dos semanas.' }); return; }
        const ol = s.createEl('ol', { cls: 'ptt-dias' });
        dias.forEach(f => {
            const li = ol.createEl('li', { cls: 'ptt-dia' });
            const cuando = li.createDiv({ cls: 'ptt-dia-fecha' });
            cuando.createEl('b', { text: String(aFecha(f).getDate()) });
            cuando.createSpan({ text: DIAS_SEMANA[diaSemana(f)].slice(0, 3) });
            const lista = li.createDiv({ cls: 'ptt-dia-lista' });
            porDia[f].forEach(x => {
                const b = lista.createEl('button', { cls: 'ptt-dia-planta', attr: { type: 'button' } });
                if (x.planta) {
                    this.imagen(b.createSpan({ cls: 'ptt-mini' }), x.planta);
                    b.createSpan({ text: nombres(x.planta).principal });
                    b.addEventListener('click', () => new FichaModal(this.plugin, x.planta).open());
                } else {
                    setIcon(b.createSpan({ cls: 'ptt-mini ptt-mini-icono' }), 'bell');
                    b.createSpan({ text: x.rec.texto });
                    b.addEventListener('click', () => new RecordatorioModal(this.plugin, x.rec).open());
                }
            });
        });
    }

    seccion(padre, titulo) {
        const s = padre.createEl('section', { cls: 'ptt-seccion' });
        s.createEl('h2', { text: titulo });
        return s;
    }

    filaPlanta(padre, p, sub) {
        const f = padre.createDiv({ cls: 'ptt-item' });
        this.fotoPlanta(f, p, 'ptt-mini', () => new FichaModal(this.plugin, p).open());
        const t = f.createDiv({ cls: 'ptt-item-texto' });
        t.createEl('b', { text: nombres(p).principal });
        if (sub) t.createSpan({ text: sub });
        return f;
    }

    filaRecordatorio(padre, r) {
        const pl = this.plugin;
        const f = padre.createDiv({ cls: 'ptt-item' });
        setIcon(f.createSpan({ cls: 'ptt-mini ptt-mini-icono' }), 'bell');
        const t = f.createDiv({ cls: 'ptt-item-texto' });
        t.createEl('b', { text: r.texto });
        t.createSpan({ text: mayuscula(fechaRelativa(r.fecha)) });
        boton(f, { icono: 'pencil', cls: 'ptt-btn-suave ptt-btn-solo', etiqueta: `Editar: ${r.texto}`, alPulsar: () => new RecordatorioModal(pl, r).open() });
        boton(f, { texto: 'Hecho', cls: 'ptt-btn-suave', alPulsar: () => pl.cambiarRecordatorios(pl.datos.recordatoriosLibres.filter(x => x.id !== r.id), 'Recordatorio hecho.') });
    }

    /* ----- Piezas compartidas ----- */

    imagen(padre, p) {
        const src = this.plugin.foto(p.fotoMin || p.fotoUrl);
        if (src) padre.createEl('img', { attr: { src, alt: '', decoding: 'async' } });
        else setIcon(padre.createSpan({ cls: 'ptt-sin-foto' }), 'leaf');
    }

    fotoPlanta(padre, p, cls, alPulsar) {
        const b = padre.createEl('button', { cls: `ptt-foto ${cls}`, attr: { type: 'button', 'aria-label': `Abrir ${p.nombre}` } });
        this.imagen(b, p);
        b.addEventListener('click', alPulsar);
        return b;
    }

    tarjeta(padre, p, grande) {
        const pl = this.plugin;
        const e = estado(p);
        const n = nombres(p);
        const t = padre.createEl('article', { cls: `ptt-tarjeta ${e.toca ? 'ptt-con-sed' : ''}` });
        const foto = this.fotoPlanta(t, p, 'ptt-tarjeta-foto', () => new FichaModal(pl, p).open());
        let agua = null;
        if (!p.archivada) {
            const g = foto.createSpan({ cls: 'ptt-nivel' });
            agua = g.createSpan({ cls: 'ptt-nivel-agua' });
            agua.style.height = `${Math.round(e.nivel * 100)}%`;
        }
        const pie = t.createDiv({ cls: 'ptt-tarjeta-pie' });
        const txt = pie.createDiv({ cls: 'ptt-tarjeta-texto' });
        txt.createEl('h3', { text: n.principal, attr: { title: p.nombre } });
        const sub = [lugares(p).length > 1 ? lugarConcreto(p) : '', n.secundario].filter(Boolean).join(' · ');
        if (sub) txt.createEl('p', { cls: 'ptt-tarjeta-sub', text: sub });
        txt.createEl('p', { cls: 'ptt-tarjeta-estado', text: p.archivada ? 'Archivada' : textoEstado(p) });
        if (p.archivada) return t;

        const regar = async (ev) => {
            ev.currentTarget.disabled = true;
            agua.style.height = '100%';
            t.addClass('ptt-regada');
            const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            await pl.regar([p], { espera: quieto ? 0 : 750 });
        };
        if (grande) {
            const f = t.createDiv({ cls: 'ptt-tarjeta-acciones' });
            boton(f, { texto: 'Regar', icono: 'droplet', cls: 'ptt-btn-agua', etiqueta: `Regar ${n.principal}`, alPulsar: regar });
            const pos = boton(f, { icono: 'clock', cls: 'ptt-btn-suave ptt-btn-solo', etiqueta: `Posponer ${n.principal}` });
            pos.addEventListener('click', () => abrirMenu(pos, pl.opcionesPosponer([p])));
        } else {
            boton(pie, { icono: 'droplet', cls: `ptt-btn-solo ${e.toca ? 'ptt-btn-agua' : 'ptt-btn-suave'}`, etiqueta: `Regar ${n.principal}`, alPulsar: regar });
        }
        return t;
    }

    /* ----- Plantas ----- */

    pintarPlantas(c) {
        const pl = this.plugin;
        const activas = pl.activas();
        const archivadas = pl.datos.plantas.filter(p => p.archivada);
        this.titulo(c, plural(activas.length, 'planta', 'plantas'));

        const cuenta = {};
        activas.forEach(p => { const l = lugares(p)[0] || 'Sin lugar'; cuenta[l] = (cuenta[l] || 0) + 1; });
        const chips = [['Todas', activas.length], ...Object.entries(cuenta).sort((a, b) => b[1] - a[1])];
        if (archivadas.length) chips.push(['Archivadas', archivadas.length]);
        if (!chips.some(x => x[0] === this.lugar)) this.lugar = 'Todas';

        const h = c.createDiv({ cls: 'ptt-herramientas' });
        const caja = h.createDiv({ cls: 'ptt-buscar' });
        setIcon(caja.createSpan(), 'search');
        const inp = caja.createEl('input', { attr: { type: 'search', placeholder: 'Buscar planta', 'aria-label': 'Buscar planta' } });
        inp.value = this.busqueda;
        const fil = h.createDiv({ cls: 'ptt-chips', attr: { role: 'group', 'aria-label': 'Filtrar por lugar' } });
        const rejilla = c.createDiv({ cls: 'ptt-rejilla' });

        const botones = chips.map(([l, n]) => {
            const b = fil.createEl('button', { cls: 'ptt-chip', attr: { type: 'button' } });
            b.createSpan({ text: l });
            b.createSpan({ cls: 'ptt-chip-n', text: String(n) });
            b.addEventListener('click', () => { this.lugar = l; listar(); });
            return [l, b];
        });
        const ord = boton(h, { texto: 'Ordenar', icono: 'arrow-up-down', cls: 'ptt-btn-suave ptt-colapsa', etiqueta: 'Ordenar' });
        ord.addEventListener('click', () => abrirMenu(ord, [['sed', 'Por próximo riego'], ['nombre', 'Por nombre'], ['nuevas', 'Las más nuevas']].map(([id, titulo]) => (
            { titulo, marcado: this.orden === id, accion: () => { this.orden = id; listar(); } }))));

        const listar = () => {
            botones.forEach(([l, b]) => b.setAttribute('aria-pressed', String(l === this.lugar)));
            rejilla.empty();
            const q = sinAcentos(this.busqueda.trim());
            let lista = this.lugar === 'Archivadas' ? archivadas
                : activas.filter(p => this.lugar === 'Todas' || (lugares(p)[0] || 'Sin lugar') === this.lugar);
            if (q) lista = lista.filter(p => sinAcentos(`${p.nombre} ${p.especie} ${p.ubicacion}`).includes(q));
            if (this.orden === 'sed') lista = pl.porSed(lista);
            if (this.orden === 'nombre') lista = [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
            if (this.orden === 'nuevas') lista = [...lista].reverse();
            lista.forEach(p => this.tarjeta(rejilla, p, false));
            if (!lista.length) rejilla.createEl('p', { cls: 'ptt-nota ptt-ancho', text: q ? `Ninguna planta coincide con «${this.busqueda.trim()}».` : 'Todavía no hay plantas aquí.' });
        };
        inp.addEventListener('input', () => { this.busqueda = inp.value; listar(); });
        listar();
    }

    /* ----- Calendario ----- */

    pintarCalendario(c) {
        const pl = this.plugin;
        const activas = pl.activas();
        const m = aFecha(this.mes);
        const cab = c.createDiv({ cls: 'ptt-cabecera' });
        this.titulo(cab, `${mayuscula(MESES[m.getMonth()])} ${m.getFullYear()}`);
        const nav = cab.createDiv({ cls: 'ptt-fila' });
        const mover = (n) => { this.mes = aTexto(new Date(m.getFullYear(), m.getMonth() + n, 1)); this.pintar(); };
        boton(nav, { icono: 'chevron-left', cls: 'ptt-btn-suave ptt-btn-solo', etiqueta: 'Mes anterior', alPulsar: () => mover(-1) });
        boton(nav, { texto: 'Hoy', cls: 'ptt-btn-suave', alPulsar: () => { this.irAMes(hoy()); this.pintar(); } });
        boton(nav, { icono: 'chevron-right', cls: 'ptt-btn-suave ptt-btn-solo', etiqueta: 'Mes siguiente', alPulsar: () => mover(1) });

        const regadas = {}, previstas = {}, otros = {};
        const meter = (o, f, x) => (o[f] = o[f] || []).push(x);
        pl.datos.plantas.forEach(p => p.eventos.forEach(e => {
            if (e.tipo === 'riego') meter(regadas, e.fecha, { p, e });
            else if (e.tipo !== 'recordatorio') meter(otros, e.fecha, { p, e });
        }));
        activas.forEach(p => { const e = estado(p); if (e.proximo) meter(previstas, e.proximo, { p }); });
        const libres = {};
        pl.datos.recordatoriosLibres.forEach(r => meter(libres, r.fecha, r));

        const cols = c.createDiv({ cls: 'ptt-cal' });
        const g = cols.createDiv({ cls: 'ptt-mes' });
        DIAS_SEMANA.forEach(d => g.createDiv({ cls: 'ptt-mes-cab', text: d.slice(0, 1).toUpperCase(), attr: { 'aria-hidden': 'true' } }));
        const inicio = sumar(this.mes, -diaSemana(this.mes));
        const diasMes = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
        const celdas = Math.ceil((diaSemana(this.mes) + diasMes) / 7) * 7;
        for (let i = 0; i < celdas; i++) {
            const f = sumar(inicio, i);
            const r = (regadas[f] || []).length, v = (previstas[f] || []).length;
            const extra = (libres[f] || []).length + (otros[f] || []).length;
            const etiqueta = [fechaLarga(f), r && `${plural(r, 'regada', 'regadas')}`, v && `${v} por regar`, extra && plural(extra, 'anotación', 'anotaciones')].filter(Boolean).join(', ');
            const b = g.createEl('button', { cls: 'ptt-celda', attr: { type: 'button', 'aria-label': etiqueta, 'aria-pressed': String(f === this.dia) } });
            if (f.slice(0, 7) !== this.mes.slice(0, 7)) b.addClass('ptt-fuera');
            if (f === hoy()) b.addClass('ptt-es-hoy');
            if (r) {
                const a = b.createSpan({ cls: 'ptt-celda-agua' });
                a.style.height = `${Math.round(12 + 48 * Math.min(1, r / Math.max(1, activas.length)))}%`;
            }
            b.createSpan({ cls: 'ptt-celda-n', text: String(aFecha(f).getDate()) });
            const pie = b.createSpan({ cls: 'ptt-celda-pie' });
            if (r) pie.createSpan({ cls: 'ptt-celda-regadas', text: String(r) });
            if (v) {
                const t = pie.createSpan({ cls: 'ptt-celda-previstas' });
                const caben = v > 3 ? 2 : v;
                previstas[f].slice(0, caben).forEach(x => this.imagen(t.createSpan({ cls: 'ptt-micro' }), x.p));
                t.createSpan({ cls: 'ptt-celda-cuenta', text: v > caben ? `+${v - caben}` : '' });
                t.createSpan({ cls: 'ptt-celda-total', text: v > 1 ? String(v) : '' });
                b.style.setProperty('--ptt-previstas', v);
                b.addClass(f <= hoy() ? 'ptt-atrasada' : 'ptt-prevista');
            }
            if (extra) b.createSpan({ cls: 'ptt-celda-punto' });
            b.addEventListener('click', () => { this.dia = f; this.pintar(); this.raiz.querySelector('.ptt-celda[aria-pressed="true"]')?.focus({ preventScroll: true }); });
        }

        const lado = cols.createDiv({ cls: 'ptt-cal-lado' });
        const f = this.dia;
        lado.createEl('h2', { cls: 'ptt-cal-dia', text: mayuscula(fechaLarga(f)) });
        let algo = false;
        if (previstas[f]) {
            algo = true;
            const s = this.seccion(lado, `Por regar: ${previstas[f].length}`);
            previstas[f].forEach(({ p }) => {
                const fila = this.filaPlanta(s, p, lugarConcreto(p));
                boton(fila, { texto: 'Regar', cls: 'ptt-btn-suave', etiqueta: `Regar ${p.nombre}`, alPulsar: () => pl.regar([p]) });
            });
        }
        if (libres[f]) { algo = true; const s = this.seccion(lado, 'Recordatorios'); libres[f].forEach(r => this.filaRecordatorio(s, r)); }
        if (otros[f]) {
            algo = true;
            const s = this.seccion(lado, 'Cuidados y notas');
            otros[f].forEach(({ p, e }) => this.filaPlanta(s, p, [(CUIDADOS[e.tipo] || CUIDADOS.nota).hecho, e.nota].filter(Boolean).join(': ')));
        }
        if (regadas[f]) {
            algo = true;
            const s = this.seccion(lado, `Regadas: ${regadas[f].length}`);
            regadas[f].forEach(({ p, e }) => {
                const fila = this.filaPlanta(s, p, lugarConcreto(p));
                boton(fila, { icono: 'x', cls: 'ptt-btn-solo ptt-btn-limpio', etiqueta: `Quitar este riego de ${p.nombre}`, alPulsar: () => pl.borrarEvento(p, e.id) });
            });
        }
        if (!algo) lado.createEl('p', { cls: 'ptt-nota', text: f > hoy() ? 'Nada previsto este día.' : 'Nada registrado este día.' });
        const fila = lado.createDiv({ cls: 'ptt-fila' });
        if (f <= hoy()) boton(fila, { texto: 'Apuntar riego', icono: 'droplet', cls: 'ptt-btn-suave', alPulsar: () => new RondaModal(pl, f).open() });
        if (f >= hoy()) boton(fila, { texto: 'Añadir recordatorio', icono: 'bell', cls: 'ptt-btn-suave', alPulsar: () => new RecordatorioModal(pl, null, f).open() });
    }
}

/* ================================================================== */

class ModalBase extends Modal {
    constructor(plugin, cls, titulo) {
        super(plugin.app);
        this.plugin = plugin;
        this.modalEl.addClass('ptt', 'ptt-modal', cls);
        if (titulo) this.titleEl.setText(titulo);
    }
    onClose() { this.contentEl.empty(); }

    campo(padre, etiqueta, { tipo = 'text', valor = '', ayuda = '', sufijo, min } = {}) {
        const l = padre.createEl('label', { cls: 'ptt-campo' });
        l.createSpan({ cls: 'ptt-campo-nombre', text: etiqueta });
        const caja = sufijo ? l.createSpan({ cls: 'ptt-con-sufijo' }) : l;
        const i = tipo === 'area' ? caja.createEl('textarea', { attr: { rows: 2 } }) : caja.createEl('input', { attr: { type: tipo } });
        i.value = valor;
        if (ayuda) i.placeholder = ayuda;
        if (min !== undefined) i.min = min;
        if (tipo === 'number') i.inputMode = 'numeric';
        if (sufijo) caja.createSpan({ text: sufijo });
        if (tipo === 'area') {
            const ajustar = () => { i.style.height = 'auto'; i.style.height = `${i.scrollHeight + 2}px`; };
            i.addEventListener('input', ajustar);
            window.requestAnimationFrame(ajustar);
        }
        return i;
    }

    pie(texto, accion, padre = this.contentEl) {
        const p = padre.createDiv({ cls: 'ptt-modal-pie' });
        boton(p, { texto: 'Cancelar', cls: 'ptt-btn-suave', alPulsar: () => this.close() });
        const b = boton(p, { texto, cls: 'ptt-btn-agua' });
        b.addEventListener('click', async () => {
            if (b.disabled) return;
            b.disabled = true;
            try { await accion(); }
            catch (e) { console.error('Plant Care', e); aviso('No se ha podido guardar. Inténtalo otra vez.'); }
            finally { b.disabled = false; }
        });
        return b;
    }
}

/* ----- Ronda: regar varias de una vez ----- */

class RondaModal extends ModalBase {
    constructor(plugin, fecha = hoy()) {
        super(plugin, 'ptt-ronda', fecha === hoy() ? 'Ronda de riego' : `Riego del ${fechaCorta(fecha)}`);
        this.fecha = fecha;
    }
    onOpen() {
        const pl = this.plugin;
        const lista = pl.porSed(pl.activas()).filter(p => !p.eventos.some(e => e.tipo === 'riego' && e.fecha === this.fecha));
        const sel = new Set(this.fecha === hoy() ? lista.filter(p => estado(p).toca) : []);
        const c = this.contentEl;
        c.createEl('p', { cls: 'ptt-nota', text: 'Marca las plantas que has regado.' });
        const atajos = c.createDiv({ cls: 'ptt-chips' });
        const g = c.createDiv({ cls: 'ptt-ronda-rejilla' });
        const items = lista.map(p => {
            const b = g.createEl('button', { cls: 'ptt-ronda-planta', attr: { type: 'button' } });
            const foto = b.createSpan({ cls: 'ptt-foto' });
            PlantCareView.prototype.imagen.call({ plugin: pl }, foto, p);
            setIcon(foto.createSpan({ cls: 'ptt-ronda-marca' }), 'droplet');
            b.createEl('b', { text: nombres(p).principal });
            b.createSpan({ cls: estado(p).toca ? 'ptt-sed' : '', text: textoEstado(p) });
            b.addEventListener('click', () => { if (sel.has(p)) sel.delete(p); else sel.add(p); pintar(); });
            return [p, b];
        });
        if (!lista.length) g.createEl('p', { cls: 'ptt-nota ptt-ancho', text: 'Ya están todas regadas.' });
        const grupos = [['Todas', () => true], ['Ninguna', null], ['Regar esta semana', p => { const n = estado(p).faltan; return n !== null && n <= 7; }],
            ...[...new Set(lista.map(p => lugares(p)[0]).filter(Boolean))].map(l => [l, p => lugares(p)[0] === l])];
        grupos.forEach(([texto, filtro]) => atajos.createEl('button', { cls: 'ptt-chip', text: texto, attr: { type: 'button' } })
            .addEventListener('click', () => { sel.clear(); if (filtro) lista.filter(filtro).forEach(p => sel.add(p)); pintar(); }));
        const ok = this.pie('Regar', async () => { const plantas = [...sel]; this.close(); await pl.regar(plantas, { fecha: this.fecha }); });
        const pintar = () => {
            items.forEach(([p, b]) => b.setAttribute('aria-pressed', String(sel.has(p))));
            ok.disabled = !sel.size;
            ok.querySelector('.ptt-btn-texto').setText(sel.size ? `Regar ${plural(sel.size, 'planta', 'plantas')}` : 'Regar');
        };
        pintar();
    }
}

/* ----- Cambiar el próximo riego o apuntar uno pasado ----- */

class FechaModal extends ModalBase {
    constructor(plugin, planta, alCerrar) {
        super(plugin, 'ptt-corto', 'Próximo riego');
        this.planta = planta;
        this.alCerrar = alCerrar;
    }
    onOpen() {
        const e = estado(this.planta);
        const i = this.campo(this.contentEl, nombres(this.planta).principal, { tipo: 'date', valor: e.proximo && e.proximo >= hoy() ? e.proximo : sumar(hoy(), 1), min: hoy() });
        this.pie('Guardar', async () => {
            if (!i.value || i.value < hoy()) { aviso('Elige hoy o una fecha posterior.'); return; }
            this.close();
            await this.plugin.moverRiego([this.planta], i.value);
            if (this.alCerrar) this.alCerrar();
        });
    }
}

class RegistrarModal extends ModalBase {
    constructor(plugin, planta, tipo, alCerrar) {
        super(plugin, 'ptt-corto', 'Registrar cuidado');
        this.planta = planta; this.tipo = tipo; this.alCerrar = alCerrar;
    }
    onOpen() {
        const c = this.contentEl;
        const tipos = c.createDiv({ cls: 'ptt-chips', attr: { role: 'group', 'aria-label': 'Tipo de cuidado' } });
        const todos = Object.assign({ riego: { nombre: 'Riego', icono: 'droplet' } }, CUIDADOS);
        const bs = Object.entries(todos).map(([id, t]) => {
            const b = tipos.createEl('button', { cls: 'ptt-chip', attr: { type: 'button' } });
            setIcon(b.createSpan({ cls: 'ptt-btn-icono' }), t.icono);
            b.createSpan({ text: t.nombre });
            b.addEventListener('click', () => { this.tipo = id; pintar(); });
            return [id, b];
        });
        const fecha = this.campo(c, 'Fecha', { tipo: 'date', valor: hoy() });
        fecha.max = hoy();
        const extra = c.createDiv({ cls: 'ptt-extra' });
        const nota = this.campo(extra, 'Nota', { tipo: 'area', ayuda: 'Opcional' });
        let foto = null;
        const cajaFoto = extra.createDiv({ cls: 'ptt-adjunto' });
        const previa = cajaFoto.createEl('img', { attr: { alt: 'Foto elegida', hidden: 'true' } });
        boton(cajaFoto, { texto: 'Añadir foto', icono: 'camera', cls: 'ptt-btn-suave', alPulsar: () => elegirFoto(f => { foto = f; previa.src = f.previa; previa.removeAttribute('hidden'); }) });
        const pintar = () => {
            bs.forEach(([id, b]) => b.setAttribute('aria-pressed', String(id === this.tipo)));
            extra.toggleClass('ptt-oculto', this.tipo === 'riego');
        };
        pintar();
        this.pie('Guardar', async () => {
            if (!fecha.value || fecha.value > hoy()) { aviso('La fecha no puede ser posterior a hoy.'); return; }
            if (this.tipo === 'riego') await this.plugin.regar([this.planta], { fecha: fecha.value });
            else {
                if (this.tipo === 'nota' && !nota.value.trim() && !foto) { aviso('Escribe una nota o añade una foto.'); return; }
                const ev = { tipo: this.tipo, fecha: fecha.value };
                if (nota.value.trim()) ev.nota = nota.value.trim();
                if (foto) ev.foto = (await this.plugin.guardarFoto(foto)).ruta;
                await this.plugin.registrarCuidado(this.planta, ev);
            }
            this.close();
            if (this.alCerrar) this.alCerrar();
        });
    }
}

class RecordatorioModal extends ModalBase {
    constructor(plugin, rec = null, fecha = hoy()) {
        super(plugin, 'ptt-corto', rec ? 'Editar recordatorio' : 'Nuevo recordatorio');
        this.rec = rec; this.fecha = rec ? rec.fecha : fecha;
    }
    onOpen() {
        const pl = this.plugin;
        const t = this.campo(this.contentEl, 'Qué hay que hacer', { valor: this.rec ? this.rec.texto : '', ayuda: 'Ej.: comprar macetas' });
        const f = this.campo(this.contentEl, 'Cuándo', { tipo: 'date', valor: this.fecha });
        this.pie('Guardar', async () => {
            if (!t.value.trim() || !f.value) { aviso('Escribe qué hay que hacer y elige una fecha.'); return; }
            const nuevo = { id: this.rec ? this.rec.id : Date.now().toString(), texto: t.value.trim(), fecha: f.value };
            const resto = pl.datos.recordatoriosLibres.filter(r => r.id !== nuevo.id);
            this.close();
            await pl.cambiarRecordatorios([...resto, nuevo], `Recordatorio guardado para ${fechaRelativa(nuevo.fecha)}.`);
        });
        window.setTimeout(() => t.focus(), 50);
    }
}

class ConfirmarModal extends ModalBase {
    constructor(plugin, { titulo, texto, accion, alConfirmar }) {
        super(plugin, 'ptt-corto', titulo);
        Object.assign(this, { texto, accion, alConfirmar });
    }
    onOpen() {
        this.contentEl.createEl('p', { text: this.texto });
        const b = this.pie(this.accion, async () => { this.close(); await this.alConfirmar(); });
        b.removeClass('ptt-btn-agua');
        b.addClass('ptt-btn-peligro');
    }
}

/* ----- Ficha ----- */

class FichaModal extends ModalBase {
    constructor(plugin, planta) { super(plugin, 'ptt-ficha'); this.planta = planta; }
    onOpen() { this.pintar(); }

    pintar() {
        const pl = this.plugin;
        // Tras una sincronización o un deshacer, el objeto puede ser otro.
        const p = this.planta = pl.datos.plantas.find(x => x.id === this.planta.id) || this.planta;
        const e = estado(p), n = nombres(p);
        const c = this.contentEl;
        const scroll = this.datos ? this.datos.scrollTop : 0;
        c.empty();
        const repintar = () => this.pintar();

        const foto = c.createDiv({ cls: 'ptt-ficha-foto' });
        const src = pl.foto(p.fotoUrl);
        if (src) foto.createEl('img', { attr: { src, alt: p.nombre } });
        else {
            setIcon(foto.createSpan({ cls: 'ptt-sin-foto' }), 'leaf');
            boton(foto, { texto: 'Añadir foto', icono: 'camera', cls: 'ptt-btn-suave', alPulsar: () => elegirFoto(async f => { const g = await pl.guardarFoto(f); p.fotoUrl = g.ruta; p.fotoMin = g.mini; await pl.guardar(); repintar(); }) });
        }

        const d = this.datos = c.createDiv({ cls: 'ptt-ficha-datos' });
        const cab = d.createDiv({ cls: 'ptt-ficha-cab' });
        const t = cab.createDiv();
        t.createEl('h1', { text: n.principal });
        const sub = [n.secundario, lugares(p).join(', ')].filter(Boolean).join(' · ');
        if (sub) t.createEl('p', { text: sub });

        const est = d.createDiv({ cls: `ptt-ficha-estado ${e.toca ? 'ptt-con-sed' : ''}` });
        const g = est.createSpan({ cls: 'ptt-nivel' });
        g.createSpan({ cls: 'ptt-nivel-agua' }).style.height = `${Math.round(e.nivel * 100)}%`;
        const et = est.createDiv();
        et.createEl('b', { text: p.archivada ? 'Archivada' : textoEstado(p) });
        et.createSpan({ text: e.ultimo ? `Último riego ${fechaRelativa(e.ultimo)}` : 'Sin riegos todavía' });

        const acc = d.createDiv({ cls: 'ptt-ficha-acciones' });
        if (p.archivada) {
            boton(acc, { texto: 'Recuperar', cls: 'ptt-btn-agua', alPulsar: async () => { delete p.archivada; await pl.guardar(); repintar(); } });
        } else {
            boton(acc, { texto: 'Regar', icono: 'droplet', cls: 'ptt-btn-agua', alPulsar: async () => { await pl.regar([p]); repintar(); } });
            boton(acc, { texto: 'Cambiar fecha', cls: 'ptt-btn-suave', alPulsar: () => new FechaModal(pl, p, repintar).open() });
            boton(acc, { texto: 'Registrar', cls: 'ptt-btn-suave', alPulsar: () => new RegistrarModal(pl, p, 'abono', repintar).open() });
        }
        const mas = boton(acc, { icono: 'more-horizontal', cls: 'ptt-btn-suave ptt-btn-solo', etiqueta: 'Más opciones' });
        mas.addEventListener('click', () => abrirMenu(mas, [
            { titulo: 'Editar', icono: 'pencil', accion: () => new EditarModal(pl, p, repintar).open() },
            { titulo: 'Duplicar', icono: 'copy', accion: () => this.duplicar() },
            !p.archivada && { titulo: 'Archivar', icono: 'archive', accion: () => this.archivar() },
            null,
            { titulo: 'Eliminar', icono: 'trash-2', peligro: true, accion: () => this.eliminar() }
        ].filter(x => x !== false)));

        const cuidados = d.createEl('section', { cls: 'ptt-seccion' });
        const ch = cuidados.createDiv({ cls: 'ptt-seccion-cab' });
        ch.createEl('h2', { text: 'Cuidados' });
        boton(ch, { texto: 'Editar', cls: 'ptt-btn-limpio', alPulsar: () => new EditarModal(pl, p, repintar).open() });
        const dl = cuidados.createEl('dl', { cls: 'ptt-cuidados' });
        const vacios = [];
        CAMPOS.forEach(k => {
            const v = k.lista ? (p[k.id] || []).filter(Boolean).join('\n') : (p[k.id] || '');
            if (!v.trim()) { vacios.push(k.nombre.toLowerCase()); return; }
            const f = dl.createDiv();
            f.createEl('dt', { text: k.nombre });
            const dd = f.createEl('dd');
            if (k.lista) v.split('\n').filter(x => x.trim()).forEach(x => dd.createEl('p', { text: mayuscula(x.trim()) }));
            else MarkdownRenderer.render(pl.app, v, dd, '', pl);
        });
        if (p.abonoCada) {
            const f = dl.createDiv();
            f.createEl('dt', { text: 'Abono' });
            f.createEl('dd', { text: `Cada ${p.abonoCada} días. Próximo ${fechaRelativa(abonoPendiente(p))}.` });
        } else vacios.push('abono');
        if (vacios.length) cuidados.createEl('p', { cls: 'ptt-nota', text: `Sin rellenar: ${vacios.join(', ')}.` });

        const fr = d.createEl('section', { cls: 'ptt-seccion' });
        fr.createEl('h2', { text: 'Días entre riegos' });
        const fg = fr.createDiv({ cls: 'ptt-estaciones' });
        ESTACIONES.forEach(x => {
            const k = fg.createDiv({ cls: x.id === estacionDe(hoy()) ? 'ptt-actual' : '' });
            k.createEl('b', { text: String((p.configRiego || {})[x.id] || x.defecto) });
            k.createSpan({ text: x.nombre });
        });

        this.historial(d, p, repintar);
        d.scrollTop = scroll;
    }

    historial(d, p, repintar) {
        const pl = this.plugin;
        const r = riegosDe(p);
        const s = d.createEl('section', { cls: 'ptt-seccion' });
        s.createEl('h2', { text: 'Historial' });
        if (r.length > 1) {
            const media = Math.round(distancia(r[0], r[r.length - 1]) / (r.length - 1));
            s.createEl('p', { cls: 'ptt-nota', text: `${r.length} riegos desde el ${fechaCorta(r[0])}, uno cada ${plural(media, 'día', 'días')} de media.` });
            // Una línea de seis meses con una marca por riego: se ven de un vistazo los huecos.
            const ini = aTexto(new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1));
            const total = distancia(ini, hoy()) || 1;
            const l = s.createDiv({ cls: 'ptt-ritmo', attr: { 'aria-hidden': 'true' } });
            for (let i = 0; i < 6; i++) {
                const f = aTexto(new Date(aFecha(ini).getFullYear(), aFecha(ini).getMonth() + i, 1));
                const x = distancia(ini, f) / total * 100;
                if (x > 94) continue;
                l.createSpan({ cls: 'ptt-ritmo-mes', text: MESES[aFecha(f).getMonth()].slice(0, 3) }).style.left = `${x}%`;
            }
            r.filter(f => f >= ini).forEach(f => { l.createSpan({ cls: 'ptt-ritmo-riego' }).style.left = `${distancia(ini, f) / total * 100}%`; });
        }
        const evs = p.eventos.filter(e => e.tipo !== 'recordatorio').sort((a, b) => b.fecha.localeCompare(a.fecha));
        if (!evs.length) { s.createEl('p', { cls: 'ptt-nota', text: 'Aquí verás los riegos y cuidados que registres.' }); return; }
        const ul = s.createEl('ul', { cls: 'ptt-registro' });
        const pintar = (lista) => lista.forEach(e => {
            const t = e.tipo === 'riego' ? { hecho: 'Regada', icono: 'droplet' } : (CUIDADOS[e.tipo] || CUIDADOS.nota);
            const li = ul.createEl('li');
            setIcon(li.createSpan({ cls: `ptt-registro-icono ${e.tipo === 'riego' ? 'ptt-agua' : ''}` }), t.icono);
            const tx = li.createDiv();
            tx.createEl('b', { text: t.hecho });
            if (e.nota) tx.createEl('p', { text: e.nota });
            if (e.foto) tx.createEl('img', { attr: { src: pl.foto(e.foto), alt: `Foto del ${fechaCorta(e.fecha)}`, loading: 'lazy' } });
            li.createEl('time', { text: fechaCorta(e.fecha), attr: { datetime: e.fecha } });
            boton(li, { icono: 'x', cls: 'ptt-btn-limpio ptt-btn-solo', etiqueta: `Eliminar: ${t.hecho}, ${fechaCorta(e.fecha)}`, alPulsar: async () => { await pl.borrarEvento(p, e.id); repintar(); } });
        });
        pintar(evs.slice(0, 5));
        if (evs.length > 5) {
            const b = boton(s, { texto: `Ver los ${evs.length}`, cls: 'ptt-btn-limpio' });
            b.addEventListener('click', () => { b.remove(); pintar(evs.slice(5)); });
        }
    }

    async duplicar() {
        const pl = this.plugin;
        const copia = JSON.parse(JSON.stringify(this.planta));
        copia.id = Date.now().toString();
        copia.nombre = `Copia de ${copia.nombre}`;
        copia.eventos = [{ id: nuevoId('rec'), tipo: 'recordatorio', fecha: hoy() }];
        pl.datos.plantas.push(copia);
        await pl.guardar();
        this.close();
        new EditarModal(pl, copia).open();
    }

    async archivar() {
        const p = this.planta, pl = this.plugin;
        p.archivada = true;
        await pl.guardar();
        this.close();
        aviso(`${nombres(p).principal}, archivada. Conserva su historial.`, [{ texto: 'Deshacer', accion: async () => {
            const x = pl.datos.plantas.find(y => y.id === p.id);
            if (x) { delete x.archivada; await pl.guardar(); }
        } }]);
    }

    eliminar() {
        const p = this.planta, pl = this.plugin;
        new ConfirmarModal(pl, {
            titulo: `Eliminar ${nombres(p).principal}`,
            texto: 'Se borrará con todo su historial y no se puede recuperar. Si solo quieres dejar de verla, archívala.',
            accion: 'Eliminar',
            alConfirmar: async () => { pl.datos.plantas = pl.datos.plantas.filter(x => x.id !== p.id); await pl.guardar(); this.close(); }
        }).open();
    }
}

/* ----- Alta y edición: el mismo formulario ----- */

class EditarModal extends ModalBase {
    constructor(plugin, planta, alCerrar) {
        super(plugin, 'ptt-editar', planta ? 'Editar planta' : 'Nueva planta');
        this.planta = planta; this.alCerrar = alCerrar;
    }
    onOpen() {
        const pl = this.plugin, p = this.planta || {};
        const c = this.contentEl.createDiv({ cls: 'ptt-form' });
        let foto = null;

        const cajaFoto = c.createDiv({ cls: 'ptt-form-foto' });
        const marco = cajaFoto.createDiv({ cls: 'ptt-foto' });
        const pintarFoto = (src) => { marco.empty(); if (src) marco.createEl('img', { attr: { src, alt: '' } }); else setIcon(marco.createSpan({ cls: 'ptt-sin-foto' }), 'leaf'); };
        pintarFoto(pl.foto(p.fotoUrl));
        boton(cajaFoto, { texto: p.fotoUrl ? 'Cambiar foto' : 'Añadir foto', icono: 'camera', cls: 'ptt-btn-suave', alPulsar: () => elegirFoto(f => { foto = f; pintarFoto(f.previa); }) });

        const nombre = this.campo(c, 'Nombre', { valor: p.nombre || '', ayuda: 'Ej.: Ficus lyrata (Ficus lira)' });
        const dos = c.createDiv({ cls: 'ptt-dos' });
        const especie = this.campo(dos, 'Especie', { valor: p.especie || '' });
        const lugar = this.campo(dos, 'Lugar', { valor: p.ubicacion || '', ayuda: 'Ej.: Interior, Salón' });
        const dl = c.createEl('datalist', { attr: { id: 'ptt-lugares' } });
        [...new Set(pl.datos.plantas.map(x => x.ubicacion).filter(Boolean))].forEach(l => dl.createEl('option', { attr: { value: l } }));
        lugar.setAttribute('list', 'ptt-lugares');

        c.createEl('h2', { text: 'Días entre riegos' });
        const est = c.createDiv({ cls: 'ptt-cuatro' });
        const freq = ESTACIONES.map(x => [x, this.campo(est, x.nombre, { tipo: 'number', min: 1, valor: String((p.configRiego || {})[x.id] || x.defecto) })]);

        let ultimo = null;
        if (!this.planta) {
            ultimo = this.campo(c, 'Último riego', { tipo: 'date' });
            ultimo.max = hoy();
            c.createEl('p', { cls: 'ptt-nota', text: 'Si no lo sabes, déjalo vacío y tocará regarla hoy.' });
        }

        c.createEl('h2', { text: 'Cuidados' });
        const abono = this.campo(c, 'Abonar cada', { tipo: 'number', min: 1, valor: p.abonoCada ? String(p.abonoCada) : '', ayuda: 'Sin aviso', sufijo: 'días' });
        c.createEl('p', { cls: 'ptt-nota', text: 'El aviso de abono se pausa de diciembre a febrero.' });
        const campos = CAMPOS.map(k => [k, this.campo(c, k.nombre, { tipo: 'area', ayuda: k.ayuda, valor: k.lista ? (p[k.id] || []).join('\n') : (p[k.id] || '') })]);

        this.pie(this.planta ? 'Guardar' : 'Añadir planta', async () => {
            if (!nombre.value.trim()) { aviso('Ponle un nombre a la planta.'); nombre.focus(); return; }
            if (ultimo && ultimo.value > hoy()) { aviso('El último riego no puede ser posterior a hoy.'); return; }
            const destino = this.planta || { id: Date.now().toString(), eventos: [] };
            const nueva = foto ? await pl.guardarFoto(foto) : null;
            destino.nombre = nombre.value.trim();
            destino.especie = especie.value.trim();
            destino.ubicacion = lugar.value.trim();
            if (nueva) { destino.fotoUrl = nueva.ruta; destino.fotoMin = nueva.mini; }
            destino.configRiego = {};
            freq.forEach(([x, i]) => { destino.configRiego[x.id] = Math.max(1, parseInt(i.value, 10) || x.defecto); });
            const cada = parseInt(abono.value, 10);
            if (cada > 0) {
                if (!destino.abonoCada) destino.abonoDesde = sumar(hoy(), cada);
                destino.abonoCada = cada;
            } else { delete destino.abonoCada; delete destino.abonoDesde; }
            campos.forEach(([k, i]) => { destino[k.id] = k.lista ? i.value.split('\n').map(s => s.trim()).filter(Boolean) : i.value.trim(); });
            if (!this.planta) {
                const u = ultimo.value;
                if (u) destino.eventos.push({ id: nuevoId('r'), tipo: 'riego', fecha: u });
                destino.eventos.push({ id: nuevoId('rec'), tipo: 'recordatorio', fecha: u ? sumar(u, frecuencia(destino, u)) : hoy() });
                pl.datos.plantas.push(destino);
            }
            await pl.guardar();
            this.close();
            if (this.alCerrar) this.alCerrar();
            else if (!this.planta) aviso(`${nombres(destino).principal}, añadida.`, [{ texto: 'Ver ficha', accion: () => new FichaModal(pl, destino).open() }]);
        });
    }
}

class Ajustes extends PluginSettingTab {
    constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
    display() {
        this.containerEl.empty();
        new Setting(this.containerEl)
            .setName('Avisar al abrir Obsidian')
            .setDesc('Muestra un aviso si hoy hay que regar alguna planta.')
            .addToggle(t => t.setValue(this.plugin.datos.ajustes.avisoAlAbrir).onChange(async v => {
                this.plugin.datos.ajustes.avisoAlAbrir = v;
                await this.plugin.guardar();
            }));
    }
}

module.exports = PlantCarePlugin;
