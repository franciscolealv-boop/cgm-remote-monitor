'use strict';
// Lee un calendario iCal (direccion secreta de Google Calendar) y devuelve los eventos proximos.
// Maneja zonas horarias, eventos de todo el dia y repeticiones comunes (diaria, semanal, mensual, anual).

const TZ = 'America/Santiago';

const formatos = {};
function partes(tz, ms) {
  const f = formatos[tz] || (formatos[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const o = {};
  f.formatToParts(new Date(ms)).forEach((p) => { o[p.type] = parseInt(p.value, 10); });
  return o;
}
function offset(tz, ms) {
  const p = partes(tz, ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour === 24 ? 0 : p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
function localAUtc(tz, y, m, d, h, mi, s) {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  let t = guess - offset(tz, guess);
  t = guess - offset(tz, t);
  return t;
}
function validaTz(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; } }

function desplegar(texto) { return texto.replace(/\r?\n[ \t]/g, ''); }
function desescapar(v) { return v.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\;/g, ';').replace(/\\\\/g, '\\'); }

function leerFecha(valor, params) {
  const tzp = /TZID=([^;:]+)/i.exec(params || '');
  const solo = /VALUE=DATE(?!-)/i.test(params || '') || /^\d{8}$/.test(valor);
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(valor);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (solo) return { dia: true, y: y, m: mo, d: d, ms: localAUtc(TZ, y, mo, d, 0, 0, 0) };
  const h = +m[4], mi = +m[5], s = +m[6];
  let ms;
  if (m[7]) ms = Date.UTC(y, mo - 1, d, h, mi, s);
  else { const tz = tzp && validaTz(tzp[1]) ? tzp[1] : TZ; ms = localAUtc(tz, y, mo, d, h, mi, s); }
  return { dia: false, ms: ms };
}

function leerEventos(texto) {
  const lineas = desplegar(texto).split(/\r?\n/);
  const evs = []; let cur = null;
  lineas.forEach((l) => {
    if (l === 'BEGIN:VEVENT') { cur = { ex: [] }; return; }
    if (l === 'END:VEVENT') { if (cur) evs.push(cur); cur = null; return; }
    if (!cur) return;
    const i = l.indexOf(':'); if (i < 0) return;
    const izq = l.slice(0, i), valor = l.slice(i + 1);
    const j = izq.indexOf(';');
    const nombre = (j < 0 ? izq : izq.slice(0, j)).toUpperCase(), params = j < 0 ? '' : izq.slice(j + 1);
    if (nombre === 'DTSTART') cur.ini = leerFecha(valor, params);
    else if (nombre === 'DTEND') cur.fin = leerFecha(valor, params);
    else if (nombre === 'SUMMARY') cur.s = desescapar(valor);
    else if (nombre === 'UID') cur.uid = valor;
    else if (nombre === 'STATUS') cur.estado = valor.toUpperCase();
    else if (nombre === 'RRULE') cur.rr = valor;
    else if (nombre === 'EXDATE') valor.split(',').forEach((v) => { const f = leerFecha(v, params); if (f) cur.ex.push(f); });
    else if (nombre === 'RECURRENCE-ID') cur.rid = leerFecha(valor, params);
  });
  return evs.filter((e) => e.ini);
}

const DIAS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function regla(texto) {
  const r = {}; texto.split(';').forEach((p) => { const k = p.split('='); r[k[0].toUpperCase()] = k[1]; });
  const o = { freq: r.FREQ, intervalo: parseInt(r.INTERVAL || '1', 10) || 1, cuenta: r.COUNT ? parseInt(r.COUNT, 10) : null, hasta: null, dias: [], diaMes: null };
  if (r.UNTIL) { const f = leerFecha(r.UNTIL, ''); if (f) o.hasta = f.dia ? f.ms + 86400000 : f.ms; }
  if (r.BYDAY) r.BYDAY.split(',').forEach((x) => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x); if (m) o.dias.push({ n: m[1] ? parseInt(m[1], 10) : 0, d: DIAS[m[2]] }); });
  if (r.BYMONTHDAY) o.diaMes = parseInt(r.BYMONTHDAY.split(',')[0], 10);
  return o;
}

// fecha local (y,m,d) del inicio, en la zona del calendario o de la propia fecha
function localDe(ini, tz) { const p = partes(tz, ini.ms); return { y: p.year, m: p.month, d: p.day, h: p.hour === 24 ? 0 : p.hour, mi: p.minute, s: p.second }; }

