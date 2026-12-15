'use strict';
/* ===== Datos ===== */
const KEY = 'ganadoMacanal_v1';
const LISTAS = {
  origen: ['Comprado', 'Nacido en finca'],
  sexo: ['Macho', 'Hembra'],
  estado: ['Activo', 'Vendido', 'Perdida'],
  catCosto: ['Alimento/Suplementos', 'Sanidad', 'Transporte', 'Mano de obra', 'Otro'],
  catFijo: ['Mantenimiento cercas y potreros', 'Impuesto predial', 'Energia', 'Imprevistos veterinarios', 'Otro'],
  tipoVenta: ['Por kg en pie', 'Precio negociado fijo'],
  tipoSan: ['Vacuna aftosa', 'Otra vacuna', 'Desparasitante', 'Medicamento', 'Otro'],
  metodo: ['Cinta métrica', 'Cinta bovinométrica', 'Báscula']
};
const vacio = () => ({ animales: [], pesajes: [], costos: [], costosFijos: [], ventas: [], sanidad: [],
  config: { precioRef: 9000, ultimaCopia: null, calEnviados: {}, gdpMin: 500 } });
let db;
function cargar() {
  try { db = JSON.parse(localStorage.getItem(KEY)) || vacio(); } catch (e) { db = vacio(); }
  const v = vacio(); for (const k in v) if (!(k in db)) db[k] = v[k];
  for (const k in v.config) if (!(k in db.config)) db.config[k] = v.config[k];
}
function guardar() { localStorage.setItem(KEY, JSON.stringify(db)); }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ===== Utilidades ===== */
const hoy = () => fmtISO(new Date());
function fmtISO(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dias(a, b) { return Math.round((Date.parse(b + 'T12:00') - Date.parse(a + 'T12:00')) / 864e5); }
function sumarDias(iso, n) { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return fmtISO(d); }
function fFecha(iso) { if (!iso) return '-'; const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; }
const $n = v => (v === null || v === undefined || v === '' || isNaN(v)) ? null : Number(v);
function plata(v) { return v === null || v === undefined || isNaN(v) ? 'Sin dato' : '$' + Math.round(v).toLocaleString('es-CO'); }
function num(v, d = 0) { return v === null || v === undefined || isNaN(v) ? 'Sin dato' : Number(v).toLocaleString('es-CO', { maximumFractionDigits: d, minimumFractionDigits: d }); }
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(t) { const e = document.getElementById('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 2500); }
const schaeffer = (pt, l) => (pt && l) ? pt * pt * l / 10838 : null;
function sigId() {
  let max = 0; db.animales.forEach(a => { const m = /^A(\d+)$/.exec(a.id); if (m) max = Math.max(max, +m[1]); });
  return 'A' + String(max + 1).padStart(3, '0');
}
const animal = id => db.animales.find(a => a.id === id);
const activos = () => db.animales.filter(a => a.estado === 'Activo');

/* ===== Cálculos (mismos del Excel) ===== */
function calc(a) {
  const ps = db.pesajes.filter(p => p.id === a.id && p.fecha).sort((x, y) => x.fecha.localeCompare(y.fecha));
  const ult = ps[ps.length - 1];
  const venta = db.ventas.find(v => v.id === a.id);
  const pi = $n(a.pesoIngreso);
  let pr, fechaUlt = ult ? ult.fecha : a.fechaIngreso, estimado = false;
  if (a.estado === 'Vendido') { pr = venta ? $n(venta.pesoFinal) : null; if (venta && venta.fecha) fechaUlt = venta.fecha; }
  else { pr = ult ? $n(ult.peso) : pi; estimado = ult ? ult.metodo === 'Cinta métrica' : !!a.pesoEstimado; }
  const fin = a.estado === 'Vendido' && venta && venta.fecha ? venta.fecha : hoy();
  const diasFinca = a.fechaIngreso ? dias(a.fechaIngreso, fin) : null;
  // GDP: días entre el ingreso y la fecha del último peso (no hasta hoy)
  // Sin peso de ingreso: usa el primer pesaje como base (si hay 2 o más)
  let base = pi, fBase = a.fechaIngreso;
  if (base === null && ps.length >= 2 && a.estado !== 'Vendido') { base = $n(ps[0].peso); fBase = ps[0].fecha; }
  const diasGdp = fBase ? dias(fBase, fechaUlt) : null;
  const gdp = (base !== null && pr !== null && diasGdp > 0) ? (pr - base) / diasGdp * 1000 : null;
  const costosDir = db.costos.filter(c => c.id === a.id).reduce((s, c) => s + ($n(c.valor) || 0), 0);
  const costoTotal = ($n(a.costoIngreso) || 0) + costosDir;
  let valorVenta = null;
  if (venta) valorVenta = venta.tipo === 'Por kg en pie' ? ($n(venta.pesoFinal) || 0) * ($n(venta.precioKg) || 0) : $n(venta.valorFijo);
  const utilidad = a.estado === 'Vendido' ? (valorVenta ?? 0) - costoTotal : a.estado === 'Perdida' ? -costoTotal : null;
  const rentab = utilidad !== null && costoTotal ? utilidad / costoTotal : null;
  const ganado = base !== null && pr !== null ? pr - base : null;
  const costoKgGanado = ganado > 0 ? costosDir / ganado : null;
  const precioMin = pr ? costoTotal / pr : null;
  return { base, ps, ult, venta, pr, fechaUlt, diasFinca, gdp, costosDir, costoTotal, valorVenta, utilidad, rentab, costoKgGanado, precioMin, estimado, ganado };
}

function resumen() {
  const r = { act: 0, vend: 0, perd: 0, utilVend: 0, hundidos: 0, inversion: 0, pesoVivo: 0, fijos: {}, totalFijos: 0 };
  db.animales.forEach(a => {
    const c = calc(a);
    if (a.estado === 'Activo') { r.act++; r.inversion += c.costoTotal; r.pesoVivo += c.pr || 0; }
    if (a.estado === 'Vendido') { r.vend++; r.utilVend += c.utilidad || 0; }
    if (a.estado === 'Perdida') { r.perd++; r.hundidos += c.costoTotal; }
  });
  LISTAS.catFijo.forEach(k => r.fijos[k] = 0);
  db.costosFijos.forEach(f => { r.fijos[f.categoria] = (r.fijos[f.categoria] || 0) + ($n(f.valor) || 0); r.totalFijos += $n(f.valor) || 0; });
  r.neta = r.utilVend - r.hundidos - r.totalFijos;
  r.valorInv = r.pesoVivo * (db.config.precioRef || 0);
  return r;
}

/* ===== Alertas ===== */
function dosisPendientes() {
  // Última aplicación de cada producto por animal que tenga próxima dosis
  const ult = {};
  db.sanidad.forEach(s => {
    const k = s.id + '|' + (s.producto || '').trim().toUpperCase();
    if (!ult[k] || s.fecha > ult[k].fecha) ult[k] = s;
  });
  return Object.values(ult).filter(s => s.proxima && (animal(s.id) || {}).estado === 'Activo');
}
function alertas() {
  const out = [], t = hoy();
  dosisPendientes().forEach(s => {
    const d = dias(t, s.proxima);
    if (d < 0) out.push({ nivel: 'alert', txt: `${s.id}: ${s.producto} vencida hace ${-d} días (${fFecha(s.proxima)})`, id: s.id });
    else if (d <= 7) out.push({ nivel: 'warn', txt: `${s.id}: ${s.producto} vence en ${d} días (${fFecha(s.proxima)})`, id: s.id });
  });
  activos().forEach(a => {
    const c = calc(a);
    const sin = dias(c.ult ? c.ult.fecha : a.fechaIngreso, t);
    if (!c.ult || sin > 30) out.push({ nivel: 'warn', txt: c.ult ? `${a.id}: ${sin} días sin pesaje` : `${a.id}: sin ningún pesaje registrado`, id: a.id });
    if ($n(a.pesoObjetivo) && c.pr && c.pr >= a.pesoObjetivo) out.push({ nivel: 'ok', txt: `${a.id}: llegó al peso objetivo (${num(c.pr)} de ${num(a.pesoObjetivo)} kg)`, id: a.id });
    if (c.gdp !== null && c.ult && c.gdp < db.config.gdpMin) out.push({ nivel: 'alert', txt: `${a.id}: GDP ${num(c.gdp)} g/día, por debajo de ${db.config.gdpMin}`, id: a.id });
  });
  if (db.animales.length) {
    const dc = db.config.ultimaCopia ? dias(db.config.ultimaCopia, t) : null;
    if (dc === null || dc >= 7) out.push({ nivel: 'info', txt: dc === null ? 'Nunca ha hecho copia de seguridad' : `Última copia de seguridad hace ${dc} días`, copia: true });
  }
  return out;
}

/* ===== Recordatorios de calendario ===== */
function recordatorios() {
  const grupos = {};
  dosisPendientes().filter(s => s.proxima >= hoy()).forEach(s => {
    const k = 'D|' + s.proxima + '|' + s.producto.trim().toUpperCase();
    (grupos[k] = grupos[k] || { fecha: s.proxima, titulo: 'Ganado: ' + s.producto, ids: [] }).ids.push(s.id);
  });
  activos().forEach(a => {
    const c = calc(a); let f = sumarDias(c.ult ? c.ult.fecha : a.fechaIngreso, 30);
    if (f < hoy()) return; // ya vencido: se ve como alerta en la app
    const k = 'P|' + f;
    (grupos[k] = grupos[k] || { fecha: f, titulo: 'Ganado: pesaje mensual', ids: [] }).ids.push(a.id);
  });
  return Object.entries(grupos).map(([k, g]) => ({ ...g, key: k + '|' + g.ids.sort().join(',') })).sort((a, b) => a.fecha.localeCompare(b.fecha));
}
function urlCalendario(r) {
  const f = r.fecha.replace(/-/g, ''), f2 = sumarDias(r.fecha, 1).replace(/-/g, '');
  const p = new URLSearchParams({ action: 'TEMPLATE', text: r.titulo + ' (' + r.ids.length + ')', dates: f + '/' + f2, details: 'Animales: ' + r.ids.join(', ') + '\nFinca Tierra Colorada - Macanal' });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

/* ===== Navegación ===== */
let tab = 'inicio';
function ir(t, arg) { tab = t; document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t || (t.startsWith('form') && b.dataset.tab === 'registrar') || (t === 'animal' && b.dataset.tab === 'animales'))); vistas[t](arg); window.scrollTo(0, 0); }
document.querySelectorAll('nav button').forEach(b => b.onclick = () => ir(b.dataset.tab));
const V = h => document.getElementById('view').innerHTML = h;
const opts = (arr, sel) => arr.map(o => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('');
const optAnimales = (lista, sel) => lista.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${a.id}${a.marca && a.marca !== '-' ? ' - ' + esc(a.marca) : ''} (${esc(a.raza || '')})</option>`).join('');
function fd(form) { const o = {}; new FormData(form).forEach((v, k) => o[k] = typeof v === 'string' ? v.trim() : v); return o; }
function row(a, b, cls = '') { return `<div class="row ${cls}"><span>${a}</span><span>${b}</span></div>`; }

const vistas = {
  inicio() {
    const al = alertas(), r = resumen();
    document.getElementById('sub').textContent = fFecha(hoy());
    if (!db.animales.length) {
      return V(`<div class="card"><h2>Bienvenido</h2><p>No hay datos todavía. Importe el Excel oficial del proyecto (Control_Ganado_Engorde_Macanal_FINAL.xlsx) para cargar los animales y registros que ya tiene.</p>
      <button class="btn" onclick="ir('mas')">Ir a importar Excel</button><button class="btn sec" onclick="ir('formAnimal')">O registrar el primer animal</button></div>`);
    }
    V(`<h2>Alertas (${al.length})</h2>` + (al.length ? al.map(x => `<div class="card alert ${x.nivel}" ${x.id ? `onclick="ir('animal','${x.id}')"` : x.copia ? `onclick="ir('mas')"` : ''}>${esc(x.txt)}</div>`).join('') : '<div class="card alert ok">Sin alertas</div>') +
      `<div class="card"><h2>Resumen</h2>
      ${row('Animales activos', r.act)}${row('Vendidos', r.vend)}${row('Pérdidas', r.perd)}
      <h3>Resultado variable (sin costos fijos)</h3>
      ${row('Utilidad en vendidos', plata(r.utilVend))}${row('Costos hundidos en pérdidas', plata(r.hundidos))}${row('Inversión viva en activos', plata(r.inversion))}
      <h3>Costos fijos</h3>${LISTAS.catFijo.map(k => row(k, plata(r.fijos[k]))).join('')}${row('Total costos fijos', plata(r.totalFijos))}
      <h3>Utilidad neta del negocio</h3>${row('Utilidad neta real', '<span class="big">' + plata(r.neta) + '</span>')}
      <h3>Inventario activo</h3>${row('Peso vivo total', num(r.pesoVivo) + ' kg')}${row('Precio ref. $/kg', plata(db.config.precioRef))}${row('Valor estimado', plata(r.valorInv))}
      </div>`);
  },
  animales() {
    const grupos = LISTAS.estado.map(e => [e, db.animales.filter(a => a.estado === e)]);
    V(`<button class="btn" onclick="ir('formAnimal')">+ Animal nuevo</button>` + grupos.map(([e, l]) => l.length ? `<h2>${e} (${l.length})</h2>` + l.map(a => {
      const c = calc(a);
      return `<div class="card" onclick="ir('animal','${a.id}')"><div class="list-item"><b>${a.id} ${a.marca && a.marca !== '-' ? esc(a.marca) : ''}</b><span class="tag ${a.estado}">${a.estado}</span></div>
      <div class="muted">${esc(a.sexo || '')} · ${esc(a.raza || '')} · ${esc(a.proveedor || '')}</div>
      <div>${num(c.pr)} kg${c.estimado ? ' (est.)' : ''} · GDP ${c.gdp === null ? 'Sin dato' : num(c.gdp) + ' g/d'}${a.pesoObjetivo ? ' · Obj. ' + num(a.pesoObjetivo) + ' kg' : ''}</div></div>`;
    }).join('') : '').join(''));
  },
  animal(id) {
    const a = animal(id); if (!a) return ir('animales');
    const c = calc(a);
    const san = db.sanidad.filter(s => s.id === id).sort((x, y) => y.fecha.localeCompare(x.fecha));
    const cos = db.costos.filter(s => s.id === id).sort((x, y) => y.fecha.localeCompare(x.fecha));
    V(`<div class="card"><h2>${a.id} ${a.marca && a.marca !== '-' ? esc(a.marca) : ''} <span class="tag ${a.estado}">${a.estado}</span></h2>
      ${row('Origen', esc(a.origen))}${row('Proveedor / Madre', esc(a.proveedor))}${row('Sexo / Raza', esc(a.sexo) + ' / ' + esc(a.raza))}
      ${row('Fecha ingreso', fFecha(a.fechaIngreso))}${row('Peso ingreso', a.pesoIngreso ? num(a.pesoIngreso) + ' kg' : 'Sin dato', a.pesoEstimado ? 'est' : '')}${row('Costo/valor ingreso', plata($n(a.costoIngreso)))}
      ${a.edad ? row('Edad al ingreso', esc(a.edad)) : ''}${row('Peso objetivo venta', a.pesoObjetivo ? num(a.pesoObjetivo) + ' kg' : 'Sin definir')}
      <h3>Indicadores</h3>
      ${row('Peso más reciente', c.pr === null ? 'Sin dato' : num(c.pr, 1) + ' kg' + (c.estimado ? ' (estimado)' : ''), c.estimado ? 'est' : '')}${row('Fecha último peso', fFecha(c.fechaUlt))}
      ${row('Días en finca', num(c.diasFinca))}${row('Kg ganados', c.ganado === null ? 'Sin dato' : num(c.ganado, 1))}${row('GDP (g/día)', c.base !== null ? num(c.gdp) + (a.pesoIngreso ? '' : ' (desde 1er pesaje)') : 'Sin peso inicial')}
      ${row('Costos directos posteriores', plata(c.costosDir))}${row('Costo total acumulado', plata(c.costoTotal))}
      ${row('Costo por kg ganado (sin compra)', plata(c.costoKgGanado))}${row('Precio mínimo venta hoy ($/kg)', plata(c.precioMin))}
      ${a.estado !== 'Activo' ? row('Valor de venta', plata(c.valorVenta)) + row('Utilidad', plata(c.utilidad)) + row('Rentabilidad', c.rentab === null ? 'Sin dato' : num(c.rentab * 100, 1) + ' %') : ''}
      <button class="btn sec" onclick="ir('formAnimal','${a.id}')">Editar datos del animal</button>
      ${a.estado === 'Activo' ? `<div class="grid2"><button class="btn" onclick="ir('formPesaje','${a.id}')">Pesaje</button><button class="btn" onclick="ir('formSanidad','${a.id}')">Sanidad</button><button class="btn" onclick="ir('formCosto','${a.id}')">Gasto</button><button class="btn" onclick="ir('formVenta','${a.id}')">Venta</button></div>` : ''}
      </div>
      <div class="card"><h3>Pesajes (${c.ps.length})</h3>${c.ps.slice().reverse().map(p => `<div class="row"><span>${fFecha(p.fecha)} · ${esc(p.metodo || '')}${p.pt ? ` <span class="muted">(PT ${p.pt}, L ${p.largo} cm)</span>` : ''}${p.obs ? '<br><span class="muted">' + esc(p.obs) + '</span>' : ''}</span><span>${num(p.peso, 1)} kg <button class="x" onclick="borrar('pesajes','${p.uid}','${id}')">×</button></span></div>`).join('') || '<div class="muted">Sin pesajes</div>'}</div>
      <div class="card"><h3>Sanidad (${san.length})</h3>${san.map(s => `<div class="row"><span>${fFecha(s.fecha)} · ${esc(s.tipo)}: ${esc(s.producto)} ${esc(s.dosis || '')}${s.proxima ? '<br><span class="muted">Próxima: ' + fFecha(s.proxima) + '</span>' : ''}${s.obs ? '<br><span class="muted">' + esc(s.obs) + '</span>' : ''}</span><span><button class="x" onclick="borrar('sanidad','${s.uid}','${id}')">×</button></span></div>`).join('') || '<div class="muted">Sin registros</div>'}</div>
      <div class="card"><h3>Gastos directos (${cos.length})</h3>${cos.map(s => `<div class="row"><span>${fFecha(s.fecha)} · ${esc(s.categoria)}<br><span class="muted">${esc(s.descripcion)}${s.grupo ? ' (gasto de grupo)' : ''}</span></span><span>${plata($n(s.valor))} <button class="x" onclick="borrar('costos','${s.uid}','${id}')">×</button></span></div>`).join('') || '<div class="muted">Sin gastos</div>'}</div>
      ${a.estado === 'Activo' ? `<button class="btn del" onclick="ir('formPerdida','${a.id}')">Registrar pérdida (muerte / robo)</button>` : `<button class="btn del" onclick="reactivar('${a.id}')">Volver a estado Activo (borra la venta)</button>`}`);
  },
  registrar() {
    const b = (t, f) => `<button class="btn ${f === 'formPerdida' ? 'del' : ''}" onclick="ir('${f}')">${t}</button>`;
    V(`<h2>¿Qué va a registrar?</h2>${b('Pesaje', 'formPesaje')}${b('Sanidad (vacuna, baño, medicamento)', 'formSanidad')}${b('Gasto de un animal', 'formCosto')}${b('Gasto de grupo (se reparte)', 'formGrupo')}${b('Costo fijo de la finca', 'formFijo')}${b('Venta', 'formVenta')}${b('Animal nuevo', 'formAnimal')}${b('Pérdida (muerte / robo)', 'formPerdida')}`);
  },
  formAnimal(id) {
    const a = id ? animal(id) : { id: sigId(), origen: 'Comprado', sexo: 'Macho', estado: 'Activo', fechaIngreso: hoy() };
    V(`<div class="card"><h2>${id ? 'Editar ' + id : 'Animal nuevo: ' + a.id}</h2><form id="f">
      <label>Marca / Alias</label><input name="marca" value="${esc(a.marca)}">
      <div class="grid2"><div><label>Origen</label><select name="origen">${opts(LISTAS.origen, a.origen)}</select></div><div><label>Sexo</label><select name="sexo">${opts(LISTAS.sexo, a.sexo)}</select></div></div>
      <label>Proveedor / Madre</label><input name="proveedor" value="${esc(a.proveedor)}">
      <label>Raza</label><input name="raza" list="razas" value="${esc(a.raza)}"><datalist id="razas"><option>Cebu</option><option>Criollo</option><option>Girolando</option><option>GIR</option><option>Brahman</option><option>Cruzado</option></datalist>
      <div class="grid2"><div><label>Fecha ingreso</label><input type="date" name="fechaIngreso" value="${a.fechaIngreso || ''}" required></div><div><label>Edad aprox.</label><input name="edad" value="${esc(a.edad)}" placeholder="ej. 10 meses"></div></div>
      <div class="grid2"><div><label>Peso ingreso (kg)</label><input type="number" step="0.1" inputmode="decimal" name="pesoIngreso" value="${a.pesoIngreso ?? ''}"></div><div><label>Costo / valor ingreso ($)</label><input type="number" inputmode="numeric" name="costoIngreso" value="${a.costoIngreso ?? ''}"></div></div>
      <label class="chk"><input type="checkbox" name="pesoEstimado" ${a.pesoEstimado ? 'checked' : ''}> Peso de ingreso estimado (no medido)</label>
      <label>Peso objetivo de venta (kg)</label><input type="number" inputmode="numeric" name="pesoObjetivo" value="${a.pesoObjetivo ?? ''}">
      ${id ? `<label>Estado</label><select name="estado">${opts(LISTAS.estado, a.estado)}</select>` : ''}
      <button class="btn">Guardar</button></form>
      ${id ? `<button class="btn del" onclick="borrarAnimal('${id}')">Eliminar animal y todos sus registros</button>` : ''}</div>`);
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target);
      const reg = Object.assign(id ? a : { id: a.id, estado: 'Activo' }, {
        marca: o.marca || '-', origen: o.origen, sexo: o.sexo, proveedor: o.proveedor, raza: o.raza, fechaIngreso: o.fechaIngreso, edad: o.edad,
        pesoIngreso: $n(o.pesoIngreso), costoIngreso: $n(o.costoIngreso), pesoObjetivo: $n(o.pesoObjetivo), pesoEstimado: !!o.pesoEstimado
      });
      if (id && o.estado) reg.estado = o.estado;
      if (!id) db.animales.push(reg);
      guardar(); toast('Animal guardado'); ir('animal', reg.id);
    };
  },
  formPesaje(id) {
    const ac = activos(); if (!ac.length) return toast('No hay animales activos');
    V(`<div class="card"><h2>Pesaje</h2><form id="f">
      <label>Animal</label><select name="id">${optAnimales(ac, id)}</select>
      <label>Fecha</label><input type="date" name="fecha" value="${hoy()}" required>
      <label>Método</label><select name="metodo" id="met">${opts(LISTAS.metodo, 'Cinta métrica')}</select>
      <div id="cm"><div class="grid2"><div><label>Perímetro tórax (cm)</label><input type="number" step="0.5" inputmode="decimal" name="pt" id="pt"></div><div><label>Largo cuerpo (cm)</label><input type="number" step="0.5" inputmode="decimal" name="largo" id="lg"></div></div>
      <div class="muted">Largo: punta del hombro a punta de la nalga. Fórmula Schaeffer: PT² × L ÷ 10.838</div><div class="calc" id="res">Peso calculado: -</div></div>
      <div id="kg" style="display:none"><label>Peso (kg)</label><input type="number" step="0.1" inputmode="decimal" name="peso" id="peso"></div>
      <label>Observaciones</label><input name="obs">
      <button class="btn">Guardar pesaje</button></form></div>`);
    const met = document.getElementById('met'), upd = () => {
      const cm = met.value === 'Cinta métrica'; document.getElementById('cm').style.display = cm ? '' : 'none'; document.getElementById('kg').style.display = cm ? 'none' : '';
      const w = schaeffer(+document.getElementById('pt').value, +document.getElementById('lg').value);
      document.getElementById('res').textContent = 'Peso calculado: ' + (w ? num(w, 1) + ' kg (estimado)' : '-');
    };
    met.onchange = upd; document.getElementById('pt').oninput = upd; document.getElementById('lg').oninput = upd; upd();
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target);
      let peso = o.metodo === 'Cinta métrica' ? schaeffer($n(o.pt), $n(o.largo)) : $n(o.peso);
      if (!peso) return toast('Falta el peso o las medidas');
      db.pesajes.push({ uid: uid(), id: o.id, fecha: o.fecha, peso: Math.round(peso * 10) / 10, metodo: o.metodo, pt: o.metodo === 'Cinta métrica' ? $n(o.pt) : null, largo: o.metodo === 'Cinta métrica' ? $n(o.largo) : null, obs: o.obs });
      guardar(); toast(`Pesaje guardado: ${num(peso, 1)} kg`); ir('animal', o.id);
    };
  },
  formSanidad(id) {
    const ac = activos(); if (!ac.length) return toast('No hay animales activos');
    V(`<div class="card"><h2>Sanidad</h2><form id="f">
      <label>Animales (marque uno o varios)</label>
      <button type="button" class="btn sec sm" onclick="document.querySelectorAll('.sel').forEach(c=>c.checked=true)">Marcar todos</button>
      ${ac.map(a => `<label class="chk"><input type="checkbox" class="sel" name="a_${a.id}" ${a.id === id ? 'checked' : ''}> ${a.id} ${a.marca && a.marca !== '-' ? esc(a.marca) : ''} <span class="muted">${esc(a.raza || '')}</span></label>`).join('')}
      <label>Fecha</label><input type="date" name="fecha" value="${hoy()}" required>
      <label>Tipo</label><select name="tipo">${opts(LISTAS.tipoSan)}</select>
      <label>Producto</label><input name="producto" list="prods" required><datalist id="prods">${[...new Set(db.sanidad.map(s => s.producto))].map(p => `<option>${esc(p)}</option>`).join('')}</datalist>
      <label>Dosis</label><input name="dosis" placeholder="ej. 7 mL">
      <label>Próxima dosis</label><input type="date" name="proxima">
      <label>Aplicado por</label><input name="aplicadoPor" value="${esc(db.config.aplicador || '')}">
      <label>Observaciones</label><input name="obs">
      <label>Costo total del producto usado ($, opcional)</label><input type="number" inputmode="numeric" name="costo">
      <div class="muted">Si pone costo, se registra como gasto de Sanidad repartido entre los animales marcados.</div>
      <button class="btn">Guardar</button></form></div>`);
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target);
      const ids = ac.filter(a => o['a_' + a.id]).map(a => a.id); if (!ids.length) return toast('Marque al menos un animal');
      ids.forEach(i => db.sanidad.push({ uid: uid(), id: i, fecha: o.fecha, tipo: o.tipo, producto: o.producto, dosis: o.dosis, proxima: o.proxima || null, aplicadoPor: o.aplicadoPor, obs: o.obs }));
      if ($n(o.costo)) repartir(ids, o.fecha, 'Sanidad', o.producto + (o.obs ? ' - ' + o.obs : ''), $n(o.costo));
      db.config.aplicador = o.aplicadoPor;
      guardar(); toast(`Registrado en ${ids.length} animal(es)`); ir(ids.length === 1 ? 'animal' : 'inicio', ids[0]);
    };
  },
  formCosto(id) {
    const ac = db.animales.filter(a => a.estado === 'Activo'); if (!ac.length) return toast('No hay animales activos');
    V(`<div class="card"><h2>Gasto de un animal</h2><form id="f">
      <label>Animal</label><select name="id">${optAnimales(ac, id)}</select>
      <label>Fecha</label><input type="date" name="fecha" value="${hoy()}" required>
      <label>Categoría</label><select name="categoria">${opts(LISTAS.catCosto)}</select>
      <label>Descripción</label><input name="descripcion" required>
      <label>Valor ($)</label><input type="number" inputmode="numeric" name="valor" required>
      <button class="btn">Guardar</button></form></div>`);
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target);
      db.costos.push({ uid: uid(), id: o.id, fecha: o.fecha, categoria: o.categoria, descripcion: o.descripcion, valor: $n(o.valor), grupo: null });
      guardar(); toast('Gasto guardado'); ir('animal', o.id);
    };
  },
  formGrupo() {
    const ac = activos(); if (!ac.length) return toast('No hay animales activos');
    V(`<div class="card"><h2>Gasto de grupo</h2><form id="f">
      <label>Animales entre los que se reparte</label>
      ${ac.map(a => `<label class="chk"><input type="checkbox" class="sel" name="a_${a.id}" checked> ${a.id} ${a.marca && a.marca !== '-' ? esc(a.marca) : ''} <span class="muted">${esc(a.raza || '')}</span></label>`).join('')}
      <label>Fecha</label><input type="date" name="fecha" value="${hoy()}" required>
      <label>Categoría</label><select name="categoria">${opts(LISTAS.catCosto)}</select>
      <label>Descripción</label><input name="descripcion" required placeholder="ej. bulto de sal mineralizada">
      <label>Valor total ($)</label><input type="number" inputmode="numeric" name="valor" id="vt" required>
      <div class="calc" id="res">Por animal: -</div>
      <button class="btn">Guardar y repartir</button></form></div>`);
    const upd = () => { const n = document.querySelectorAll('.sel:checked').length, v = +document.getElementById('vt').value; document.getElementById('res').textContent = `Por animal: ${n && v ? plata(v / n) : '-'} (${n} animales)`; };
    document.querySelectorAll('.sel').forEach(c => c.onchange = upd); document.getElementById('vt').oninput = upd;
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target);
      const ids = ac.filter(a => o['a_' + a.id]).map(a => a.id); if (!ids.length) return toast('Marque al menos un animal');
      repartir(ids, o.fecha, o.categoria, o.descripcion, $n(o.valor));
      guardar(); toast(`Repartido entre ${ids.length} animales`); ir('inicio');
    };
  },
  formFijo() {
    const l = db.costosFijos.slice().sort((x, y) => y.fecha.localeCompare(x.fecha));
    V(`<div class="card"><h2>Costo fijo de la finca</h2><form id="f">
      <label>Fecha</label><input type="date" name="fecha" value="${hoy()}" required>
      <label>Categoría</label><select name="categoria">${opts(LISTAS.catFijo)}</select>
      <label>Descripción</label><input name="descripcion" required>
      <label>Valor ($)</label><input type="number" inputmode="numeric" name="valor" required>
      <button class="btn">Guardar</button></form></div>
      <div class="card"><h3>Registrados (${l.length})</h3>${l.map(f => `<div class="row"><span>${fFecha(f.fecha)} · ${esc(f.categoria)}<br><span class="muted">${esc(f.descripcion)}</span></span><span>${plata($n(f.valor))} <button class="x" onclick="borrar('costosFijos','${f.uid}')">×</button></span></div>`).join('') || '<div class="muted">Ninguno</div>'}</div>`);
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target);
      db.costosFijos.push({ uid: uid(), fecha: o.fecha, categoria: o.categoria, descripcion: o.descripcion, valor: $n(o.valor) });
      guardar(); toast('Costo fijo guardado'); ir('formFijo');
    };
  },
  formVenta(id) {
    const ac = activos(); if (!ac.length) return toast('No hay animales activos');
    V(`<div class="card"><h2>Venta</h2><form id="f">
      <label>Animal</label><select name="id" id="an">${optAnimales(ac, id)}</select>
      <div class="calc" id="pm"></div>
      <label>Fecha de venta</label><input type="date" name="fecha" value="${hoy()}" required>
      <label>Comprador</label><input name="comprador">
      <label>Tipo de venta</label><select name="tipo" id="tv">${opts(LISTAS.tipoVenta)}</select>
      <label>Peso final (kg)</label><input type="number" step="0.1" inputmode="decimal" name="pesoFinal" id="pf">
      <div id="pkg"><label>Precio por kg ($)</label><input type="number" inputmode="numeric" name="precioKg" id="pk"></div>
      <div id="fijo" style="display:none"><label>Valor negociado ($)</label><input type="number" inputmode="numeric" name="valorFijo" id="vf"></div>
      <div class="calc" id="res"></div>
      <button class="btn">Registrar venta</button></form></div>`);
    const upd = () => {
      const a = animal(document.getElementById('an').value), c = calc(a), kg = document.getElementById('tv').value === 'Por kg en pie';
      document.getElementById('pkg').style.display = kg ? '' : 'none'; document.getElementById('fijo').style.display = kg ? 'none' : '';
      const pf = +document.getElementById('pf').value || c.pr;
      document.getElementById('pm').textContent = `Costo total: ${plata(c.costoTotal)} · Precio mínimo: ${pf ? plata(c.costoTotal / pf) + '/kg' : 'Sin dato'}`;
      const val = kg ? (+document.getElementById('pf').value) * (+document.getElementById('pk').value) : +document.getElementById('vf').value;
      document.getElementById('res').textContent = val ? `Valor venta: ${plata(val)} · Utilidad: ${plata(val - c.costoTotal)}` : 'Valor venta: -';
    };
    ['an', 'tv', 'pf', 'pk', 'vf'].forEach(i => document.getElementById(i).oninput = upd); upd();
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target);
      if (o.tipo === 'Por kg en pie' && (!$n(o.pesoFinal) || !$n(o.precioKg))) return toast('Falta peso final o precio por kg');
      if (o.tipo !== 'Por kg en pie' && !$n(o.valorFijo)) return toast('Falta el valor negociado');
      db.ventas = db.ventas.filter(v => v.id !== o.id);
      db.ventas.push({ uid: uid(), id: o.id, fecha: o.fecha, comprador: o.comprador, tipo: o.tipo, pesoFinal: $n(o.pesoFinal), precioKg: $n(o.precioKg), valorFijo: $n(o.valorFijo) });
      animal(o.id).estado = 'Vendido'; guardar(); toast('Venta registrada'); ir('animal', o.id);
    };
  },
  formPerdida(id) {
    const ac = activos(); if (!ac.length) return toast('No hay animales activos');
    V(`<div class="card"><h2>Registrar pérdida</h2><form id="f">
      <label>Animal</label><select name="id">${optAnimales(ac, id)}</select>
      <label>Fecha</label><input type="date" name="fecha" value="${hoy()}" required>
      <label>Causa</label><input name="causa" required placeholder="ej. muerte por ... / robo">
      <div class="muted">El costo total del animal pasa a costos hundidos en el resumen.</div>
      <button class="btn del">Confirmar pérdida</button></form></div>`);
    document.getElementById('f').onsubmit = e => {
      e.preventDefault(); const o = fd(e.target), a = animal(o.id);
      a.estado = 'Perdida'; a.perdida = { fecha: o.fecha, causa: o.causa };
      db.sanidad.push({ uid: uid(), id: o.id, fecha: o.fecha, tipo: 'Otro', producto: 'PÉRDIDA', dosis: '', proxima: null, aplicadoPor: '', obs: o.causa });
      guardar(); toast('Pérdida registrada'); ir('animal', o.id);
    };
  },
  mas() {
    const rs = recordatorios(), env = db.config.calEnviados;
    const pend = rs.filter(r => !env[r.key]);
    V(`<div class="card"><h2>Copia de seguridad</h2>
      <p class="muted">Última copia: ${db.config.ultimaCopia ? fFecha(db.config.ultimaCopia) : 'nunca'}. El Excel generado tiene la misma estructura del archivo oficial y sirve para restaurar.</p>
      <button class="btn" onclick="exportar(true)">Compartir Excel (Drive / WhatsApp)</button>
      <button class="btn sec" onclick="exportar(false)">Descargar Excel al celular</button></div>
      <div class="card"><h2>Recordatorios al calendario</h2>
      <p class="muted">Requiere señal. Abre Google Calendar con el evento listo; guárdelo y el calendario le avisará aunque no tenga señal ese día.</p>
      ${rs.length ? rs.map(r => `<div class="row"><span>${fFecha(r.fecha)} · ${esc(r.titulo.replace('Ganado: ', ''))}<br><span class="muted">${r.ids.join(', ')}</span></span><span><a class="btn sm ${env[r.key] ? 'sec' : ''}" href="${urlCalendario(r)}" target="_blank" onclick="marcarCal('${r.key}')">${env[r.key] ? 'Enviado' : 'Enviar'}</a></span></div>`).join('') : '<div class="muted">No hay fechas futuras</div>'}
      ${pend.length ? `<div class="muted">${pend.length} pendiente(s) de enviar</div>` : ''}</div>
      <div class="card"><h2>Importar Excel</h2>
      <p class="muted">Carga el archivo oficial o una copia de seguridad. Reemplaza todos los datos actuales del celular.</p>
      <input type="file" id="imp" accept=".xlsx,.xls"><button class="btn sec" onclick="importar()">Importar</button></div>
      <div class="card"><h2>Ajustes</h2>
      <label>Precio de referencia $/kg (valor del inventario)</label><input type="number" id="pref" value="${db.config.precioRef}">
      <label>GDP mínima para alerta (g/día)</label><input type="number" id="gmin" value="${db.config.gdpMin}">
      <button class="btn sec" onclick="db.config.precioRef=+pref.value;db.config.gdpMin=+gmin.value;guardar();toast('Ajustes guardados')">Guardar ajustes</button></div>
      <div class="card"><h2>Instalar en el celular</h2><p class="muted">En Chrome: menú ⋮ → "Agregar a pantalla principal" o "Instalar app". Después funciona sin internet.</p></div>`);
  }
};

/* ===== Acciones ===== */
function repartir(ids, fecha, cat, desc, total) {
  const g = uid(), parte = Math.round(total / ids.length);
  ids.forEach(i => db.costos.push({ uid: uid(), id: i, fecha, categoria: cat, descripcion: desc + ` (1/${ids.length} de ${plata(total)})`, valor: parte, grupo: g }));
}
function borrar(col, u, volver) {
  if (!confirm('¿Borrar este registro?')) return;
  db[col] = db[col].filter(x => x.uid !== u); guardar(); toast('Borrado');
  volver ? ir('animal', volver) : ir(tab);
}
function borrarAnimal(id) {
  if (!confirm('¿Eliminar ' + id + ' y TODOS sus registros? No se puede deshacer.')) return;
  db.animales = db.animales.filter(a => a.id !== id);
  ['pesajes', 'costos', 'ventas', 'sanidad'].forEach(k => db[k] = db[k].filter(x => x.id !== id));
  guardar(); toast('Animal eliminado'); ir('animales');
}
function reactivar(id) {
  if (!confirm('¿Volver ' + id + ' a Activo? Se borra su venta registrada.')) return;
  const a = animal(id); a.estado = 'Activo'; delete a.perdida; db.ventas = db.ventas.filter(v => v.id !== id);
  guardar(); ir('animal', id);
}
function marcarCal(k) { db.config.calEnviados[k] = hoy(); guardar(); setTimeout(() => ir('mas'), 500); }

/* ===== Excel: exportar ===== */
function serial(iso) { if (!iso) return null; const [y, m, d] = iso.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; }
function hoja(aoa, colsFecha) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = 1; r < aoa.length; r++) colsFecha.forEach(c => {
    const ref = XLSX.utils.encode_cell({ r, c }), v = aoa[r][c];
    if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) ws[ref] = { t: 'n', v: serial(v), z: 'dd/mm/yyyy' };
  });
  ws['!cols'] = aoa[0].map(() => ({ wch: 16 }));
  return ws;
}
function construirLibro() {
  const wb = XLSX.utils.book_new(), s = v => v ?? '';
  const an = [['ID', 'Marca / Alias', 'Origen', 'Proveedor / Madre', 'Sexo', 'Raza', 'Fecha ingreso al control', 'Peso ingreso (kg)', 'Costo/Valor ingreso ($)', 'Edad aprox. al ingreso (ref.)', 'Estado',
    'Peso mas reciente (kg)', 'Fecha ultimo peso', 'Dias en finca', 'GDP (g/dia)', 'Costos directos posteriores ($)', 'Costo total acumulado ($)', 'Valor de venta ($)', 'Peso final venta (kg)', 'Utilidad ($)', 'Rentabilidad (%)', 'Costo/kg ganado sin compra ($)', 'Precio minimo venta ($/kg)',
    'Peso objetivo (kg)', 'Peso ingreso estimado', 'Fecha perdida', 'Causa perdida']];
  db.animales.forEach(a => {
    const c = calc(a), r = v => v === null || v === undefined || isNaN(v) ? '' : Math.round(v * 100) / 100;
    an.push([a.id, s(a.marca), s(a.origen), s(a.proveedor), s(a.sexo), s(a.raza), s(a.fechaIngreso), s(a.pesoIngreso), s(a.costoIngreso), s(a.edad), a.estado,
      r(c.pr), s(c.fechaUlt), r(c.diasFinca), r(c.gdp), r(c.costosDir), r(c.costoTotal), r(c.valorVenta), c.venta ? s(c.venta.pesoFinal) : '', r(c.utilidad), c.rentab === null ? '' : r(c.rentab * 100), r(c.costoKgGanado), r(c.precioMin),
      s(a.pesoObjetivo), a.pesoEstimado ? 'Si' : '', a.perdida ? a.perdida.fecha : '', a.perdida ? a.perdida.causa : '']);
  });
  XLSX.utils.book_append_sheet(wb, hoja(an, [6, 12, 25]), 'Animales');
  const pe = [['ID Animal', 'Fecha', 'Peso (kg)', 'Observaciones', 'Clave (no editar)', 'Metodo', 'Perimetro torax (cm)', 'Largo cuerpo (cm)']];
  db.pesajes.forEach(p => pe.push([p.id, p.fecha, p.peso, s(p.obs), '', s(p.metodo), s(p.pt), s(p.largo)]));
  XLSX.utils.book_append_sheet(wb, hoja(pe, [1]), 'Pesajes');
  const co = [['ID Animal', 'Fecha', 'Categoria', 'Descripcion', 'Valor ($)', 'Grupo']];
  db.costos.forEach(c => co.push([c.id, c.fecha, c.categoria, s(c.descripcion), c.valor, s(c.grupo)]));
  XLSX.utils.book_append_sheet(wb, hoja(co, [1]), 'Costos');
  const cf = [['Fecha', 'Categoria', 'Descripcion', 'Valor ($)']];
  db.costosFijos.forEach(c => cf.push([c.fecha, c.categoria, s(c.descripcion), c.valor]));
  XLSX.utils.book_append_sheet(wb, hoja(cf, [0]), 'CostosFijos');
  const ve = [['ID Animal', 'Fecha venta', 'Comprador', 'Tipo de venta', 'Peso final (kg)', 'Precio/kg ($)', 'Valor si precio fijo ($)', 'Valor total venta ($)']];
  db.ventas.forEach(v => ve.push([v.id, s(v.fecha), s(v.comprador), s(v.tipo), s(v.pesoFinal), s(v.precioKg), s(v.valorFijo), v.tipo === 'Por kg en pie' ? (v.pesoFinal || 0) * (v.precioKg || 0) : s(v.valorFijo)]));
  XLSX.utils.book_append_sheet(wb, hoja(ve, [1]), 'Ventas');
  const sa = [['ID Animal', 'Fecha', 'Tipo', 'Producto', 'Dosis', 'Proxima dosis', 'Aplicado por', 'Observaciones']];
  db.sanidad.forEach(x => sa.push([x.id, x.fecha, s(x.tipo), s(x.producto), s(x.dosis), s(x.proxima), s(x.aplicadoPor), s(x.obs)]));
  XLSX.utils.book_append_sheet(wb, hoja(sa, [1, 5]), 'BitacoraSanitaria');
  const r = resumen();
  const re = [['CONTROL PROYECTO GANADERO DE ENGORDE', ''], ['Fecha de corte', hoy()], ['Animales activos', r.act], ['Animales vendidos', r.vend], ['Perdidas', r.perd],
    ['Utilidad en animales vendidos', r.utilVend], ['Costos hundidos en perdidas', r.hundidos], ['Inversion viva en animales activos', r.inversion],
    ...LISTAS.catFijo.map(k => [k, r.fijos[k]]), ['Total costos fijos', r.totalFijos], ['Utilidad neta real del negocio', r.neta],
    ['Precio de referencia $/kg', db.config.precioRef], ['Peso vivo total activos', r.pesoVivo], ['Valor estimado inventario activo', r.valorInv]];
  XLSX.utils.book_append_sheet(wb, hoja(re, [1]), 'Resumen');
  return wb;
}
async function exportar(compartir) {
  const wb = construirLibro(), nombre = 'Ganado_Macanal_respaldo_' + hoy() + '.xlsx';
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const file = new File([blob], nombre, { type: blob.type });
  try {
    if (compartir && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: nombre });
    } else {
      const u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = nombre; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
    }
    db.config.ultimaCopia = hoy(); guardar(); toast('Copia generada'); ir('mas');
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo: ' + e.message); }
}

/* ===== Excel: importar (archivo oficial o copia) ===== */
function fechaCelda(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? d.y + '-' + String(d.m).padStart(2, '0') + '-' + String(d.d).padStart(2, '0') : null; }
  const s = String(v).trim(); let m;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return null;
}
function filas(wb, nombre) {
  const ws = wb.Sheets[nombre]; if (!ws) return [];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }).slice(1).filter(r => r[0] !== '' && String(r[0]).toUpperCase() !== 'EJEMPLO' && !String(r[2]).startsWith('EJEMPLO'));
}
function importar() {
  const f = document.getElementById('imp').files[0]; if (!f) return toast('Elija un archivo');
  if (db.animales.length && !confirm('Se reemplazarán todos los datos del celular por los del archivo. ¿Continuar?')) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const wb = XLSX.read(rd.result, { type: 'array' }), n = vacio(), t = v => v === '' || v === null || v === undefined ? '' : String(v).trim();
      n.config = Object.assign(db.config, { calEnviados: db.config.calEnviados || {} });
      filas(wb, 'Animales').forEach(r => {
        if (!/^A\d+/.test(String(r[0]))) return;
        n.animales.push({ id: t(r[0]), marca: t(r[1]) || '-', origen: t(r[2]), proveedor: t(r[3]), sexo: t(r[4]), raza: t(r[5]), fechaIngreso: fechaCelda(r[6]), pesoIngreso: $n(r[7] === '' ? null : r[7]),
          costoIngreso: $n(r[8] === '' ? null : r[8]), edad: t(r[9]), estado: t(r[10]) || 'Activo', pesoObjetivo: $n(r[23] === '' ? null : r[23]), pesoEstimado: t(r[24]) === 'Si',
          perdida: r[25] ? { fecha: fechaCelda(r[25]), causa: t(r[26]) } : undefined });
      });
      // Animales nacidos en finca del archivo oficial: peso de ingreso marcado como estimado en el Excel
      if (!wb.Sheets['Animales']['Y1']) n.animales.forEach(a => { if (a.origen === 'Nacido en finca') a.pesoEstimado = true; });
      filas(wb, 'Pesajes').forEach(r => { const f = fechaCelda(r[1]); if (!f || r[2] === '') return; n.pesajes.push({ uid: uid(), id: t(r[0]), fecha: f, peso: $n(r[2]), obs: t(r[3]), metodo: t(r[5]) || 'Báscula', pt: $n(r[6] === '' ? null : r[6]), largo: $n(r[7] === '' ? null : r[7]) }); });
      filas(wb, 'Costos').forEach(r => { const f = fechaCelda(r[1]); if (!f) return; n.costos.push({ uid: uid(), id: t(r[0]), fecha: f, categoria: t(r[2]), descripcion: t(r[3]), valor: $n(r[4]), grupo: t(r[5]) || null }); });
      const wsF = wb.Sheets['CostosFijos'];
      if (wsF) XLSX.utils.sheet_to_json(wsF, { header: 1, raw: true, defval: '' }).slice(1).forEach(r => { const f = fechaCelda(r[0]); if (!f || String(r[1]).startsWith('EJEMPLO') || r[3] === '') return; n.costosFijos.push({ uid: uid(), fecha: f, categoria: t(r[1]), descripcion: t(r[2]), valor: $n(r[3]) }); });
      filas(wb, 'Ventas').forEach(r => { if (!/^A\d+/.test(String(r[0]))) return; n.ventas.push({ uid: uid(), id: t(r[0]), fecha: fechaCelda(r[1]), comprador: t(r[2]), tipo: t(r[3]), pesoFinal: $n(r[4] === '' ? null : r[4]), precioKg: $n(r[5] === '' ? null : r[5]), valorFijo: $n(r[6] === '' ? null : r[6]) }); });
      filas(wb, 'BitacoraSanitaria').forEach(r => { const f = fechaCelda(r[1]); if (!f) return; n.sanidad.push({ uid: uid(), id: t(r[0]), fecha: f, tipo: t(r[2]), producto: t(r[3]), dosis: t(r[4]), proxima: fechaCelda(r[5]), aplicadoPor: t(r[6]), obs: t(r[7]) }); });
      const wsR = wb.Sheets['Resumen']; if (wsR && wsR['B31'] && typeof wsR['B31'].v === 'number') n.config.precioRef = wsR['B31'].v;
      db = n; guardar();
      toast(`Importados ${n.animales.length} animales, ${n.pesajes.length} pesajes, ${n.sanidad.length} registros sanitarios`); ir('inicio');
    } catch (e) { toast('Error al leer el archivo: ' + e.message); }
  };
  rd.readAsArrayBuffer(f);
}

/* ===== Inicio ===== */
cargar();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
ir('inicio');
