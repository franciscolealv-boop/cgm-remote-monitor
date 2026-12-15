'use strict';

const _get = require('lodash/get');
const express = require('express');
const compression = require('compression');
const bodyParser = require('body-parser');
const randomToken = require('random-token');

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const ejs = require('ejs');

function resolvePath(filePath) {

  if (fs.existsSync(filePath)) return filePath;
  let p = path.join(__dirname, filePath);
  if (fs.existsSync(p)) return p;
  p = path.join(process.cwd(), filePath);
  if (fs.existsSync(p)) return p;

  return require.resolve(filePath);
}

function create (env, ctx) {
  var app = express();
  var appInfo = env.name + ' ' + env.version;
  app.set('title', appInfo);
  app.enable('trust proxy'); // Allows req.secure test on heroku https connections.
  var insecureUseHttp = env.insecureUseHttp;
  var secureHstsHeader = env.secureHstsHeader;
  if (!insecureUseHttp) {
    console.info('Redirecting http traffic to https because INSECURE_USE_HTTP=', insecureUseHttp);
    app.use((req, res, next) => {
      if (req.header('x-forwarded-proto') === 'https' || req.secure) {
        next();
      } else {
        res.redirect(307, `https://${req.header('host')}${req.url}`);
      }
    });
    if (secureHstsHeader) { // Add HSTS (HTTP Strict Transport Security) header

      const enableCSP = env.secureCsp ? true : false;

      let cspPolicy = false;

      if (enableCSP) {
        var secureCspReportOnly = env.secureCspReportOnly;
        if (secureCspReportOnly) {
          console.info('Enabled SECURE_CSP (Content Security Policy header). Not enforcing. Report only.');
        } else {
          console.info('Enabled SECURE_CSP (Content Security Policy header). Enforcing.');
        }

        let frameAncestors = ["'self'"];

        for (let i = 0; i <= 8; i++) {
          let u = env.settings['frameUrl' + i];
          if (u) {
            frameAncestors.push(u);
          }
        }

        cspPolicy = { //TODO make NS work without 'unsafe-inline'
          directives: {
            defaultSrc: ["'self'"]
            , styleSrc: ["'self'", 'https://fonts.googleapis.com/', 'https://fonts.gstatic.com/', "'unsafe-inline'"]
            , scriptSrc: ["'self'", "'unsafe-inline'"]
            , fontSrc: ["'self'", 'https://fonts.googleapis.com/', 'https://fonts.gstatic.com/', 'data:']
            , imgSrc: ["'self'", 'data:']
            , objectSrc: ["'none'"] // Restricts <object>, <embed>, and <applet> elements
            , reportUri: '/report-violation'
            , baseUri: ["'none'"] // Restricts use of the <base> tag
            , formAction: ["'self'"] // Restricts where <form> contents may be submitted
            , connectSrc: ["'self'", "ws:", "wss:", 'https://fonts.googleapis.com/', 'https://fonts.gstatic.com/']
            , frameSrc: ["'self'"]
            , frameAncestors: frameAncestors
          }
          , reportOnly: secureCspReportOnly
        };
      }


      console.info('Enabled SECURE_HSTS_HEADER (HTTP Strict Transport Security)');
      const helmet = require('helmet');
      var includeSubDomainsValue = env.secureHstsHeaderIncludeSubdomains;
      var preloadValue = env.secureHstsHeaderPreload;
      app.use(helmet({
        hsts: {
          maxAge: 31536000
          , includeSubDomains: includeSubDomainsValue
          , preload: preloadValue
        }
        , frameguard: false
        , contentSecurityPolicy: cspPolicy
      }));

      if (enableCSP) {

        app.use(helmet.referrerPolicy({ policy: 'no-referrer' }));
        app.use(bodyParser.json({ type: ['json', 'application/csp-report'] }));
        app.post('/report-violation', (req, res) => {
          if (req.body) {
            console.log('CSP Violation: ', req.body);
          } else {
            console.log('CSP Violation: No data received!');
          }
          res.status(204).end();
        })
      }
    }
  } else {
    console.info('Security settings: INSECURE_USE_HTTP=', insecureUseHttp, ', SECURE_HSTS_HEADER=', secureHstsHeader);
  }

  app.set('view engine', 'ejs');
  app.engine('html', require('ejs').renderFile);
  app.set("views", resolvePath('/views'));

  let cacheBuster = process.env.NODE_ENV == 'development' ? 'developmentMode': randomToken(16);
  app.locals.cachebuster = cacheBuster;

  let lastModified = new Date();

  app.get("/robots.txt", (req, res) => {
    res.setHeader('Content-Type', 'text/plain');
    res.send(['User-agent: *','Disallow: /'].join('\n'));
  });

  const swcontent = fs.readFileSync(resolvePath('/views/service-worker.js'), { encoding: 'utf-8' });

  app.get("/sw.js", (req, res) => {
    res.setHeader('Content-Type', 'application/javascript');
    if (process.env.NODE_ENV !== 'development') {
      res.setHeader('Last-Modified', lastModified.toUTCString());
    }
    res.send(ejs.render(swcontent, { locals: app.locals} ));
  });

  // Allow static resources to be cached for week
  var maxAge = 7 * 24 * 60 * 60 * 1000;

  if (process.env.NODE_ENV === 'development') {
    maxAge = 1;
    console.log('Development environment detected, setting static file cache age to 1 second');
  }

  var staticFiles = express.static(resolvePath(env.static_files), {
    maxAge
  });

  // la pantalla personalizada siempre revalida, para ver los cambios al recargar
  app.use('/pantalla', express.static(resolvePath(env.static_files) + '/pantalla', {
    maxAge: 0,
    etag: true,
    setHeaders: function (res) { res.setHeader('Cache-Control', 'no-cache'); }
  }));

  // serve the static content
  app.use(staticFiles);

  app.use('/translations', express.static(resolvePath('/translations'), {
    maxAge
  }));

  if (ctx.bootErrors && ctx.bootErrors.length > 0) {
    const bootErrorView = require('./booterror')(env, ctx);
    bootErrorView.setLocals(app.locals);
    app.get('*', bootErrorView);
    return app;
  }

  if (env.settings.isEnabled('cors')) {
    var allowOrigin = _get(env, 'extendedSettings.cors.allowOrigin') || '*';
    console.info('Enabled CORS, allow-origin:', allowOrigin);
    app.use(function allowCrossDomain (req, res, next) {
      res.header('Access-Control-Allow-Origin', allowOrigin);
      res.header('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,OPTIONS');
      res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, Content-Length, X-Requested-With');

      // intercept OPTIONS method
      if ('OPTIONS' === req.method) {
        res.send(200);
      } else {
        next();
      }
    });
  }

  ///////////////////////////////////////////////////
  // api and json object variables
  ///////////////////////////////////////////////////
  const apiRoot = require('../api/root')(env, ctx);
  var api = require('../api/')(env, ctx);
  var api2 = require('../api2/')(env,ctx, api);
  var api3 = require('../api3/')(env, ctx);

  app.use(compression({
    filter: function shouldCompress (req, res) {
      //TODO: return false here if we find a condition where we don't want to compress
      // fallback to standard filter function
      return compression.filter(req, res);
    }
  }));

  // Acceso con clave a la pantalla personalizada (solo si PANTALLA_PASSWORD esta definida en el entorno)
  const pantallaIntentos = {};
  const pantallaHash = (v) => crypto.createHash('sha256').update(String(v)).digest();
  app.get('/pantalla-acceso', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ clave: !!process.env.PANTALLA_PASSWORD });
  });
  app.post('/pantalla-acceso', bodyParser.json({ limit: '2kb' }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    const clave = process.env.PANTALLA_PASSWORD;
    if (!clave) { res.status(404).json({ ok: false }); return; }
    const ip = String((req.headers['x-forwarded-for'] || req.ip || '')).split(',')[0].trim();
    const ahora = Date.now();
    const reg = pantallaIntentos[ip] = (pantallaIntentos[ip] || []).filter((t) => ahora - t < 15 * 60 * 1000);
    if (reg.length >= 8) { res.status(429).json({ ok: false }); return; }
    const dada = req.body && typeof req.body.clave === 'string' ? req.body.clave : '';
    if (crypto.timingSafeEqual(pantallaHash(dada), pantallaHash(clave))) {
      res.json({ ok: true, token: process.env.PANTALLA_TOKEN || '' });
    } else {
      reg.push(ahora);
      setTimeout(() => res.status(401).json({ ok: false }), 800);
    }
  });

  // Agenda: lee el calendario (iCal secreto de Google) en el servidor; exige la clave de la pantalla
  const pantallaAgenda = {};   // cache por direccion: { texto, t }
  function bajarIcs(url, saltos, cb0) {
    let yaDicho = false; const cb = (e, t) => { if (yaDicho) return; yaDicho = true; cb0(e, t); };
    const lib = url.indexOf('http://') === 0 ? require('http') : require('https');
    const rq = lib.get(url, { timeout: 10000 }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && saltos < 3) { r.resume(); bajarIcs(new URL(r.headers.location, url).toString(), saltos + 1, cb); return; }
      if (r.statusCode !== 200) { r.resume(); cb(new Error('http ' + r.statusCode)); return; }
      let n = 0; const trozos = [];
      r.on('data', (c) => { n += c.length; if (n > 8 * 1024 * 1024) { rq.destroy(new Error('muy grande')); } else trozos.push(c); });
      r.on('aborted', () => cb(new Error('cortado')));
      r.on('end', () => cb(null, Buffer.concat(trozos).toString('utf8')));
      r.on('error', cb);
    });
    rq.on('timeout', () => rq.destroy(new Error('timeout')));
    rq.on('error', cb);
    rq.on('close', () => cb(new Error('cerrado')));
  }
  function textoCalendario(url, cb) {
    const c = pantallaAgenda[url];
    if (c && Date.now() - c.t < 5 * 60 * 1000) { cb(c.texto); return; }
    const destino = url.replace(/^webcal:/i, 'https:');
    if (!/^https?:\/\//i.test(destino)) { cb(null, 'no es una dirección http(s)'); return; }
    try {
      bajarIcs(destino, 0, (err, texto) => {
        if (!err && texto) { pantallaAgenda[url] = { texto: texto, t: Date.now() }; cb(texto); }
        else if (c) cb(c.texto);
        else cb(null, 'no se pudo bajar (' + String(err && err.message || 'error').slice(0, 40) + ')');
      });
    } catch (e) { cb(null, 'dirección no válida'); }
  }
  app.get('/pantalla-agenda', (req, res) => {
    try { pantallaAgendaRuta(req, res); } catch (e) { if (!res.headersSent) res.json({ activa: true, ok: false, estado: ['error interno: ' + String(e && e.message).slice(0, 60)] }); }
  });
  function pantallaAgendaRuta(req, res) {
    res.set('Cache-Control', 'no-store');
    const ics = process.env.GCAL_ICS_URL, clave = process.env.PANTALLA_PASSWORD, tok = process.env.PANTALLA_TOKEN;
    if (!ics || !clave || !tok) { res.json({ activa: false }); return; }
    const dado = typeof req.query.token === 'string' ? req.query.token : '';
    if (!crypto.timingSafeEqual(pantallaHash(dado), pantallaHash(tok))) { res.status(401).json({ activa: true, ok: false }); return; }
    // varias direcciones separadas por coma, espacio o salto de linea
    const urls = ics.split(/[\s,;]+/).map((u) => u.replace(/^["'<]+|["'>]+$/g, '')).filter((u) => u);
    if (!urls.length) { res.json({ activa: true, ok: false, estado: ['GCAL_ICS_URL vacía'] }); return; }
    let faltan = urls.length, buenos = 0, respondido = false; const lotes = [], estado = [];
    const responder = () => {
      if (respondido) return; respondido = true;
      const vistos = {}, fin = [];
      lotes.sort((x, y) => (x.hoy !== y.hoy ? (x.hoy ? -1 : 1) : (x.dia === y.dia ? x.ini - y.ini : (x.dia ? -1 : 1))));
      lotes.forEach((e) => { const k = e.dia + '|' + e.ini + '|' + e.s; if (!vistos[k]) { vistos[k] = true; fin.push(e); } });
      for (let q = 0; q < urls.length; q++) if (!estado[q]) estado[q] = 'tardó demasiado';
      res.json({ activa: true, ok: buenos > 0, eventos: fin.slice(0, 30), calendarios: urls.length, estado: estado });
    };
    setTimeout(responder, 11000);
    urls.forEach((u, idx) => {
      textoCalendario(u, (texto, motivo) => {
        estado[idx] = motivo || 'no se pudo bajar';
        if (texto && texto.indexOf('BEGIN:VCALENDAR') < 0) estado[idx] = 'no es formato iCal (.ics)';
        else if (texto) {
          try { const lista = require('./pantalla-agenda').agenda(texto, Date.now()); buenos++; estado[idx] = 'ok'; lista.forEach((e) => { e.c = idx; lotes.push(e); }); }
          catch (e) { estado[idx] = 'no se pudo leer'; /* un calendario roto no tumba a los demas */ }
        }
        if (--faltan === 0) responder();
      });
    });
  }

  // Historico completo (porcentajes por zona y promedio), calculado en la base y guardado 10 min en memoria
  const pantallaHist = { dato: null, t: 0, cargando: false };
  function grupoZonas() {
    return { _id: null, n: { $sum: 1 }, suma: { $sum: '$sgv' }, desde: { $min: '$date' }, hasta: { $max: '$date' },
      z0: { $sum: { $cond: [{ $lt: ['$sgv', 55] }, 1, 0] } },
      z1: { $sum: { $cond: [{ $and: [{ $gte: ['$sgv', 55] }, { $lt: ['$sgv', 80] }] }, 1, 0] } },
      z2: { $sum: { $cond: [{ $and: [{ $gte: ['$sgv', 80] }, { $lte: ['$sgv', 180] }] }, 1, 0] } },
      z3: { $sum: { $cond: [{ $and: [{ $gt: ['$sgv', 180] }, { $lte: ['$sgv', 260] }] }, 1, 0] } },
      z4: { $sum: { $cond: [{ $gt: ['$sgv', 260] }, 1, 0] } } };
  }
  function formaZonas(g) { return g ? { n: g.n, suma: g.suma, desde: g.desde, hasta: g.hasta, z: [g.z0, g.z1, g.z2, g.z3, g.z4] } : null; }
  function calcularHistorico(cb) {
    const col = ctx.store.collection(env.entries_collection);
    const base = { type: 'sgv', sgv: { $gt: 0 } };
    const hace7 = Date.now() - 7 * 24 * 3600 * 1000;
    Promise.all([
      col.aggregate([{ $match: base }, { $group: grupoZonas() }]).toArray(),
      col.aggregate([{ $match: Object.assign({ date: { $gte: hace7 } }, base) }, { $group: grupoZonas() }]).toArray()
    ]).then((r) => {
      const todo = formaZonas(r[0] && r[0][0]);
      if (todo) todo.sem = formaZonas(r[1] && r[1][0]);
      cb(todo);
    }).catch(() => cb(null));
  }
  app.get('/pantalla-historico', (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const clave = process.env.PANTALLA_PASSWORD, tok = process.env.PANTALLA_TOKEN;
      if (clave && tok) {
        const dado = typeof req.query.token === 'string' ? req.query.token : '';
        if (!crypto.timingSafeEqual(pantallaHash(dado), pantallaHash(tok))) { res.status(401).json({ ok: false }); return; }
      }
      if (pantallaHist.dato && Date.now() - pantallaHist.t < 10 * 60 * 1000) { res.json({ ok: true, h: pantallaHist.dato }); return; }
      calcularHistorico((d) => {
        if (d) { pantallaHist.dato = d; pantallaHist.t = Date.now(); }
        if (pantallaHist.dato) res.json({ ok: true, h: pantallaHist.dato }); else res.json({ ok: false });
      });
    } catch (e) { if (!res.headersSent) res.json({ ok: false }); }
  });

  // Dias restantes del sensor (LibreLinkUp), tras la clave de la pantalla
  app.get('/pantalla-sensor', (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const clave = process.env.PANTALLA_PASSWORD, tok = process.env.PANTALLA_TOKEN;
      if (clave && tok) {
        const dado = typeof req.query.token === 'string' ? req.query.token : '';
        if (!crypto.timingSafeEqual(pantallaHash(dado), pantallaHash(tok))) { res.status(401).json({ ok: false }); return; }
      }
      require('./pantalla-sensor').sensor().then((r) => res.json(r)).catch(() => res.json({ activa: true, ok: false, error: 'error interno' }));
    } catch (e) { if (!res.headersSent) res.json({ activa: true, ok: false, error: 'error interno' }); }
  });

  // La direccion principal abre la pantalla nueva; la vista clasica queda en /clasico
  const pantallaVersion = Date.now().toString(36);   // cambia en cada despliegue: salta la cache del navegador
  app.get('/', (req, res) => {
    fs.readFile(path.join(resolvePath(env.static_files), 'pantalla', 'index.html'), 'utf8', (err, html) => {
      if (err) { res.redirect(302, '/pantalla/'); return; }
      res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.send(html.replace('<head>', '<head>\n<base href="/pantalla/">').replace(/\?v=[0-9a-z]+/g, '?v=' + pantallaVersion));
    });
  });

  var appPages = {
    "/clasico": {
      file: "index.html"
      , type: "index"
    }
    , "/admin": {
      file: "adminindex.html"
      , title: 'Admin Tools'
      , type: 'admin'
    }
    , "/food": {
      file: "foodindex.html"
      , title: 'Food Editor'
      , type: 'food'
    }
    , "/profile": {
      file: "profileindex.html"
      , title: 'Profile Editor'
      , type: 'profile'
    }
    , "/report": {
      file: "reportindex.html"
      , title: 'Nightscout reporting'
      , type: 'report'
    }
    , "/split": {
      file: "frame.html"
      , title: '8-user view'
      , type: 'index'
    }
  };

  Object.keys(appPages).forEach(function(page) {
    app.get(page, (req, res) => {
      res.render(appPages[page].file, {
        locals: app.locals,
        title: appPages[page].title ? appPages[page].title : '',
        type: appPages[page].type ? appPages[page].type : '',
        settings: env.settings
      });
    });
  });

  const clockviews = require('./clocks.js')(env, ctx);
  clockviews.setLocals(app.locals);

  app.use("/clock", clockviews);

  app.use('/api', apiRoot);
  app.use('/api/v1', api);
  app.use('/api/v2', api2);
  app.use('/api/v3', api3);

  // pebble data
  app.get('/pebble', ctx.pebble);

  const swaggerjson = fs.readFileSync(resolvePath(__dirname + '/swagger.json'), { encoding: 'utf-8' });
  const swaggeryaml = fs.readFileSync(resolvePath(__dirname + '/swagger.yaml'), { encoding: 'utf-8' });

  // expose swagger.json
  app.get('/swagger.json', function(req, res) {
    res.setHeader("Content-Type", 'application/json');
    res.send(swaggerjson);
  });

  // expose swagger.yaml
  app.get('/swagger.yaml', function(req, res) {
    res.setHeader("Content-Type", 'text/vnd.yaml');
    res.send(swaggeryaml);
  });

  // API docs

  const swaggerUi = require('swagger-ui-express');
  const swaggerUseSchema = schema => (...args) => swaggerUi.setup(schema)(...args);
  const swaggerDocument = require('./swagger.json');
  const swaggerDocumentApiV3 = require('../api3/swagger.json');

  app.use('/api-docs', swaggerUi.serve, swaggerUseSchema(swaggerDocument));
  app.use('/api3-docs', swaggerUi.serve, swaggerUseSchema(swaggerDocumentApiV3));

  app.use('/swagger-ui-dist', (req, res) => {
    res.redirect(307, '/api-docs');
  });

  // if this is dev environment, package scripts on the fly
  // if production, rely on postinstall script to run packaging for us

  app.locals.bundle = '/bundle';
  app.locals.mode = 'production';

  if (process.env.NODE_ENV === 'development') {

    console.log('Development mode');

    app.locals.mode = 'development';
    app.locals.bundle = '/devbundle';

    const webpack = require('webpack');
    const webpack_conf = require('../../webpack/webpack.config');
    const middleware = require('webpack-dev-middleware');
    const compiler = webpack(webpack_conf);

    app.use(
      middleware(compiler, {
        // webpack-dev-middleware options
        publicPath: webpack_conf.output.publicPath
      })
    );

    app.use(require("webpack-hot-middleware")(compiler, {
      heartbeat: 1000
    }));
  }

  // Production bundling
  const tmpFiles =  express.static(resolvePath('/node_modules/.cache/_ns_cache/public'), {
    maxAge: maxAge
  });

  // serve the static content
  app.use('/bundle', tmpFiles);

  if (process.env.NODE_ENV !== 'development') {

    console.log('Production environment detected, enabling Minify');

    var minify = require('express-minify');
    var myCssmin = require('cssmin');

    app.use(minify({
      js_match: /\.js/
      , css_match: /\.css/
      , sass_match: /scss/
      , less_match: /less/
      , stylus_match: /stylus/
      , coffee_match: /coffeescript/
      , json_match: /json/
      , cssmin: myCssmin
      , cache: resolvePath('/node_modules/.cache/_ns_cache/public')
      , onerror: undefined
    , }));

  }

  // Handle errors with express's errorhandler, to display more readable error messages.
  var errorhandler = require('errorhandler');
  //if (process.env.NODE_ENV === 'development') {
  app.use(errorhandler());
  //}
  return app;
}
module.exports = create;
