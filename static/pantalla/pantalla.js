/* Pantalla de glucosa. JS ES5 a proposito (navegadores viejos). */
(function () {
  var BAJO = 80, ALTO = 180, URG_BAJO = 55, URG_ALTO = 260;
  var VIEJO_MIN = 10;        // mas de esto: aviso rojo "sin datos"
  var REFRESCO_MS = 15000;
  var C_OK = '#33ff66', C_AMBAR = '#ffb300', C_ROJO = '#ff3d33';   // se cambian en el tema eva
  var RANGOS = [2, 3, 4, 6, 12, 24, 48, 72];

  var datos = [];            // [{t:ms, v:mgdl, dir:str}] orden ascendente
  var errorRed = false;
  var $ = function (id) { return document.getElementById(id); };
  function qs(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(window.location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }
  var token = qs('token') || guardado('pantalla.token'), secret = null;
  if (qs('token')) {   // se recuerda en el aparato y se quita de la barra de direcciones
    guardar('pantalla.token', token);
    try { window.history.replaceState(null, '', window.location.pathname); } catch (e) {}
  }

  // ---- tema y rango (se recuerdan en el aparato) ----
  function guardado(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function guardar(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  var tema = qs('tema') || guardado('pantalla.tema') || 'redondo';
  if (tema !== 'cristal' && tema !== 'cabina' && tema !== 'estudio' && tema !== 'eva' && tema !== 'hibrido' && tema !== 'redondo') tema = 'redondo';
  var eva = tema === 'eva' || tema === 'hibrido';
  if (eva) { C_OK = '#8cff2e'; C_AMBAR = '#ff8a00'; C_ROJO = '#ff2a4d'; }
  var estiloStats = qs('stats') || guardado('pantalla.stats') || 'anillo';
  if (estiloStats !== 'anillo' && estiloStats !== 'rangos' && estiloStats !== 'barras') estiloStats = 'anillo';
  if (qs('stats')) guardar('pantalla.stats', estiloStats);
  if (qs('tema')) guardar('pantalla.tema', tema);
  var fuente = qs('fuente') || guardado('pantalla.fuente') || 'barlow';
  fuente = 'barlow';
  if (qs('fuente')) guardar('pantalla.fuente', fuente);
  document.body.className = (tema === 'hibrido' ? 'tema-eva tema-hibrido' : (tema === 'redondo' ? 'tema-estudio tema-redondo' : 'tema-' + tema)) + ' f-' + fuente + (qs('diseno') === 'viejo' ? '' : ' d-' + String(qs('diseno') || 'i1').replace(/[^a-z0-9]/g, '') + (/^[fghi][0-9]/.test(String(qs('diseno') || 'i1')) ? ' d-f' : ''));
  var rango = parseInt(qs('horas') || guardado('pantalla.horas') || '3', 10);
  if (RANGOS.indexOf(rango) < 0) rango = 3;

  function pintarRango() {
    var h = '', i;
    for (i = 0; i < RANGOS.length; i++) {
      h += '<span data-h="' + RANGOS[i] + '"' + (RANGOS[i] === rango ? ' class="on"' : '') + '>' + RANGOS[i] + ' h</span>';
    }
    $('rango').innerHTML = h;
  }
  $('rango').onclick = function (e) {
    var el = e.target || e.srcElement, h = el && el.getAttribute ? el.getAttribute('data-h') : null;
    if (!h) return;
    rango = parseInt(h, 10); guardar('pantalla.horas', rango);
    pintarRango(); pintar(); cargar();
  };
  pintarRango();

  function colorDe(v) {
    if (v < URG_BAJO || v > URG_ALTO) return C_ROJO;
    if (v < BAJO || v > ALTO) return C_AMBAR;
    return C_OK;
  }
  function estadoDe(v) { return v < URG_BAJO || v > URG_ALTO ? 'est-rojo' : (v < BAJO || v > ALTO ? 'est-ambar' : 'est-ok'); }

  // ---- flecha de tendencia (SVG girado) ----
  function tendencia(dir, delta) {
    var m = { DoubleUp: [-90, 1], SingleUp: [-90, 0], FortyFiveUp: [-45, 0], Flat: [0, 0],
      FortyFiveDown: [45, 0], SingleDown: [90, 0], DoubleDown: [90, 1] };
    if (m[dir]) return m[dir];
    if (delta === null) return null;
    if (delta >= 15) return [-90, 0]; if (delta >= 8) return [-45, 0];
    if (delta > -8) return [0, 0]; if (delta > -15) return [45, 0];
    return [90, 0];
  }
  function flechaSvg(t, color) {
    if (!t) return '';
    var d = t[1] ? 'M6 32h30M22 18l14 14-14 14M38 18l14 14-14 14' : 'M8 32h40M34 18l14 14-14 14';
    return '<svg viewBox="0 0 64 64" style="-webkit-transform:rotate(' + t[0] + 'deg);transform:rotate(' + t[0] + 'deg)"><path d="' + d +
      '" fill="none" stroke="' + color + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  // ---- datos ----
  function pedir(url, ok, fallo) {
    var x = new XMLHttpRequest();
    if (secret) { url += (url.indexOf('?') < 0 ? '?' : '&') + 'secret=' + encodeURIComponent(secret); }
    else if (token) { url += (url.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(token); }
    x.open('GET', url, true);
    x.timeout = 15000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      if (x.status === 200) {
        try { ok(JSON.parse(x.responseText)); } catch (e) { fallo('datos ilegibles'); }
      } else {
        if ((x.status === 401 || x.status === 403) && acceso.activa) { token = null; guardar('pantalla.token', ''); mostrarAcceso(''); }
        fallo(x.status === 401 || x.status === 403 ? 'sin permiso' : 'sin conexión');
      }
    };
    x.ontimeout = function () { fallo('sin conexión'); };
    x.send();
  }
  function cargar() {
    // antes pedia 400 lecturas fijas: con una lectura por minuto las vistas de 12 h y 24 h quedaban cortas
    var h = Math.max(6, rango), desde = new Date().getTime() - (h + 0.5) * 3600 * 1000, cant = Math.min(4700, Math.ceil(h * 62) + 40);
    pedir('/api/v1/entries/sgv.json?count=' + cant + '&find[date][$gte]=' + desde, function (arr) {
      var out = [], i;
      for (i = 0; i < arr.length; i++) {
        if (arr[i] && typeof arr[i].sgv === 'number' && arr[i].date) {
          out.push({ t: arr[i].date, v: Math.round(arr[i].sgv), dir: arr[i].direction });
        }
      }
      out.sort(function (a, b) { return a.t - b.t; });
      datos = out; errorRed = false;
      pintar();
    }, function (msg) { errorRed = msg; pintar(); });
  }

  function pintar() {
    var n = datos.length, ahora = new Date().getTime();
    var num = $('numero'), av = $('aviso'), ed = $('edad');
    if (!n) {
      document.title = 'Sin datos'; num.innerHTML = '---'; num.style.color = '#f2f2f7'; 
      $('app').className = ''; estadoMecha('nada');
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
    var col = colorDe(ult.v);
    num.innerHTML = ult.v; num.style.color = col;
    $('flecha').innerHTML = flechaSvg(tendencia(ult.dir, delta), col);
    $('delta').innerHTML = delta === null ? '' : (delta > 0 ? '+' : (delta < 0 ? '−' : '')) + Math.abs(delta) + ' en 5 min';
    $('info').setAttribute('data-delta', $('delta').innerHTML);
    var viejo = min >= VIEJO_MIN;
    var tn = tendencia(ult.dir, delta), fl = '';
    if (tn) { var a = tn[0]; fl = a === -90 ? '\u2191' : (a === -45 ? '\u2197' : (a === 0 ? '\u2192' : (a === 45 ? '\u2198' : '\u2193'))); if (tn[1]) fl += fl; }
    document.title = ult.v + ' ' + fl + (viejo ? ' (' + min + ' min)' : '');
    ed.innerHTML = min < 1 ? 'ahora' : (viejo ? 'sin datos hace ' : 'hace ') + min + ' min';
    ed.className = viejo ? 'vieja' : '';
    $('app').className = estadoDe(ult.v);
    estadoMecha(viejo ? 'nada' : estadoDe(ult.v).substr(4));
    if (viejo) {
      av.className = ''; av.style.display = 'block';
      av.innerHTML = 'SIN DATOS HACE ' + min + ' MIN';
    } else if (errorRed) {
      av.className = 'ambar'; av.style.display = 'block';
      av.innerHTML = 'Sin conexión con el servidor (' + errorRed + ')';
    } else { av.style.display = 'none'; }
    estadisticas(ahora); ajustarNumero(); dibujar(); modoNoche();
  }

  // ---- mascota: centinela original (solo decoracion; nunca tapa la lectura) ----
  var MECHA = '<svg viewBox="0 0 80 80"><g class="mb"><g class="ants"><line x1="28" y1="15" x2="25" y2="6" stroke="#8c5cff" stroke-width="2" stroke-linecap="round"/><line x1="52" y1="15" x2="55" y2="6" stroke="#8c5cff" stroke-width="2" stroke-linecap="round"/><circle class="pt" cx="25" cy="5" r="2.6"/><circle class="pt" cx="55" cy="5" r="2.6"/></g>' +
    '<path d="M12 72q0-16 28-16t28 16z" fill="#1d0f38" stroke="#8c5cff" stroke-width="2"/><circle class="pecho" cx="40" cy="65" r="3.6"/>' +
    '<rect x="15" y="14" width="50" height="36" rx="10" fill="#1d0f38" stroke="#8c5cff" stroke-width="2"/><path d="M22 18h36" stroke="#3d2272" stroke-width="2" stroke-linecap="round"/>' +
    '<rect class="ojo" x="21" y="27" width="38" height="9" rx="4.5"/><path d="M22 43h8M50 43h8" stroke="#ff8a00" stroke-width="2.4" stroke-linecap="round"/></g>' +
    '<text class="zz" x="60" y="22" font-size="11" fill="#a98bff">z</text></svg><span class="mt"></span>';
  var ST = 'fill="#1d0f38" stroke="#8c5cff" stroke-width="1.6"', ST2 = 'fill="#2a1650" stroke="#8c5cff" stroke-width="1.6"';
  function brazo(x, cls) {
    return '<g class="br ' + cls + '"><rect x="' + (x - 4) + '" y="44" width="8" height="16" rx="3" ' + ST + '/><rect x="' + (x - 4.5) + '" y="60" width="9" height="14" rx="3" ' + ST2 + '/>' +
      '<circle cx="' + x + '" cy="77" r="5" ' + ST + '/><rect x="' + (x - 3) + '" y="64" width="6" height="2.5" rx="1" fill="#ff8a00"/></g>';
  }
  function pierna(x) {
    return '<rect x="' + x + '" y="78" width="9" height="22" rx="3" ' + ST + '/><rect x="' + (x - .5) + '" y="100" width="10" height="18" rx="3" ' + ST2 + '/>' +
      '<rect x="' + (x + 1.5) + '" y="106" width="6" height="2.5" rx="1" fill="#ff8a00"/>';
  }
  var MECHAG = '<svg viewBox="0 0 64 128"><g class="cuerpo">' + pierna(21) + pierna(34) +
    '<path d="M17 118h16v6H15z" ' + ST + '/><path d="M47 118H31v6h18z" ' + ST + '/>' +
    '<rect x="20" y="70" width="24" height="8" rx="2" ' + ST2 + '/><rect x="22" y="64" width="20" height="6" rx="2" ' + ST + '/>' +
    brazo(16, 'bi') + brazo(48, 'bd') +
    '<path d="M18 36h28l-3 28H21z" ' + ST + '/><path d="M24 40h16M24 58h16" stroke="#3d2272" stroke-width="1.4"/><circle class="pecho" cx="32" cy="49" r="4.2"/>' +
    '<circle cx="16" cy="40" r="6" ' + ST2 + '/><circle cx="48" cy="40" r="6" ' + ST2 + '/>' +
    '<rect x="28" y="31" width="8" height="5" ' + ST2 + '/>' +
    '<g class="cab"><path d="M20 14l-7-6v15l7-2z" ' + ST + '/><path d="M44 14l7-6v15l-7-2z" ' + ST + '/>' +
    '<rect x="20" y="8" width="24" height="24" rx="9" ' + ST + '/><rect class="ojo" x="23" y="17" width="18" height="5" rx="2.5"/><path d="M24 27h5M35 27h5" stroke="#ff8a00" stroke-width="1.6" stroke-linecap="round"/></g></g>' +
    '<text class="zz" x="46" y="12" font-size="11" fill="#a98bff">z</text></svg>';
  $('mechag').innerHTML = MECHAG;
  if (qs('mecha') === 'completo') document.body.className += ' mecha-g';
  if (qs('mecha') === 'mini') document.body.className += ' mecha-p';
  $('mecha').innerHTML = MECHA;
  var TXT = { ok: 'EN RANGO', ambar: 'ALERTA', rojo: 'URGENTE', nada: 'SIN SEÑAL' };
  function estadoMecha(k) { $('mechag').className = 'm-' + k; $('mecha').className = 'tarjeta m-' + k; $('mecha').lastChild.innerHTML = TXT[k]; }
  estadoMecha('nada');

  // ---- indicadores de abajo ----
  var PCT = function (v) { return Math.max(0, Math.min(100, (v - 40) / 260 * 100)); };
  function escala(v, c) {   // mini escala 40-300 con las zonas y un marcador
    return '<div class="esc"><i class="e1"></i><i class="e2"></i><i class="e3"></i><i class="e4"></i><i class="e5"></i><u style="left:' + PCT(v).toFixed(1) + '%;background:' + c + '"></u></div>';
  }
  function anillo(pct, col) {
    var C = 263.9, off = C * (1 - pct / 100);
    return '<div class="ani"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="9"/>' +
      '<circle class="arco" cx="50" cy="50" r="42" fill="none" stroke="' + col + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + C + '" stroke-dashoffset="' + off.toFixed(1) +
      '" transform="rotate(-90 50 50)"/></svg><b>' + Math.round(pct) + '<small>%</small></b></div>';
  }
  function flechita(sube, col) {
    return '<svg class="fl" viewBox="0 0 20 20"><path d="' + (sube ? 'M4 13l6-7 6 7' : 'M4 7l6 7 6-7') + '" fill="none" stroke="' + col + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function estadisticas(ahora) {
    var i, s = 0, c = 0, ok = 0, mn = 9999, mx = 0, lim = ahora - rango * 3600 * 1000, z = [0, 0, 0, 0, 0];
    for (i = 0; i < datos.length; i++) {
      var v = datos[i].v;
      if (datos[i].t < lim) continue;
      c++; s += v; if (v >= BAJO && v <= ALTO) ok++;
      z[v < URG_BAJO ? 0 : (v < BAJO ? 1 : (v <= ALTO ? 2 : (v <= URG_ALTO ? 3 : 4)))]++;
      if (v < mn) mn = v; if (v > mx) mx = v;
    }
    var el = $('stats'), h = '';
    if (!c) { el.innerHTML = ''; return; }
    var tir = ok * 100 / c, avg = Math.round(s / c);
    var ctir = tir >= 70 ? C_OK : (tir >= 50 ? C_AMBAR : C_ROJO);
    var tile = function (cls, inner) { return '<div class="st tarjeta ' + cls + '">' + inner + '</div>'; };
    var cavg = colorDe(avg), cmn = colorDe(mn), cmx = colorDe(mx);
    var estilo = estiloStats;
    if (window.innerWidth > window.innerHeight && !qs('stats') && !guardado('pantalla.stats')) estilo = 'rico';   // horizontal: cuatro tiles iguales y con detalle
    if (estilo === 'rico') {
      var rgba = function (hx, a) { var n = parseInt(hx.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; };
      var sv = function (d, extra) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + d + (extra || '') + '</svg>'; };
      var I_DIANA = sv('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.6"/>', '<circle cx="12" cy="12" r="1.2" fill="currentColor"/>');
      var I_PROM = sv('<path d="M3 12c3-6 6-6 9 0s6 6 9 0"/>');
      var I_MIN = sv('<path d="M5 8l7 7 7-7"/><path d="M5 20h14"/>');
      var I_MAX = sv('<path d="M5 16l7-7 7 7"/><path d="M5 4h14"/>');
      var rico = function (icono, nombre, col, cuerpo) {
        return '<div class="st tarjeta rico" style="border-top-color:' + col + ';background-image:-webkit-linear-gradient(top,' + rgba(col, 0.16) + ',rgba(0,0,0,0) 62%);background-image:linear-gradient(to bottom,' + rgba(col, 0.16) + ',rgba(0,0,0,0) 62%)">' +
          '<div class="wm" style="color:' + col + '">' + icono + '</div>' +
          '<div class="cab"><span class="ins" style="background:' + rgba(col, 0.2) + ';color:' + col + '">' + icono + '</span><span class="l">' + nombre + ' <small class="p7">' + etiqSem + '</small>' + '</span></div>' + cuerpo + '</div>';
      };
      var usaH = false;   // los tiles siguen el filtro de horas del grafico
      var primero = datos.length ? datos[0].t : ahora, horas = Math.min(rango, Math.max(0.05, (ahora - Math.max(primero, lim)) / 3600000));
      var etiqSem = rango + ' h';
      if (usaH) {
        avg = Math.round(historico.suma / historico.n); cavg = colorDe(avg);
        var sem = historico.sem && historico.sem.n > 0 ? historico.sem : historico;
        z = sem.z; c = sem.n; tir = z[2] * 100 / c;
        horas = Math.max(0.05, Math.min(168, ((sem.hasta || ahora) - Math.max(sem.desde, ahora - 7 * 86400000)) / 3600000));
        etiqSem = historico.sem && historico.sem.n > 0 ? '7 días' : '';
      }
      var txtTiempo = function (p) {
        var mins = Math.round(p / 100 * horas * 60), hh = Math.floor(mins / 60), mm = mins % 60, dd = Math.floor(hh / 24);
        if (dd >= 2) return dd + ' d ' + (hh % 24) + ' h';
        return (hh ? hh + ' h ' : '') + mm + ' min';
      };
      var pBajo = (z[0] + z[1]) * 100 / c, pAlto = (z[3] + z[4]) * 100 / c, pOk = tir;
      var cBajo = z[0] * 4 >= (z[0] + z[1]) && z[0] ? C_ROJO : C_AMBAR, cAlto = z[4] * 4 >= (z[3] + z[4]) && z[4] ? C_ROJO : C_AMBAR;
      var pct = function (p) { return p > 0 && p < 1 ? '<1' : Math.round(p); };
      var zona = function (p, col) {
        return '<div class="v" style="color:' + col + '">' + pct(p) + '<small>%</small></div><div class="tz">' + txtTiempo(p) + '</div>' +
          '<div class="esc"><i class="rel" style="width:' + Math.max(1, Math.round(p)) + '%;background:' + col + '"></i></div>';
      };
      var variante = qs('rango') || 'd';
      var cuerpoRango = function () {
        var v = '<div class="v" style="color:' + C_OK + '">' + pct(pOk) + '<small>%</small></div><div class="tz">' + txtTiempo(pOk) + '</div>';
        if (variante === 'b') return '<div class="anz anz-g"><div class="ani">' + anillo(pOk, C_OK).replace(/^<div class="ani">/, '').replace(/<b>.*<\/b><\/div>$/, '') + '<b>' + pct(pOk) + '<small>%</small></b></div></div><div class="tz">' + txtTiempo(pOk) + '</div>';
        if (variante === 'c') {
          var C2 = 125.7, off = C2 * (1 - pOk / 100);
          return '<div class="gau"><svg viewBox="0 0 100 54"><path d="M8 50A42 42 0 0 1 92 50" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="9" stroke-linecap="round"/><path class="arco" d="M8 50A42 42 0 0 1 92 50" fill="none" stroke="' + C_OK + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + C2 + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg><div class="v" style="color:' + C_OK + '">' + pct(pOk) + '<small>%</small></div></div><div class="tz">' + txtTiempo(pOk) + '</div>';
        }
        if (variante === 'd') {
          var cols = [C_ROJO, C_AMBAR, C_OK, C_AMBAR, C_ROJO], seg = '', q;
          for (q = 0; q < 5; q++) if (z[q]) seg += '<i style="width:' + (z[q] * 100 / c).toFixed(1) + '%;background:' + cols[q] + '"></i>';
          return v + '<div class="apil2">' + seg + '</div>';
        }
        return v + '<div class="esc"><i class="rel" style="width:' + Math.max(1, Math.round(pOk)) + '%;background:' + C_OK + '"></i></div>';
      };
      h = rico(I_MIN, 'Bajo', cBajo, zona(pBajo, cBajo)) +
        rico(I_DIANA, 'En rango', C_OK, cuerpoRango()) +
        rico(I_MAX, 'Alto', cAlto, zona(pAlto, cAlto)) +
        rico(I_PROM, 'Promedio', cavg, '<div class="v" style="color:' + cavg + '">' + avg + '</div><div class="tz">' + (usaH ? 'desde ' + new Date(historico.desde).getDate() + ' ' + MESES[new Date(historico.desde).getMonth()] : rango + ' h') + '</div>' + escala(avg, cavg));
    } else if (estilo === 'anillo') {
      h = tile('t-ani', anillo(tir, ctir) + '<div class="l">EN RANGO<br>24 H</div>') +
        tile('', '<div class="v">' + avg + '</div><div class="l">PROMEDIO</div>' + escala(avg, cavg)) +
        tile('', '<div class="v" style="color:' + cmn + '">' + flechita(false, cmn) + mn + '</div><div class="l">MÍNIMO</div>') +
        tile('', '<div class="v" style="color:' + cmx + '">' + flechita(true, cmx) + mx + '</div><div class="l">MÁXIMO</div>');
    } else if (estilo === 'barras') {
      h = tile('', '<div class="v">' + Math.round(tir) + '<small>%</small></div><div class="l">RANGO 24H</div><div class="esc"><i class="rel" style="width:' + tir.toFixed(0) + '%;background:' + ctir + '"></i></div>') +
        tile('', '<div class="v">' + avg + '</div><div class="l">PROMEDIO</div>' + escala(avg, cavg)) +
        tile('', '<div class="v">' + mn + '</div><div class="l">MÍNIMO</div>' + escala(mn, cmn)) +
        tile('', '<div class="v">' + mx + '</div><div class="l">MÁXIMO</div>' + escala(mx, cmx));
    } else {   // rangos: barra apilada con el tiempo en cada zona
      var cols = [C_ROJO, C_AMBAR, C_OK, C_AMBAR, C_ROJO], seg = '';
      for (i = 0; i < 5; i++) if (z[i]) seg += '<i style="width:' + (z[i] * 100 / c).toFixed(1) + '%;background:' + cols[i] + '"></i>';
      var bajos = Math.round((z[0] + z[1]) * 100 / c), altos = Math.round((z[3] + z[4]) * 100 / c);
      h = tile('t-ran', '<div class="rt"><b style="color:' + ctir + '">' + Math.round(tir) + '%</b><span>EN RANGO 24 H</span></div><div class="apil">' + seg + '</div>' +
        '<div class="rl"><span style="color:' + C_AMBAR + '">' + bajos + '% bajo</span><span style="color:' + C_AMBAR + '">' + altos + '% alto</span></div>') +
        tile('t-peq', '<div class="v">' + avg + '</div><div class="l">PROMEDIO</div>') +
        tile('t-peq', '<div class="v" style="color:' + cmn + '">' + mn + '</div><div class="l">MÍNIMO</div>') +
        tile('t-peq', '<div class="v" style="color:' + cmx + '">' + mx + '</div><div class="l">MÁXIMO</div>');
    }
    el.innerHTML = h;
  }

  // ---- grafico ----
  function preparar(cv, box) {
    var dpr = window.devicePixelRatio || 1, w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return null;
    cv.width = w * dpr; cv.height = h * dpr;
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    return { g: g, w: w, h: h };
  }
  // pronostico AR2 (mismo metodo que Nightscout): dos escenarios, alto y bajo, a 30 min
  function pronosticoAr2() {
    var n = datos.length, i, u, pv = null, y0, y1, k, y, out = [], CONO = [0.020, 0.041, 0.061, 0.081, 0.099, 0.116];
    if (n < 2) return null;
    u = datos[n - 1];
    if (new Date().getTime() - u.t > 10 * 60000) return null;
    for (i = n - 2; i >= 0; i--) { if (u.t - datos[i].t >= 4 * 60000) { pv = datos[i]; break; } }
    if (!pv || u.t - pv.t > 9 * 60000) return null;
    y0 = Math.log(pv.v / 140); y1 = Math.log(u.v / 140);
    for (k = 0; k < 6; k++) {
      y = -0.723 * y0 + 1.716 * y1; y0 = y1; y1 = y;
      out.push({ t: u.t + (k + 1) * 300000, m: Math.min(400, Math.max(36, 140 * Math.exp(y))),
        lo: Math.min(400, Math.max(36, 140 * Math.exp(y - 2 * CONO[k]))), hi: Math.min(400, Math.max(36, 140 * Math.exp(y + 2 * CONO[k]))) });
    }
    return { u: u, p: out };
  }
  var geo = null, etTimer = 0;
  function ocultarEt() { $('etiqueta').style.display = 'none'; $('etpunto').style.display = 'none'; }
  function mostrarEt(clientX) {
    if (!geo) return;
    var r = $('grafico').getBoundingClientRect(), x = clientX - r.left, i, best = -1, bd = 1e12, d, p, t;
    t = geo.t0 + (x - geo.mL) / geo.pw * geo.ventana;
    for (i = 0; i < geo.pts.length; i++) { d = Math.abs(geo.pts[i].t - t); if (d < bd) { bd = d; best = i; } }
    if (best < 0) return;
    p = geo.pts[best];
    var px = geo.mL + (p.t - geo.t0) / geo.ventana * geo.pw;
    var vv = Math.min(geo.vmax, Math.max(geo.vmin, p.v));
    var py = geo.mT + (geo.vmax - vv) / (geo.vmax - geo.vmin) * geo.ph;
    var dt = new Date(p.t), hh = dt.getHours(), mm = dt.getMinutes(), ago = Math.round((new Date().getTime() - p.t) / 60000);
    var e = $('etiqueta'), pt = $('etpunto'), c = colorDe(p.v);
    e.innerHTML = '<b style="color:' + c + '">' + p.v + '</b> mg/dl<br>' + hh + ':' + (mm < 10 ? '0' : '') + mm + ' \u00b7 hace ' + (ago < 1 ? '<1' : ago) + ' min';
    pt.style.left = (px - 6) + 'px'; pt.style.top = (py - 6) + 'px'; pt.style.borderColor = c; pt.style.display = 'block';
    e.style.display = 'block';
    var ew = e.offsetWidth, eh = e.offsetHeight, bw = r.width;
    var ex = px - ew / 2; if (ex < 2) ex = 2; if (ex + ew > bw - 2) ex = bw - ew - 2;
    var ey = py - eh - 14; if (ey < 2) ey = py + 14;
    e.style.left = ex + 'px'; e.style.top = ey + 'px';
  }
  (function () {
    var g = $('grafico');
    function t(ev) { var tt = ev.touches && ev.touches[0] ? ev.touches[0] : ev; return tt.clientX; }
    function temp() { if (etTimer) clearTimeout(etTimer); etTimer = setTimeout(ocultarEt, 5000); }
    g.addEventListener('mousemove', function (ev) { if (etTimer) { clearTimeout(etTimer); etTimer = 0; } mostrarEt(ev.clientX); }, false);
    g.addEventListener('mouseleave', ocultarEt, false);
    g.addEventListener('touchstart', function (ev) { mostrarEt(t(ev)); temp(); }, false);
    g.addEventListener('touchmove', function (ev) { mostrarEt(t(ev)); temp(); }, false);
    g.addEventListener('click', function (ev) { mostrarEt(ev.clientX); temp(); }, false);
  })();
  function dibujar() {
    var box = $('grafico'), P = preparar($('cv'), box);
    barra();
    if (!P) return;
    var g = P.g, w = P.w, h = P.h, i;
    var ahora = new Date().getTime(), ventana = rango * 3600 * 1000, t0 = ahora - ventana;
    var fc = rango <= 6 ? pronosticoAr2() : null, vt = ventana + (fc ? 30 * 60000 : 0);
    var fs = Math.max(11, Math.round(Math.min(w, h) * 0.055));
    var mL = fs * 2.7, mB = fs * 1.7, mT = fs * 2.4, mR = fs * 0.9;
    if (w > h * 1.6) mT = fs * 1.3;
    var pw = w - mL - mR, ph = h - mT - mB;
    var vmax = 300, vmin = 40, pts = [];
    for (i = 0; i < datos.length; i++) if (datos[i].t >= t0) { pts.push(datos[i]); if (datos[i].v > vmax) vmax = datos[i].v; if (datos[i].v < vmin + 5) vmin = datos[i].v - 5; }
    if (fc) { for (i = 0; i < fc.p.length; i++) { if (fc.p[i].hi > vmax) vmax = fc.p[i].hi; if (fc.p[i].lo < vmin + 5) vmin = fc.p[i].lo - 5; } }
    function X(t) { return mL + (t - t0) / vt * pw; }
    function Y(v) { v = Math.min(vmax, Math.max(vmin, v)); return mT + (vmax - v) / (vmax - vmin) * ph; }
    var cabina = tema === 'cabina' || eva, estudio = tema === 'estudio';

    // franja objetivo
    var gb = g.createLinearGradient(0, Y(ALTO), 0, Y(BAJO));
    if (estudio) { gb.addColorStop(0, 'rgba(48,209,88,0.10)'); gb.addColorStop(1, 'rgba(48,209,88,0.10)'); }
    else if (eva) { gb.addColorStop(0, 'rgba(140,255,46,0.16)'); gb.addColorStop(1, 'rgba(140,255,46,0.05)'); }
    else { gb.addColorStop(0, 'rgba(48,209,88,0.20)'); gb.addColorStop(1, 'rgba(48,209,88,0.07)'); }
    g.fillStyle = gb; g.fillRect(mL, Y(ALTO), pw, Y(BAJO) - Y(ALTO));
    // lineas y etiquetas Y
    g.font = '500 ' + fs + 'px ' + (document.body.currentStyle ? 'Arial' : window.getComputedStyle(document.body).fontFamily); g.textBaseline = 'middle'; g.textAlign = 'right';
    var marcas = [URG_BAJO, BAJO, ALTO, URG_ALTO], lc = eva ? '#a98bff' : (cabina ? '#5fb6cc' : '#f2f2f7');
    for (i = 0; i < marcas.length; i++) {
      var urg = (i === 0 || i === 3);
      g.strokeStyle = urg ? 'rgba(255,69,58,0.45)' : (eva ? 'rgba(140,255,46,0.4)' : 'rgba(48,209,88,0.42)');
      g.lineWidth = 1;
      if (g.setLineDash) g.setLineDash(urg ? [3, 5] : []);
      g.beginPath(); g.moveTo(mL, Y(marcas[i])); g.lineTo(mL + pw, Y(marcas[i])); g.stroke();
      g.fillStyle = lc; g.fillText(marcas[i], mL - fs * 0.5, Y(marcas[i]));
    }
    if (g.setLineDash) g.setLineDash([]);
    // eje X segun el rango
    var pasos = [0.5, 1, 2, 3, 4, 6, 12], paso = 12, pi2;
    for (pi2 = 0; pi2 < pasos.length; pi2++) { if (pw * pasos[pi2] * 3600000 / vt >= fs * 4.4) { paso = pasos[pi2]; break; } }
    var pm = paso * 3600 * 1000, d0 = new Date(t0);
    var primera = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), d0.getHours(), 0, 0, 0).getTime();
    while (primera < t0) primera += 3600 * 1000;
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = lc;
    var tt, dd, lab;
    for (tt = primera; tt <= ahora - pm * 0.35; tt += 3600 * 1000) {
      dd = new Date(tt);
      if (paso >= 1 && dd.getHours() % paso !== 0) continue;
      if (paso < 1 && false) continue;
      lab = dd.getHours() + ':' + (dd.getMinutes() < 10 ? '0' : '') + dd.getMinutes();
      g.strokeStyle = eva ? 'rgba(150,100,255,0.16)' : 'rgba(255,255,255,0.05)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(tt), mT); g.lineTo(X(tt), mT + ph); g.stroke();
      if (X(ahora) - X(tt) > fs * 4.6) g.fillText(dd.getHours() + ':00', X(tt), mT + ph + fs * 0.45);
      if (paso < 1 && X(ahora) - X(tt + 1800000) > fs * 4.6) {
        g.fillText(dd.getHours() + ':30', X(tt + 1800000), mT + ph + fs * 0.45);
      }
    }
    g.textAlign = 'center'; g.fillText('ahora', Math.min(X(ahora), mL + pw - fs * 1.2), mT + ph + fs * 0.45);

    geo = pts.length ? { pts: pts, t0: t0, ventana: vt, mL: mL, pw: pw, mT: mT, ph: ph, vmax: vmax, vmin: vmin } : null;
    if (!pts.length) { $('pulso').style.display = 'none'; ocultarEt(); return; }
    // gradiente vertical por rango de valor
    var gl = g.createLinearGradient(0, mT, 0, mT + ph);
    function pos(v) { var o = (vmax - v) / (vmax - vmin); return o < 0 ? 0 : (o > 1 ? 1 : o); }
    var st = [[vmax, C_ROJO], [URG_ALTO, C_ROJO], [URG_ALTO - 8, C_AMBAR], [ALTO + 8, C_AMBAR], [ALTO - 6, C_OK],
      [BAJO + 6, C_OK], [BAJO - 4, C_AMBAR], [URG_BAJO + 4, C_AMBAR], [URG_BAJO - 3, C_ROJO], [vmin, C_ROJO]];
    for (i = 0; i < st.length; i++) gl.addColorStop(pos(st[i][0]), st[i][1]);
    // trazos continuos (se corta si falta mas de 15 min)
    var segs = [], seg = [];
    for (i = 0; i < pts.length; i++) {
      if (seg.length && pts[i].t - seg[seg.length - 1].t > 15 * 60000) { segs.push(seg); seg = []; }
      seg.push(pts[i]);
    }
    segs.push(seg);
    function trazo(s) {
      var k;
      g.moveTo(X(s[0].t), Y(s[0].v));
      if (s.length === 1) { g.lineTo(X(s[0].t) + 0.1, Y(s[0].v)); return; }
      for (k = 1; k < s.length - 1; k++) {
        g.quadraticCurveTo(X(s[k].t), Y(s[k].v), (X(s[k].t) + X(s[k + 1].t)) / 2, (Y(s[k].v) + Y(s[k + 1].v)) / 2);
      }
      g.lineTo(X(s[s.length - 1].t), Y(s[s.length - 1].v));
    }
    var lw = estudio ? Math.max(1.6, fs * 0.16) : Math.max(2.5, fs * 0.3);
    var si;
    if (!estudio) {   // relleno bajo la curva
      g.globalAlpha = cabina ? 0.16 : 0.24; g.fillStyle = gl;
      for (si = 0; si < segs.length; si++) {
        if (segs[si].length < 2) continue;
        g.beginPath(); trazo(segs[si]);
        g.lineTo(X(segs[si][segs[si].length - 1].t), mT + ph); g.lineTo(X(segs[si][0].t), mT + ph); g.closePath(); g.fill();
      }
      g.globalAlpha = 1;
    }
    g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = gl; g.lineWidth = lw;
    if (!estudio) { g.shadowColor = eva ? 'rgba(140,255,46,0.5)' : 'rgba(120,220,160,0.55)'; g.shadowBlur = fs * (cabina ? 0.9 : 0.7); }
    for (si = 0; si < segs.length; si++) { g.beginPath(); trazo(segs[si]); g.stroke(); }
    g.shadowBlur = 0; g.shadowColor = 'transparent';
    // puntos en rangos cortos (cabina) para ver cada lectura
    if (cabina && rango <= 4) {
      for (i = 0; i < pts.length; i++) {
        g.fillStyle = colorDe(pts[i].v); g.beginPath(); g.arc(X(pts[i].t), Y(pts[i].v), lw * 0.9, 0, Math.PI * 2); g.fill();
      }
    }
    // pronostico AR2: dos escenarios punteados y sutiles
    if (fc && g.setLineDash) {
      var fk, ptsF = fc.p, ux = X(fc.u.t), uy = Y(fc.u.v);
      g.save();
      g.globalAlpha = 0.10; g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(ux, uy);
      for (fk = 0; fk < ptsF.length; fk++) g.lineTo(X(ptsF[fk].t), Y(ptsF[fk].hi));
      for (fk = ptsF.length - 1; fk >= 0; fk--) g.lineTo(X(ptsF[fk].t), Y(ptsF[fk].lo));
      g.closePath(); g.fill();
      g.globalAlpha = 0.75; g.strokeStyle = '#f2f2f7'; g.lineWidth = Math.max(1.5, fs * 0.13); g.lineCap = 'round'; g.setLineDash([fs * 0.25, fs * 0.5]);
      var sc, key = ['hi', 'lo'];
      for (sc = 0; sc < 2; sc++) {
        g.beginPath(); g.moveTo(ux, uy);
        for (fk = 0; fk < ptsF.length; fk++) g.lineTo(X(ptsF[fk].t), Y(ptsF[fk][key[sc]]));
        g.stroke();
      }
      g.restore();
    }
    // ultima lectura con halo
    var u = pts[pts.length - 1], cx = X(u.t), cy = Y(u.v), c = colorDe(u.v);
    g.fillStyle = c; g.globalAlpha = 0.22; g.beginPath(); g.arc(cx, cy, lw * 3.4, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1; g.beginPath(); g.arc(cx, cy, lw * 1.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.2, lw * 0.4); g.stroke();
    var pu = $('pulso'); pu.style.left = (cx - 9) + 'px'; pu.style.top = (cy - 9) + 'px'; pu.style.borderColor = c; pu.style.display = (ahora - u.t < 15 * 60000) ? 'block' : 'none';
  }

  // barra de escala (solo tema cabina)
  function barra() {
    if (tema !== 'cabina' || !datos.length) return;
    var cv = $('barra'), P = preparar(cv, cv);
    if (!P) return;
    var g = P.g, w = P.w, h = P.h, vmin = 40, vmax = 300;
    function X(v) { v = Math.min(vmax, Math.max(vmin, v)); return (v - vmin) / (vmax - vmin) * (w - h) + h / 2; }
    var z = [[vmin, URG_BAJO, C_ROJO], [URG_BAJO, BAJO, C_AMBAR], [BAJO, ALTO, C_OK], [ALTO, URG_ALTO, C_AMBAR], [URG_ALTO, vmax, C_ROJO]], i;
    g.globalAlpha = 0.55;
    for (i = 0; i < z.length; i++) { g.fillStyle = z[i][2]; g.fillRect(X(z[i][0]), h * 0.3, X(z[i][1]) - X(z[i][0]) - 2, h * 0.4); }
    g.globalAlpha = 1;
    var v = datos[datos.length - 1].v, c = colorDe(v);
    g.shadowColor = c; g.shadowBlur = h * 0.9; g.fillStyle = '#fff';
    g.beginPath(); g.arc(X(v), h / 2, h * 0.34, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0; g.strokeStyle = c; g.lineWidth = h * 0.12; g.stroke();
  }

  // ---- reloj, fecha, semana y clima: extras; si fallan no afectan la glucosa ----
  var DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
  var DIAS1 = ['DOM','LUN','MAR','MIÉ','JUE','VIE','SÁB'];
  var MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  function dos(n) { return n < 10 ? '0' + n : '' + n; }
  var FRASES = [
    ['Lo que no es útil para el enjambre, tampoco es útil para la abeja.', 'Marco Aurelio'],
    ['Si algo te resulta difícil, no pienses que es imposible para el ser humano.', 'Marco Aurelio'],
    ['La mejor venganza es no parecerse a quien causó el daño.', 'Marco Aurelio'],
    ['Muy poco se necesita para vivir una vida feliz.', 'Marco Aurelio'],
    ['Deja de discutir cómo debe ser un buen hombre. Sé uno.', 'Marco Aurelio'],
    ['Si no es correcto, no lo hagas; si no es verdad, no lo digas.', 'Marco Aurelio'],
    ['Ama a las personas con las que el destino te une, pero hazlo con todo tu corazón.', 'Marco Aurelio'],
    ['No actúes como si fueras a vivir diez mil años. Mientras puedas, sé bueno.', 'Marco Aurelio'],
    ['El alma se tiñe con el color de sus pensamientos.', 'Marco Aurelio'],
    ['Mira hacia dentro: ahí está la fuente del bien, siempre lista para brotar si sigues cavando.', 'Marco Aurelio'],
    ['Al amanecer, cuando te cueste levantarte, piensa: me despierto para hacer el trabajo de un ser humano.', 'Marco Aurelio'],
    ['Elimina la opinión «me han hecho daño» y habrás eliminado el daño.', 'Marco Aurelio'],
    ['A nadie le sucede nada que no esté en su naturaleza soportar.', 'Marco Aurelio'],
    ['Lo que se interpone en el camino se convierte en el camino.', 'Marco Aurelio'],
    ['No es que tengamos poco tiempo, sino que perdemos mucho.', 'Séneca'],
    ['Sufrimos más a menudo en la imaginación que en la realidad.', 'Séneca'],
    ['Mientras aplazamos la vida, ella pasa.', 'Séneca'],
    ['No hay viento favorable para quien no sabe a qué puerto se dirige.', 'Séneca'],
    ['Los hombres aprenden mientras enseñan.', 'Séneca'],
    ['Hay más cosas que nos asustan que las que nos oprimen.', 'Séneca'],
    ['La vida, si sabes usarla, es larga.', 'Séneca'],
    ['No es pobre quien tiene poco, sino quien desea más.', 'Séneca'],
    ['Sufre más de lo necesario quien sufre antes de lo necesario.', 'Séneca'],
    ['Si quieres ser amado, ama.', 'Séneca'],
    ['Nada me parece más desdichado que quien nunca ha conocido la adversidad.', 'Séneca'],
    ['La vida es como una obra de teatro: no importa cuánto dura, sino cuán bien se representa.', 'Séneca'],
    ['Al que quiere, el destino lo guía; al que no quiere, lo arrastra.', 'Séneca'],
    ['Donde hay un ser humano, hay lugar para hacer el bien.', 'Séneca'],
    ['No nos perturban las cosas, sino las opiniones que tenemos de ellas.', 'Epicteto'],
    ['Hay cosas que dependen de nosotros y cosas que no dependen de nosotros.', 'Epicteto'],
    ['No pidas que las cosas ocurran como quieres: quiere que ocurran como ocurren y serás feliz.', 'Epicteto'],
    ['Primero dite qué quieres ser; después haz lo que tengas que hacer.', 'Epicteto'],
    ['Es imposible que alguien aprenda lo que cree que ya sabe.', 'Epicteto'],
    ['Solo el que se educa es libre.', 'Epicteto'],
    ['Si quieres progresar, acepta que te tomen por necio en lo que no importa.', 'Epicteto'],
    ['Tenemos dos oídos y una boca para escuchar el doble de lo que hablamos.', 'Zenón de Citio'],
    ['Si haces algo bueno con esfuerzo, el esfuerzo pasa y lo bueno permanece.', 'Musonio Rufo'],
    ['Una vida sin examen no merece ser vivida.', 'Sócrates'],
    ['Nadie se baña dos veces en el mismo río.', 'Heráclito'],
    ['Un viaje de mil millas comienza con un solo paso.', 'Lao Tse'],
    ['Quien comete un error y no lo corrige, comete otro error.', 'Confucio'],
    ['Mientras hay vida, hay esperanza.', 'Cicerón'],
    ['La fortuna ayuda a los audaces.', 'Virgilio'],
    ['Aprovecha el día y confía lo menos posible en el mañana.', 'Horacio'],
    ['Nada es suficiente para quien lo suficiente es poco.', 'Epicuro'],
    ['No arruines lo que tienes deseando lo que no tienes.', 'Epicuro'],
    ['La mente no es un vaso que llenar, sino un fuego que encender.', 'Plutarco'],
    ['La vida es breve, el arte largo.', 'Hipócrates'],
    ['Soy humano; nada humano me es ajeno.', 'Terencio'],
    ['Conócete a ti mismo.', 'Oráculo de Delfos'],
    ['Una golondrina no hace verano.', 'Aristóteles'],
    ['Solo sé que no sé nada.', 'Sócrates']];
  function fraseDia() {
    var d = new Date(), n = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 0)) / 86400000);
    var f = FRASES[n % FRASES.length];
    $('frase').innerHTML = '«' + f[0] + '» <small>' + f[1] + '</small>';
  }
  fraseDia();
  // modo noche: baja el brillo de lo accesorio; nunca si hay urgencia o datos viejos
  var HORA_N = (qs('noche') || '23-6.5').split('-'), nocheOn = qs('noche') !== 'no', forzarNoche = qs('forzarnoche') === '1';
  var pref = guardado('pantalla.noche') || 'auto';
  if (pref !== 'auto' && pref !== 'on' && pref !== 'off') pref = 'auto';
  var LUNA = { auto: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="none" stroke="#f2f2f7" stroke-width="2" stroke-linejoin="round"/><text x="14" y="21" font-size="9" font-weight="700" fill="#f2f2f7">A</text></svg>',
    on: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="#f5f5f7"/></svg>',
    off: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" fill="none" stroke="#f2f2f7" stroke-width="2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2 2M16.4 16.4l2 2M5.6 18.4l2-2M16.4 7.6l2-2" stroke="#f2f2f7" stroke-width="2" stroke-linecap="round"/></svg>' };
  function pintarLuna() { $('luna').innerHTML = LUNA[pref]; $('luna').title = 'Modo noche: ' + pref; }
  $('luna').onclick = function () {
    pref = pref === 'auto' ? 'on' : (pref === 'on' ? 'off' : 'auto');
    guardar('pantalla.noche', pref); pintarLuna(); modoNoche();
  };
  function modoNoche() {
    var d = new Date(), t = d.getHours() + d.getMinutes() / 60;
    var dentro = forzarNoche || pref === 'on' || (pref === 'auto' && (t >= parseFloat(HORA_N[0]) || t < parseFloat(HORA_N[1])));
    var urg = /est-rojo/.test($('app').className), viejo = $('edad').className.indexOf('vieja') >= 0 || $('aviso').style.display === 'block';
    var on = nocheOn && pref !== 'off' && dentro && !urg && !viejo;
    var b = document.body, tiene = / noche/.test(b.className);
    if (on && !tiene) b.className += ' noche'; else if (!on && tiene) b.className = b.className.replace(/ noche/g, '');
  }
  window.modoNoche = modoNoche; pintarLuna();
  // porcentaje de la base de datos (discreto)
  function ponerBd(p) {
    var col = p >= 90 ? C_ROJO : (p >= 70 ? C_AMBAR : '#f2f2f7');
    $('bd').innerHTML = '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="6" rx="7" ry="3" fill="none" stroke="' + col + '" stroke-width="1.8"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" fill="none" stroke="' + col + '" stroke-width="1.8"/></svg><span style="color:' + col + '">' + p + '%</span>';
  }
  window.PANTALLA_BD = ponerBd;
  function cargarBd() {
    pedir('/api/v2/properties/dbsize', function (o) {
      var p = o && o.dbsize && typeof o.dbsize.dataPercentage === 'number' ? Math.round(o.dbsize.dataPercentage) : null;
      if (p !== null) ponerBd(p);
    }, function () {});
  }
  var diaPintado = -1;
  function reloj() {
    var d = new Date();
    $('hora').innerHTML = dos(d.getHours()) + ':' + dos(d.getMinutes());
    $('fecha').innerHTML = '<b>' + DIAS[d.getDay()] + '</b>' + d.getDate() + ' ' + MESES[d.getMonth()];
    if (diaPintado !== d.getDate()) {
      diaPintado = d.getDate();
      var h = '', i, x, lun = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
      for (i = 0; i < 7; i++) {
        x = new Date(lun.getFullYear(), lun.getMonth(), lun.getDate() + i);
        h += '<div class="d' + (x.getDate() === d.getDate() && x.getMonth() === d.getMonth() ? ' hoy' : '') + '"><i>' + DIAS1[x.getDay()] + '</i><b>' + x.getDate() + '</b></div>';
      }
      $('semana').innerHTML = h;
    }
  }
  var NUBE = 'M17 47a9 9 0 0 1 1-17.9 13 13 0 0 1 25 2.4A7.5 7.5 0 0 1 45 47z';
  function nube(fill) { return '<g class="w-nube"><path d="' + NUBE + '" fill="' + fill + '"/></g>'; }
  function gotas(n) {
    var s = '', i; for (i = 0; i < n; i++) {
      s += '<line class="w-gota" style="-webkit-animation-delay:' + (i * 0.35) + 's;animation-delay:' + (i * 0.35) + 's" x1="' + (22 + i * 9) + '" y1="49" x2="' + (20 + i * 9) + '" y2="55" stroke="#64d2ff" stroke-width="3.2" stroke-linecap="round"/>';
    } return s;
  }
  function sol() {
    var s = '<g class="w-rayos">', i;
    for (i = 0; i < 8; i++) s += '<line x1="32" y1="5" x2="32" y2="11" stroke="#ffd60a" stroke-width="3.4" stroke-linecap="round" transform="rotate(' + (i * 45) + ' 32 32)"/>';
    return s + '</g><circle cx="32" cy="32" r="12" fill="#ffd60a"/>';
  }
  function luna() {
    return '<path d="M40 14a18 18 0 1 0 10 30A15 15 0 0 1 40 14z" fill="#f2f2f7"/>' +
      '<circle class="w-est" cx="14" cy="16" r="1.8" fill="#fff"/><circle class="w-est" style="-webkit-animation-delay:1s;animation-delay:1s" cx="52" cy="12" r="1.5" fill="#fff"/><circle class="w-est" style="-webkit-animation-delay:2s;animation-delay:2s" cx="10" cy="40" r="1.4" fill="#fff"/>';
  }
  function icono(tipo, dia) {
    var b = '';
    if (tipo === 'despejado') b = dia ? sol() : luna();
    else if (tipo === 'parcial') b = (dia ? '<g transform="translate(-8 -9) scale(.75)">' + sol() + '</g>' : '<g transform="translate(-6 -8) scale(.7)">' + luna() + '</g>') + '<g transform="translate(4 4)">' + nube('#e5e5ea') + '</g>';
    else if (tipo === 'nublado') b = nube('#f2f2f7');
    else if (tipo === 'lluvia') b = nube('#aeaeb2') + gotas(4);
    else if (tipo === 'tormenta') b = nube('#f2f2f7') + '<path class="w-rayo" d="M34 44l-6 10h6l-3 9 10-13h-6l4-6z" fill="#ffd60a"/>';
    else if (tipo === 'nieve') b = nube('#f2f2f7') + '<circle class="w-gota" cx="24" cy="52" r="2.4" fill="#fff"/><circle class="w-gota" style="-webkit-animation-delay:.4s;animation-delay:.4s" cx="34" cy="52" r="2.4" fill="#fff"/><circle class="w-gota" style="-webkit-animation-delay:.8s;animation-delay:.8s" cx="44" cy="52" r="2.4" fill="#fff"/>';
    else if (tipo === 'niebla') b = nube('#f2f2f7') + '<line x1="14" y1="52" x2="50" y2="52" stroke="#f2f2f7" stroke-width="3" stroke-linecap="round"/><line x1="20" y1="58" x2="56" y2="58" stroke="#f2f2f7" stroke-width="3" stroke-linecap="round"/>';
    return '<svg viewBox="0 0 64 64">' + b + '</svg>';
  }
  function tipoDe(c) {
    if (c === 0) return ['despejado', 'Despejado']; if (c <= 2) return ['parcial', 'Poco nublado']; if (c === 3) return ['nublado', 'Nublado'];
    if (c === 45 || c === 48) return ['niebla', 'Niebla']; if (c >= 51 && c <= 67) return ['lluvia', c <= 57 ? 'Llovizna' : 'Lluvia'];
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['nieve', 'Nieve']; if (c >= 80 && c <= 82) return ['lluvia', 'Chubascos'];
    if (c >= 95) return ['tormenta', 'Tormenta']; return ['nublado', ''];
  }
  function ponerClima(temp, tipo, texto, dia) {
    $('ciudad').style.visibility = 'visible'; $('temp').innerHTML = temp; $('cielo').innerHTML = texto; $('icono').innerHTML = icono(tipo, dia);
    ajustarNumero(); dibujar();
  }
  function sinClima() { $('ciudad').style.visibility = 'hidden'; $('temp').innerHTML = ''; $('cielo').innerHTML = ''; $('icono').innerHTML = ''; $('pronostico').innerHTML = ''; $('sol').innerHTML = ''; ajustarNumero(); dibujar(); }
  function ponerSol(a, b) {
    var ic = function (u) { return '<svg viewBox="0 0 20 20"><path d="M3 14h14M6 14a4 4 0 0 1 8 0M10 4v4M' + (u ? 'M7.5 6.5L10 4l2.5 2.5' : 'M7.5 5.5L10 8l2.5-2.5') + '" fill="none" stroke="#ffb340" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'; };
    $('sol').innerHTML = ic(true) + a + '<span class="sp"></span>' + ic(false) + b;
    ajustarNumero(); dibujar();
  }
  window.PANTALLA_SOL = ponerSol;
  var ciudad = qs('ciudad') || 'Santiago';
  $('ciudad').innerHTML = ciudad; $('ciudad').style.visibility = 'hidden';
  function ponerPron(arr) {
    var h = '', i, gmin = 99, gmax = -99, ini, fin, ll;
    for (i = 0; i < arr.length; i++) { if (arr[i].min < gmin) gmin = arr[i].min; if (arr[i].max > gmax) gmax = arr[i].max; }
    var rg = Math.max(1, gmax - gmin);
    for (i = 0; i < arr.length; i++) {
      ini = Math.round((arr[i].min - gmin) * 100 / rg); fin = Math.round((arr[i].max - gmin) * 100 / rg);
      ll = arr[i].lluvia;
      h += '<div class="p"><i>' + arr[i].d + '</i><span class="pi">' + icono(arr[i].tipo, true) + '</span>' +
        '<s>' + (ll !== undefined && ll !== null && ll >= 10 ? ll + '%' : '&nbsp;') + '</s>' +
        '<b>\u2191' + arr[i].max + '\u00B0</b><em>\u2193' + arr[i].min + '\u00B0</em>' +
        '<span class="rg"><u style="left:' + ini + '%;width:' + Math.max(8, fin - ini) + '%"></u></span></div>';
    }
    $('pronostico').innerHTML = h; ajustarNumero(); dibujar();
  }
  window.PANTALLA_PRON = ponerPron;
  var lat = qs('lat') || '-33.45', lon = qs('lon') || '-70.67';  // Santiago de Chile
  function clima() {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lon) + '&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max&forecast_days=4&timezone=auto', true);
      x.timeout = 15000;
      x.onreadystatechange = function () {
        if (x.readyState !== 4) return;
        if (x.status !== 200) { sinClima(); return; }
        try {
          var c = JSON.parse(x.responseText).current, t = tipoDe(c.weather_code);
          ponerClima(Math.round(c.temperature_2m) + '°', t[0], t[1], c.is_day === 1);
          try {
            var dj = JSON.parse(x.responseText).daily, pr = [], k, f;
            ponerSol(dj.sunrise[0].slice(11, 16), dj.sunset[0].slice(11, 16));
            for (k = 0; k < dj.time.length && k < 4; k++) {
              f = dj.time[k].split('-');
              pr.push({ d: (k === 0 ? 'HOY' : DIAS1[new Date(+f[0], +f[1] - 1, +f[2]).getDay()]) + ' ' + (+f[2]), tipo: tipoDe(dj.weather_code[k])[0],
                max: Math.round(dj.temperature_2m_max[k]), min: Math.round(dj.temperature_2m_min[k]),
                lluvia: dj.precipitation_probability_max ? dj.precipitation_probability_max[k] : null });
            }
            ponerPron(pr);
          } catch (e2) { $('pronostico').innerHTML = ''; $('sol').innerHTML = ''; }
        } catch (e) { sinClima(); }
      };
      x.send();
    } catch (e) { sinClima(); }
  }
  window.PANTALLA_CLIMA = function (t, tipo, texto, dia) { ponerClima(t, tipo, texto, dia); };
  reloj(); setInterval(reloj, 10000); setInterval(modoNoche, 30000); setInterval(fraseDia, 600000);
  if (!qs('demo')) { clima(); setInterval(clima, 900000); }

  // el numero crece hasta llenar su tarjeta
  function ajustarNumero() {
    var caja = $('numcaja'), num = $('numero');
    var W = caja.clientWidth, H = caja.clientHeight;
    if (!W || !H) return;
    var cs = window.getComputedStyle(num), asc = 0.72, desc = 0, fa = 0.95, fd = 0.25, m;
    try {
      var c2 = document.createElement('canvas').getContext('2d');
      c2.font = cs.fontWeight + ' 200px ' + cs.fontFamily;
      m = c2.measureText('0123456789');
      if (m.actualBoundingBoxAscent) {
        asc = m.actualBoundingBoxAscent / 200; desc = (m.actualBoundingBoxDescent || 0) / 200;
        if (m.fontBoundingBoxAscent) { fa = m.fontBoundingBoxAscent / 200; fd = m.fontBoundingBoxDescent / 200; }
      }
    } catch (e) {}
    var size = H * 0.92 / (asc + desc);
    num.style.display = 'block'; num.style.lineHeight = '1';
    num.style.fontSize = size + 'px'; num.style.width = 'auto'; num.style.left = '0'; num.style.right = 'auto';
    var ancho = num.scrollWidth || num.offsetWidth;
    if (ancho > W * 0.98) { size = size * W * 0.98 / ancho; num.style.fontSize = size + 'px'; }
    var base = (size - (fa + fd) * size) / 2 + fa * size;      // linea base dentro de la caja
    num.style.width = '100%'; num.style.right = '0';
    num.style.height = size + 'px';
    num.style.top = (H / 2 - (base - (asc - desc) * size / 2)) + 'px'; num.style.bottom = 'auto';
  }
  window.onresize = function () { ajustarNumero(); dibujar(); };
  if (document.fonts && document.fonts.ready) { document.fonts.ready.then(function () { ajustarNumero(); dibujar(); }); }
  if (document.fonts && document.fonts.addEventListener) { document.fonts.addEventListener('loadingdone', function () { ajustarNumero(); dibujar(); }); }
  window.onorientationchange = function () { setTimeout(function () { ajustarNumero(); dibujar(); }, 300); };
  window.PANTALLA_DEMO = function (arr) { datos = arr; errorRed = false; pintar(); };
  // ---- acceso con clave (si el servidor la exige); sin clave configurada todo sigue abierto ----
  var acceso = { activa: false }, arrancado = false;
  var COLORES_CAL = ['#64d2ff', '#ffb340', '#30d158', '#bf5af2', '#ff6482', '#ffd60a'];
  function ponerAgenda(o) {
    var el = $('agenda'), h = '<i>AGENDA</i>', i, e, n = 0, lista = (o && o.eventos) || [];
    if (!o) return;
    if (!o.activa) { el.className = 'tarjeta lleno'; el.innerHTML = h + '<span>sin configurar</span>'; return; }
    if (!o.ok) {
      var fallas = '', q;
      if (o.estado) for (q = 0; q < o.estado.length; q++) if (o.estado[q] !== 'ok') fallas = o.estado[q];
      el.className = 'tarjeta lleno'; el.innerHTML = h + '<span>' + (fallas || 'sin conexión') + '</span>'; return;
    }
    var tope = lista.length > 3 ? 4 : 3;
    for (i = 0; i < lista.length && n < tope; i++) {
      e = lista[i];
      h += '<div class="ev"><s style="background:' + COLORES_CAL[(e.c || 0) % COLORES_CAL.length] + '"></s><b>' + (e.dia ? 'TODO EL DÍA' : e.hora) + '</b> ' + (e.hoy ? '' : '<u>MAÑ</u> ') + String(e.s).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</div>'; n++;
    }
    if (lista.length > n) h = h.replace('<i>AGENDA</i>', '<i>AGENDA <u>+' + (lista.length - n) + ' más</u></i>');
    if (!n) h += '<span>sin eventos hoy ni mañana</span>';
    el.className = 'tarjeta lleno' + (n > 3 ? ' mas' : ''); el.innerHTML = h;
  }
  var sensorInfo = null;
  function ponerSensor() {
    var el = $('sensor');
    if (!sensorInfo) { el.innerHTML = ''; return; }
    if (!sensorInfo.activa) { el.innerHTML = '<span>Sensor</span> <b class="sm">sin configurar</b>'; return; }
    if (!sensorInfo.ok) { el.innerHTML = '<span>Sensor</span> <b class="sm">' + String(sensorInfo.error || 'sin dato').replace(/</g, '&lt;') + '</b>'; return; }
    var r = sensorInfo.vence - new Date().getTime(), dias = r / 86400000, txt, col = '#f2f2f7';
    if (r <= 0) { txt = 'vencido'; col = C_ROJO; }
    else if (dias < 1) { txt = Math.max(1, Math.floor(r / 3600000)) + ' h'; col = C_ROJO; }
    else { txt = Math.ceil(dias) + ' d'; /* igual que la app Libre: cuenta el dia en curso */ if (dias < 3) col = C_AMBAR; }
    el.innerHTML = '<span>Sensor</span> <b style="color:' + col + '">' + txt + '</b>';
  }
  function cargarSensor() { pedir('/pantalla-sensor', function (o) { sensorInfo = o; ponerSensor(); }, function (m) { sensorInfo = { activa: true, ok: false, error: m }; ponerSensor(); }); }
  var historico = null;
  function cargarHistorico() {
    pedir('/pantalla-historico', function (o) { if (o && o.ok && o.h) { historico = o.h; pintar(); } }, function () {});
  }
  function cargarAgenda() {
    var x = new XMLHttpRequest(), url = '/pantalla-agenda' + (token ? '?token=' + encodeURIComponent(token) : '');
    function falla(m) { $('agenda').className = 'tarjeta lleno'; $('agenda').innerHTML = '<i>AGENDA</i><span>' + m + '</span>'; }
    x.open('GET', url, true); x.timeout = 20000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var r = null;
      try { r = JSON.parse(x.responseText); } catch (e) {}
      if (x.status === 200 && r) { ponerAgenda(r); return; }
      if (x.status === 401) { falla('clave no válida (HTTP 401)'); return; }
      if (x.status === 0) { falla('sin red hacia el servidor (HTTP 0)'); return; }
      falla('HTTP ' + x.status + (x.status === 200 ? ' respuesta ilegible' : ''));
    };
    x.ontimeout = function () { falla('tiempo agotado (20 s)'); };
    x.send();
  }
  function arrancar() {
    if (arrancado) return; arrancado = true;
    cargarAgenda(); setInterval(cargarAgenda, 300000);
    cargarHistorico(); setInterval(cargarHistorico, 600000);
    cargarSensor(); setInterval(cargarSensor, 1800000); setInterval(ponerSensor, 600000);
    cargarBd(); setInterval(cargarBd, 1800000);
    cargar(); setInterval(cargar, REFRESCO_MS);
  }
  function mostrarAcceso(msg) {
    var a = $('acceso'); a.style.display = 'block'; $('accmsg').innerHTML = msg || '';
    $('acccl').value = ''; try { $('acccl').focus(); } catch (e) {}
  }
  function enviarClave() {
    var x = new XMLHttpRequest(), cl = $('acccl').value;
    if (!cl) return;
    $('accmsg').innerHTML = '';
    x.open('POST', '/pantalla-acceso', true);
    x.setRequestHeader('Content-Type', 'application/json');
    x.timeout = 15000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var r = null; try { r = JSON.parse(x.responseText); } catch (e) {}
      if (x.status === 200 && r && r.ok) {
        token = r.token || null;
        if ($('accrec').checked && token) guardar('pantalla.token', token); else guardar('pantalla.token', '');
        $('acccl').value = ''; $('acceso').style.display = 'none';
        if (arrancado) { cargar(); cargarBd(); cargarAgenda(); cargarHistorico(); cargarSensor(); } else arrancar();
      } else if (x.status === 429) { $('accmsg').innerHTML = 'Demasiados intentos. Espera unos minutos.'; }
      else if (x.status === 401) { $('accmsg').innerHTML = 'Clave incorrecta'; $('acccl').value = ''; }
      else { $('accmsg').innerHTML = 'Sin conexión'; }
    };
    x.ontimeout = function () { $('accmsg').innerHTML = 'Sin conexión'; };
    x.send(JSON.stringify({ clave: cl }));
  }
  $('accbtn').onclick = enviarClave;
  $('acccl').onkeydown = function (e) { if ((e || window.event).keyCode === 13) enviarClave(); };
  if (!qs('demo')) {
    var xa = new XMLHttpRequest();
    xa.open('GET', '/pantalla-acceso', true); xa.timeout = 10000;
    xa.onreadystatechange = function () {
      if (xa.readyState !== 4) return;
      var r = null; try { r = JSON.parse(xa.responseText); } catch (e) {}
      acceso.activa = !!(xa.status === 200 && r && r.clave);
      if (acceso.activa && !token) mostrarAcceso(''); else arrancar();
    };
    xa.ontimeout = function () { arrancar(); };
    xa.send();
  }
  setInterval(pintar, 10000);   // actualiza "hace X min" aunque no lleguen datos
})();
