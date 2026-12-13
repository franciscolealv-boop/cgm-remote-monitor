/* Pantalla de glucosa. JS ES5 a proposito (navegadores viejos). */
(function () {
  var BAJO = 80, ALTO = 180, URG_BAJO = 55, URG_ALTO = 260;
  var VIEJO_MIN = 10;        // mas de esto: aviso rojo "sin datos"
  var REFRESCO_MS = 30000;
  var VENTANA_GRAF_MS = 3 * 3600 * 1000;
  var C_OK = '#30d158', C_AMBAR = '#ff9f0a', C_ROJO = '#ff453a';

  var datos = [];            // [{t:ms, v:mgdl, dir:str}] orden ascendente
  var ultimoOk = 0;          // ultima vez que el servidor respondio bien
  var errorRed = false;
  var $ = function (id) { return document.getElementById(id); };

  function qs(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(window.location.search);
    return m ? m[1] : null;
  }
  var token = qs('token'), secret = qs('secret');

  function colorDe(v) {
    if (v < URG_BAJO || v > URG_ALTO) return C_ROJO;
    if (v < BAJO || v > ALTO) return C_AMBAR;
    return C_OK;
  }

  var FLECHAS = { DoubleUp: '⇈', SingleUp: '↑', FortyFiveUp: '↗', Flat: '→',
    FortyFiveDown: '↘', SingleDown: '↓', DoubleDown: '⇊' };

  function flechaDe(dir, delta) {
    if (FLECHAS[dir]) return FLECHAS[dir];
    if (delta === null) return '';
    if (delta >= 15) return '↑'; if (delta >= 8) return '↗';
    if (delta > -8) return '→'; if (delta > -15) return '↘';
    return '↓';
  }

  function pedir(url, ok, fallo) {
    var x = new XMLHttpRequest();
    if (secret) { url += (url.indexOf('?') < 0 ? '?' : '&') + 'secret=' + secret; }
    else if (token) { url += (url.indexOf('?') < 0 ? '?' : '&') + 'token=' + token; }
    x.open('GET', url, true);
    x.timeout = 15000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      if (x.status === 200) {
        try { ok(JSON.parse(x.responseText)); } catch (e) { fallo('datos ilegibles'); }
      } else { fallo(x.status === 401 || x.status === 403 ? 'sin permiso' : 'sin conexión'); }
    };
    x.ontimeout = function () { fallo('sin conexión'); };
    x.send();
  }

  function cargar() {
    var desde = new Date().getTime() - 24 * 3600 * 1000;
    pedir('/api/v1/entries/sgv.json?count=400&find[date][$gte]=' + desde, function (arr) {
      var out = [], i;
      for (i = 0; i < arr.length; i++) {
        if (arr[i] && typeof arr[i].sgv === 'number' && arr[i].date) {
          out.push({ t: arr[i].date, v: Math.round(arr[i].sgv), dir: arr[i].direction });
        }
      }
      out.sort(function (a, b) { return a.t - b.t; });
      datos = out; ultimoOk = new Date().getTime(); errorRed = false;
      pintar();
    }, function (msg) { errorRed = msg; pintar(); });
  }

  function pintar() {
    var n = datos.length, ahora = new Date().getTime();
    var num = $('numero'), av = $('aviso'), ed = $('edad');
    if (!n) {
      num.innerHTML = '---'; num.style.color = '#8e8e93'; num.style.textShadow = 'none';
      av.className = ''; av.style.display = 'block';
      av.innerHTML = 'SIN DATOS' + (errorRed ? ' (' + errorRed + ')' : '');
      $('flecha').innerHTML = ''; $('delta').innerHTML = ''; ed.innerHTML = '';
      dibujar(); return;
    }
    var ult = datos[n - 1], min = Math.floor((ahora - ult.t) / 60000);
    if (min < 0) min = 0;
    var delta = null;
    if (n > 1) {
      var prev = datos[n - 2], dt = (ult.t - prev.t) / 60000;
      if (dt > 0 && dt <= 15) delta = Math.round((ult.v - prev.v) * 5 / dt);
    }
    num.innerHTML = ult.v; num.style.color = colorDe(ult.v); num.style.textShadow = '0 0 6vmin ' + colorDe(ult.v) + '55';
    $('flecha').innerHTML = flechaDe(ult.dir, delta);
    $('flecha').style.color = colorDe(ult.v);
    $('delta').innerHTML = delta === null ? '' : (delta > 0 ? '+' : (delta < 0 ? '−' : '')) + Math.abs(delta) + ' en 5 min';
    var viejo = min >= VIEJO_MIN;
    ed.innerHTML = min < 1 ? 'ahora' : (viejo ? 'sin datos hace ' : 'hace ') + min + ' min';
    ed.className = viejo ? 'vieja' : '';
    if (viejo) {
      av.className = ''; av.style.display = 'block';
      av.innerHTML = 'SIN DATOS HACE ' + min + ' MIN';
    } else if (errorRed) {
      av.className = 'ambar'; av.style.display = 'block';
      av.innerHTML = 'Sin conexión con el servidor (' + errorRed + ')';
    } else { av.style.display = 'none'; }
    estadisticas(ahora); dibujar();
  }

  function estadisticas(ahora) {
    var i, s = 0, c = 0, ok = 0, mn = 9999, mx = 0, lim = ahora - 24 * 3600 * 1000;
    for (i = 0; i < datos.length; i++) {
      var v = datos[i].v;
      if (datos[i].t < lim) continue;
      c++; s += v; if (v >= BAJO && v <= ALTO) ok++;
      if (v < mn) mn = v; if (v > mx) mx = v;
    }
    $('s-tir').innerHTML = c ? Math.round(ok * 100 / c) + '%' : '--';
    $('s-avg').innerHTML = c ? Math.round(s / c) : '--';
    $('s-min').innerHTML = c ? mn : '--';
    $('s-max').innerHTML = c ? mx : '--';
  }

  function dibujar() {
    var cv = $('cv'), box = $('grafico');
    var dpr = window.devicePixelRatio || 1;
    var w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    cv.width = w * dpr; cv.height = h * dpr;
    var g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    var ahora = new Date().getTime(), t0 = ahora - VENTANA_GRAF_MS;
    var fs = Math.max(11, Math.round(Math.min(w, h) * 0.06));
    var mL = fs * 2.6, mB = fs * 1.6, mT = 4, mR = 6;
    var pw = w - mL - mR, ph = h - mT - mB;
    var i, vmax = 300, vmin = 40;
    for (i = 0; i < datos.length; i++) if (datos[i].t >= t0 && datos[i].v > vmax) vmax = datos[i].v;
    function X(t) { return mL + (t - t0) / VENTANA_GRAF_MS * pw; }
    function Y(v) { return mT + (vmax - v) / (vmax - vmin) * ph; }
    // franja objetivo
    g.fillStyle = 'rgba(48,209,88,0.14)';
    g.fillRect(mL, Y(ALTO), pw, Y(BAJO) - Y(ALTO));
    // lineas y etiquetas
    g.font = fs + 'px Arial'; g.textBaseline = 'middle'; g.textAlign = 'right';
    var marcas = [URG_BAJO, BAJO, ALTO, URG_ALTO];
    for (i = 0; i < marcas.length; i++) {
      g.strokeStyle = (i === 0 || i === 3) ? 'rgba(255,69,58,0.55)' : 'rgba(48,209,88,0.45)';
      g.setLineDash && g.setLineDash([4, 4]);
      g.beginPath(); g.moveTo(mL, Y(marcas[i])); g.lineTo(mL + pw, Y(marcas[i])); g.stroke();
      g.fillStyle = '#8e8e93'; g.fillText(marcas[i], mL - 4, Y(marcas[i]));
    }
    g.setLineDash && g.setLineDash([]);
    // horas
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#8e8e93';
    for (i = 0; i <= 3; i++) {
      var tt = t0 + i * 3600 * 1000, d = new Date(tt);
      g.fillText(i === 3 ? '' : d.getHours() + ':00', X(tt), mT + ph + 3);
    }
    g.fillText('ahora', X(ahora) - fs, mT + ph + 3);
    // puntos
    var r = Math.max(2.5, Math.min(w, h) * 0.014);
    for (i = 0; i < datos.length; i++) {
      var p = datos[i];
      if (p.t < t0) continue;
      g.fillStyle = colorDe(p.v);
      g.beginPath(); g.arc(X(p.t), Y(Math.min(vmax, Math.max(vmin, p.v))), r, 0, Math.PI * 2); g.fill();
    }
  }

  // reloj, fecha y clima: son extras, si fallan no afectan la glucosa
  var DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
  var MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  function dos(n) { return n < 10 ? '0' + n : '' + n; }
  function reloj() {
    var d = new Date();
    $('hora').innerHTML = dos(d.getHours()) + ':' + dos(d.getMinutes());
    $('fecha').innerHTML = DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()];
  }
  function cieloDe(c) {
    if (c === 0) return 'Despejado'; if (c <= 2) return 'Poco nublado'; if (c === 3) return 'Nublado';
    if (c === 45 || c === 48) return 'Niebla'; if (c >= 51 && c <= 57) return 'Llovizna';
    if (c >= 61 && c <= 67) return 'Lluvia'; if (c >= 71 && c <= 77) return 'Nieve';
    if (c >= 80 && c <= 82) return 'Chubascos'; if (c >= 95) return 'Tormenta'; return '';
  }
  var lat = qs('lat') || '-33.45', lon = qs('lon') || '-70.67';  // por defecto Santiago (provisorio)
  function clima() {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&current=temperature_2m,weather_code&timezone=auto', true);
      x.timeout = 15000;
      x.onreadystatechange = function () {
        if (x.readyState !== 4) return;
        if (x.status !== 200) { $('temp').innerHTML = ''; $('cielo').innerHTML = ''; return; }
        try {
          var c = JSON.parse(x.responseText).current;
          $('temp').innerHTML = Math.round(c.temperature_2m) + '\u00B0';
          $('cielo').innerHTML = cieloDe(c.weather_code);
        } catch (e) { $('temp').innerHTML = ''; $('cielo').innerHTML = ''; }
      };
      x.send();
    } catch (e) {}
  }
  window.PANTALLA_CLIMA = function (t, c) { $('temp').innerHTML = t; $('cielo').innerHTML = c; };
  reloj(); setInterval(reloj, 10000);
  if (!qs('demo')) { clima(); setInterval(clima, 900000); }
  window.onresize = dibujar;
  window.onorientationchange = function () { setTimeout(dibujar, 300); };
  // permite pruebas con datos de ejemplo: window.PANTALLA_DEMO(arr)
  window.PANTALLA_DEMO = function (arr) { datos = arr; errorRed = false; pintar(); };
  if (!qs('demo')) { cargar(); setInterval(cargar, REFRESCO_MS); }
  setInterval(pintar, 10000);   // actualiza "hace X min" aunque no lleguen datos
})();
