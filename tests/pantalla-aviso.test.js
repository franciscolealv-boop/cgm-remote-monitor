'use strict';
require('should');
const crypto = require('crypto');
const aviso = require('../lib/server/pantalla-aviso');

const T = Date.parse('2026-12-25T15:45:00Z');
const Z = 'America/Santiago';
const CIF = '0123456789abcdef0123456789abcdef';
const serie = (v, dir, edad, paso) => Array.from({ length: 30 }, (_, i) => ({ mgdl: v - i * (paso || 0), mills: T - ((edad || 0) + i) * 60000, direction: dir })).reverse();
const abrir = (c) => {
  const d = crypto.createDecipheriv('aes-256-cbc', CIF, c.iv);
  return JSON.parse(d.update(c.ciphertext, 'base64', 'utf8') + d.final('utf8'));
};

describe('pantalla-aviso', () => {
  it('muestra valor, flecha, cambios y hora', () => {
    const m = aviso.mensaje(serie(142, 'Flat', 0, 1), T, Z);
    m.titulo.should.equal('142  →  +5');
    m.cuerpo.should.equal('15 min: +15 · leído a las 12:45');
    m.icono.should.equal('Flat-verde');
  });
  it('el color toma lo peor entre valor y tendencia', () => {
    const c = (v, d) => aviso.mensaje(serie(v, d), T, Z).icono.split('-')[1];
    c(54, 'Flat').should.equal('rojo'); c(55, 'Flat').should.equal('ambar'); c(79, 'Flat').should.equal('ambar');
    c(80, 'Flat').should.equal('verde'); c(180, 'Flat').should.equal('verde'); c(181, 'Flat').should.equal('ambar');
    c(260, 'Flat').should.equal('ambar'); c(261, 'Flat').should.equal('rojo');
    c(120, 'FortyFiveDown').should.equal('ambar'); c(120, 'SingleDown').should.equal('rojo');
  });
  it('marca lo urgente, no muestra datos viejos ni codigos de error', () => {
    aviso.mensaje(serie(50, 'Flat'), T, Z).titulo.should.startWith('‼️ 50');
    aviso.mensaje(serie(142, 'Flat', 75), T, Z).titulo.should.equal('SIN DATOS hace 1 h 15 min');
    (aviso.mensaje(serie(5, 'Flat'), T, Z) === null).should.equal(true);
    (aviso.mensaje([], T, Z) === null).should.equal(true);
  });
  it('envia una vez por lectura, cifrado, y reintenta si falla', async () => {
    const env = []; let falla = true;
    const a = aviso.init({ BARK_CLAVE: 'k', BARK_CIFRADO: CIF, BARK_ICONOS: 'https://x.y/' }, async (c) => { if (falla) throw new Error('red'); env.push(c); });
    (await a.revisar(serie(142, 'Flat'), T)).should.equal(false);
    falla = false;
    (await a.revisar(serie(142, 'Flat'), T)).should.equal(true);
    (await a.revisar(serie(142, 'Flat'), T + 1000)).should.equal(false);
    env.length.should.equal(1);
    env[0].id.should.equal('glucosa'); env[0].level.should.equal('passive');
    JSON.stringify(env[0]).should.not.containEql('142');
    const d = abrir(env[0]);
    d.title.should.equal('142  →  0'); d.icon.should.equal('https://x.y/pantalla/flechas/Flat-verde.png');
    // sin lecturas nuevas: avisa a los 10 min y actualiza cada 5
    (await a.revisar(serie(142, 'Flat'), T + 11 * 60000)).should.equal(true);
    (await a.revisar(serie(142, 'Flat'), T + 12 * 60000)).should.equal(false);
    (await a.revisar(serie(142, 'Flat'), T + 16 * 60000)).should.equal(true);
    abrir(env[2]).title.should.equal('SIN DATOS hace 16 min');
  });
  it('queda inactivo sin clave o con cifrado invalido', () => {
    (aviso.init({}) === null).should.equal(true);
    (aviso.init({ BARK_CLAVE: 'k' }) === null).should.equal(true);
  });
});
