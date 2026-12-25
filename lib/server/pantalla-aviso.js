'use strict';
// Muestra la lectura actual en la pantalla de bloqueo del iPhone con la app Bark:
// una sola notificacion silenciosa que se reemplaza en cada lectura.
// Se activa solo si existen BARK_CLAVE (clave del dispositivo) y BARK_CIFRADO (16, 24 o 32 caracteres,
// la misma que se escribe en Bark con modo CBC y pkcs7). El contenido siempre viaja cifrado.
// Opcionales: BARK_URL, BARK_ICONOS (direccion publica de este sitio, para la flecha de color), BARK_ZONA.

const crypto = require('crypto');

const MIN = 60000;
const VIEJO = 10 * MIN;          // desde aqui el dato se considera viejo
const REPETIR_VIEJO = 5 * MIN;   // cada cuanto se actualiza "sin datos hace X min"
const FLECHAS = {
  DoubleUp: '⇈', SingleUp: '↑', FortyFiveUp: '↗', Flat: '→', FortyFiveDown: '↘', SingleDown: '↓', DoubleDown: '⇊'
};

function conSigno (d) { return d > 0 ? '+' + d : d < 0 ? '−' + (-d) : '0'; }

// Cambio contra la lectura mas cercana a n minutos antes
function cambio (lista, ultima, n, tolerancia) {
  let mejor = null, dist = tolerancia * MIN;
  lista.forEach((s) => {
    const d = Math.abs(ultima.mills - s.mills - n * MIN);
    if (d <= dist) { dist = d; mejor = s; }
  });
  return mejor ? conSigno(Math.round(ultima.mgdl - mejor.mgdl)) : '';
}

// El peor entre el valor y la tendencia: una lectura baja nunca lleva flecha verde
function color (mgdl, direccion) {
  if (mgdl < 55 || mgdl > 260 || /^(Single|Double)/.test(direccion)) return 'rojo';
  if (mgdl < 80 || mgdl > 180 || /^FortyFive/.test(direccion)) return 'ambar';
  return 'verde';
}

function hace (ms) {
  const m = Math.floor(ms / MIN);
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
}

// Devuelve { titulo, cuerpo, icono, viejo, mills } o null si no hay lecturas
function mensaje (sgvs, ahora, zona) {
  // 0 a 12 son codigos de error del sensor, no glucosa
  const lista = (sgvs || []).filter((s) => s && s.mgdl > 12 && s.mills > 0 && s.mills <= ahora + 5 * MIN);
  if (!lista.length) return null;
  const u = lista.reduce((a, b) => (b.mills > a.mills ? b : a));
  const hora = new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zona }).format(new Date(u.mills));
  if (ahora - u.mills > VIEJO) {
    return { titulo: 'SIN DATOS hace ' + hace(ahora - u.mills), cuerpo: 'Última lectura a las ' + hora, icono: null, viejo: true, mills: u.mills };
  }
  const flecha = FLECHAS[u.direction] || '';
  const marca = (u.mgdl < 55 || u.mgdl > 260) ? '‼️ ' : '';
  const d5 = cambio(lista, u, 5, 2), d15 = cambio(lista, u, 15, 3);
  return {
    titulo: marca + [String(u.mgdl), flecha, d5].filter(Boolean).join('  ')
    , cuerpo: (d15 ? '15 min: ' + d15 + ' · ' : '') + 'leído a las ' + hora
    , icono: flecha ? u.direction + '-' + color(u.mgdl, u.direction) : null
    , viejo: false
    , mills: u.mills
  };
}

function cifrar (texto, clave) {
  const iv = crypto.randomBytes(8).toString('hex');   // 16 caracteres, como pide Bark
  const c = crypto.createCipheriv('aes-' + (clave.length * 8) + '-cbc', Buffer.from(clave), Buffer.from(iv));
  return { iv: iv, ciphertext: Buffer.concat([c.update(texto, 'utf8'), c.final()]).toString('base64') };
}

function init (entorno, enviar) {
  const clave = String(entorno.BARK_CLAVE || '').trim(), cifrado = String(entorno.BARK_CIFRADO || '').trim();
  if (!clave) return null;
  if ([16, 24, 32].indexOf(Buffer.byteLength(cifrado)) < 0) {
    console.error('Aviso iPhone: desactivado, BARK_CIFRADO debe tener 16, 24 o 32 caracteres');
    return null;
  }
  const url = String(entorno.BARK_URL || 'https://api.day.app').trim().replace(/\/+$/, '') + '/push';
  const sitio = String(entorno.BARK_ICONOS || '').trim().replace(/\/+$/, '');
  const zona = entorno.BARK_ZONA || 'America/Santiago';
  const mandar = enviar || ((cuerpo) => fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(15000)
  }).then((r) => { if (!r.ok) throw new Error('http ' + r.status); }));

  let enviado = null, enCurso = false;

  // Se llama tras cada carga de datos (al llegar una lectura y al menos una vez por minuto)
  async function revisar (sgvs, ahora) {
    ahora = ahora || Date.now();
    if (enCurso) return false;
    const m = mensaje(sgvs, ahora, zona);
    if (!m) return false;
    const firma = m.viejo ? 'viejo' : m.mills + '|' + m.titulo;
    if (enviado && enviado.firma === firma && !(m.viejo && ahora - enviado.t >= REPETIR_VIEJO)) return false;
    enCurso = true;
    try {
      const datos = { title: m.titulo, body: m.cuerpo, id: 'glucosa', group: 'glucosa', level: 'passive', isarchive: '0' };
      if (sitio && m.icono) datos.icon = sitio + '/pantalla/flechas/' + m.icono + '.png';
      const c = cifrar(JSON.stringify(datos), cifrado);
      // id y level van tambien afuera: el servidor los usa para reemplazar la notificacion sin sonido
      await mandar({ device_key: clave, id: 'glucosa', level: 'passive', isArchive: '0', ciphertext: c.ciphertext, iv: c.iv });
      enviado = { firma: firma, t: ahora };
      return true;
    } catch (e) {
      // sin marcar como enviado: se reintenta en la proxima carga
      console.error('Aviso iPhone: no se pudo enviar (' + String(e && e.message).replace(clave, '***').slice(0, 80) + ')');
      return false;
    } finally { enCurso = false; }
  }
  return { revisar: revisar };
}

module.exports = { init: init, mensaje: mensaje, cifrar: cifrar };