function ocurrencias(ev, hasta, desde) {
  const dur = ev.fin ? ev.fin.ms - ev.ini.ms : (ev.ini.dia ? 86400000 : 3600000);
  const tz = TZ;
  const base = ev.ini.dia ? { y: ev.ini.y, m: ev.ini.m, d: ev.ini.d, h: 0, mi: 0, s: 0 } : localDe(ev.ini, tz);
  const mk = (y, m, d) => {
    const ms = localAUtc(tz, y, m, d, base.h, base.mi, base.s);
    return { ini: ms, fin: ms + dur, dia: ev.ini.dia };
  };
  if (!ev.rr) return [{ ini: ev.ini.ms, fin: ev.ini.ms + dur, dia: ev.ini.dia }];
  const r = regla(ev.rr), out = [];
  const baseDate = Date.UTC(base.y, base.m - 1, base.d);
  const dow = new Date(baseDate).getUTCDay();
  let n = 0, guardia = 0;
  const ok = (o) => { if (r.hasta !== null && o.ini > r.hasta) return false; return true; };
  const push = (o) => { if (o.ini < ev.ini.ms) return true; n++; if (r.cuenta !== null && n > r.cuenta) return false; if (!ok(o)) return false; out.push(o); return true; };
  if (r.freq === 'DAILY') {
    const k0 = r.cuenta === null ? Math.max(0, Math.floor((desde - baseDate) / (r.intervalo * 86400000)) - 2) : 0;
    for (let k = k0; guardia++ < 4000; k++) {
      const dt = new Date(baseDate + k * r.intervalo * 86400000), o = mk(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      if (o.ini > hasta) break; if (!push(o)) break;
    }
  } else if (r.freq === 'WEEKLY') {
    const dias = r.dias.length ? r.dias.map((x) => x.d) : [dow];
    const lunes = baseDate - ((dow + 6) % 7) * 86400000;
    const kw0 = r.cuenta === null ? Math.max(0, Math.floor((desde - lunes) / (r.intervalo * 7 * 86400000)) - 2) : 0;
    for (let k = kw0; guardia++ < 2000; k++) {
      const sem = lunes + k * r.intervalo * 7 * 86400000;
      const orden = dias.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      let pasado = false;
      for (let q = 0; q < orden.length; q++) {
        const dt = new Date(sem + ((orden[q] + 6) % 7) * 86400000), o = mk(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
        if (o.ini > hasta) { pasado = true; break; } if (!push(o)) { pasado = true; break; }
      }
      if (pasado) break;
    }
  } else if (r.freq === 'MONTHLY') {
    const km0 = r.cuenta === null ? Math.max(0, Math.floor(((desde - baseDate) / 86400000 / 31) / r.intervalo) - 2) : 0;
    for (let k = km0; guardia++ < 1000; k++) {
      const mm = new Date(Date.UTC(base.y, base.m - 1 + k * r.intervalo, 1)), y = mm.getUTCFullYear(), m = mm.getUTCMonth() + 1;
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate(), dias = [];
      if (r.dias.length) {
        r.dias.forEach((x) => {
          const cand = []; for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === x.d) cand.push(d);
          if (x.n === 0) cand.forEach((d) => dias.push(d)); else { const v = x.n > 0 ? cand[x.n - 1] : cand[cand.length + x.n]; if (v) dias.push(v); }
        });
      } else dias.push(r.diaMes || base.d);
      dias.sort((a, b) => a - b);
      let fin = false;
      for (let q = 0; q < dias.length; q++) { if (dias[q] > dim) continue; const o = mk(y, m, dias[q]); if (o.ini > hasta) { fin = true; break; } if (!push(o)) { fin = true; break; } }
      if (fin) break;
    }
  } else if (r.freq === 'YEARLY') {
    const ky0 = r.cuenta === null ? Math.max(0, Math.floor(((desde - baseDate) / 86400000 / 366) / r.intervalo) - 2) : 0;
    for (let k = ky0; guardia++ < 200; k++) {
      const o = mk(base.y + k * r.intervalo, base.m, base.d);
      if (o.ini > hasta) break; if (!push(o)) break;
    }
  } else return [{ ini: ev.ini.ms, fin: ev.ini.ms + dur, dia: ev.ini.dia }];
  return out;
}

function agenda(texto, ahora) {
  const evs = leerEventos(texto);
  const p = partes(TZ, ahora);
  const hoy0 = localAUtc(TZ, p.year, p.month, p.day, 0, 0, 0);
  const lim = localAUtc(TZ, p.year, p.month, p.day + 2, 0, 0, 0);   // hasta el fin de manana
  const anulados = {};
  evs.forEach((e) => { if (e.rid && e.uid) anulados[e.uid + '|' + e.rid.ms] = true; });
  const res = [];
  evs.forEach((e) => {
    if (e.estado === 'CANCELLED') return;
    const exs = {}; e.ex.forEach((x) => { exs[x.ms] = true; });
    ocurrencias(e, lim, hoy0 - 3 * 86400000).forEach((o) => {
      if (!e.rid && (exs[o.ini] || (e.uid && anulados[e.uid + '|' + o.ini]))) return;
      if (o.fin <= ahora || o.ini >= lim) return;
      if (o.dia && o.fin <= hoy0) return;
      res.push({ ini: o.ini, fin: o.fin, dia: o.dia, s: e.s || '(sin título)' });
    });
  });
  res.sort((a, b) => (a.dia === b.dia ? a.ini - b.ini : (a.dia ? -1 : 1)));
  const dosD = (n) => (n < 10 ? '0' : '') + n;
  return res.slice(0, 12).map((o) => {
    const esHoy = o.ini < hoy0 + 86400000;
    return { ini: o.ini, dia: o.dia, hoy: esHoy, hora: o.dia ? '' : dosD(partes(TZ, o.ini).hour % 24) + ':' + dosD(partes(TZ, o.ini).minute), s: o.s, enCurso: o.ini <= ahora && !o.dia };
  });
}

module.exports = { agenda: agenda, leerEventos: leerEventos };
