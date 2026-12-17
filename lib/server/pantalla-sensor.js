'use strict';
// Dias que le quedan al sensor, segun la fecha de activacion que informa LibreLinkUp.
// Usa las variables LLU_EMAIL y LLU_PASSWORD (nunca se guardan en archivos ni se envian al navegador).

const https = require('https');
const http = require('http');
const crypto = require('crypto');

const CABECERAS = {
  'content-type': 'application/json', 'cache-control': 'no-cache', connection: 'keep-alive', accept: 'application/json',
  'user-agent': 'Mozilla/5.0 (iPhone; CPU OS 17_4_1 like Mac OS X) AppleWebKit/536.26 (KHTML, like Gecko) Version/17.4.1 Mobile/10A5355d Safari/8536.25',
  product: 'llu.android', version: '4.16.0'
};
let versionApp = null; // se ajusta sola si LibreLinkUp pide una version mas nueva
const estado = { token: null, cuenta: null, base: null, expira: 0, dato: null, t: 0, error: null };

function pedir(metodo, url, cabeceras, cuerpo) {
  return new Promise((resolve, reject) => {
    const lib = url.indexOf('http://') === 0 ? http : https;
    const req = lib.request(url, { method: metodo, headers: Object.assign({}, CABECERAS, versionApp ? { version: versionApp } : {}, cabeceras || {}), timeout: 10000 }, (res) => {
      const trozos = [];
      res.on('data', (c) => trozos.push(c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch (e) { /* no es json */ }
        resolve({ status: res.statusCode, json: json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('tiempo agotado')));
    req.on('error', reject);
    if (cuerpo) req.write(JSON.stringify(cuerpo));
    req.end();
  });
}

async function iniciarSesion() {
  const email = String(process.env.LLU_EMAIL || '').trim(), clave = String(process.env.LLU_PASSWORD || '').trim();
  let base = estado.base || process.env.LLU_URL || 'https://api.libreview.io';
  for (let i = 0; i < 3; i++) {
    const r = await pedir('POST', base + '/llu/auth/login', null, { email: email, password: clave });
    const d = r.json && r.json.data;
    if (r.json && r.json.status === 920 && d && d.minimumVersion && d.minimumVersion !== versionApp) { versionApp = String(d.minimumVersion); i--; continue; }
    if (d && d.redirect && d.region) { base = (process.env.LLU_URL || 'https://api-' + d.region + '.libreview.io'); continue; }
    if (d && d.authTicket && d.authTicket.token && d.user) {
      estado.base = base; estado.token = d.authTicket.token;
      estado.cuenta = crypto.createHash('sha256').update(String(d.user.id)).digest('hex');
      estado.expira = (d.authTicket.expires ? d.authTicket.expires * 1000 : Date.now() + 50 * 60 * 1000) - 60000;
      return;
    }
    if (d && d.step && d.step.type) throw new Error('acepta los terminos en la app LibreLinkUp (' + String(d.step.type).slice(0, 12) + ')');
    const cod = r.json && r.json.status;
    throw new Error(cod === 2 ? 'correo o clave incorrectos' : cod === 920 ? 'version de app rechazada' : 'login rechazado (http ' + r.status + (cod !== undefined ? ', cod ' + cod : '') + ')');
  }
  throw new Error('region no resuelta');
}

async function leerSensor() {
  if (!estado.token || Date.now() > estado.expira) await iniciarSesion();
  const r = await pedir('GET', estado.base + '/llu/connections', { authorization: 'Bearer ' + estado.token, 'account-id': estado.cuenta });
  if (r.status === 401) { estado.token = null; throw new Error('sesion expirada'); }
  const lista = r.json && r.json.data;
  if (!Array.isArray(lista) || !lista.length) throw new Error('sin conexiones');
  const s = lista[0].sensor;
  if (!s || !s.a) throw new Error('sin datos de sensor');
  return { activado: s.a * 1000 };
}

// Devuelve { activa, ok, activado, dias, restan, vence } (cache de 30 min)
async function sensor() {
  if (!process.env.LLU_EMAIL || !process.env.LLU_PASSWORD) return { activa: false };
  const dur = parseFloat(process.env.SENSOR_DIAS || '14') || 14;
  if (!estado.dato || Date.now() - estado.t > 30 * 60 * 1000) {
    try { estado.dato = await leerSensor(); estado.t = Date.now(); estado.error = null; }
    catch (e) { estado.error = String(e && e.message || 'error').slice(0, 60); estado.t = Date.now() - 25 * 60 * 1000; /* reintenta en 5 min */ }
  }
  if (!estado.dato) return { activa: true, ok: false, error: estado.error };
  const vence = estado.dato.activado + dur * 86400000;
  return { activa: true, ok: true, activado: estado.dato.activado, vence: vence, restan: (vence - Date.now()) / 86400000, dias: dur };
}

module.exports = { sensor: sensor };
