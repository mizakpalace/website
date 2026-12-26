/* Habillage de Noël de r2kshop.com. window.R2K_NOEL = { v: 1..4, preview: 0|1 } est posé dans l'en-tête, avec la classe
   nl-N sur <html>. Aucune bibliothèque ; tout s'arrête quand ce n'est plus à l'écran. */
(function () {
  var CFG = window.R2K_NOEL || {}, V = +CFG.v || 0, D = document, W = window; if (!V) return;
  var hero = D.querySelector('.v-o .o-hero'), hd = D.querySelector('.v-o .hd');
  var DPR = Math.min(W.devicePixelRatio || 1, 2), TAU = Math.PI * 2;
  var mk = function (tag, cls, par, before) { var e = D.createElement(tag); e.className = cls; e.setAttribute('aria-hidden', 'true'); if (par) par.insertBefore(e, before || null); return e; };
  var rnd = function (s) { return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var loop = function (el, fn) {
    var on = true, id = 0, last = 0, tick = function (t) { id = 0; if (!on) return; var dt = last ? Math.min(t - last, 50) : 16; last = t; fn(t, dt); id = requestAnimationFrame(tick); };
    if ('IntersectionObserver' in W) new IntersectionObserver(function (es) { var v = es[es.length - 1].isIntersecting; if (v && !on) { on = true; last = 0; if (!id) id = requestAnimationFrame(tick); } else if (!v) on = false; }).observe(el);
    id = requestAnimationFrame(tick);
  };

  var snow = function (host, o) {
    var cv = mk('canvas', o.cls || 'nl-snow', host, o.before), g = cv.getContext('2d'); if (!g) return null;
    var w = 0, h = 0, P = [], spr = [];
    var sprite = function (r, soft) { var c = D.createElement('canvas'), s = Math.ceil(r * 2 * DPR) + 4; c.width = c.height = s; var x = c.getContext('2d'), m = s / 2, gr = x.createRadialGradient(m, m, 0, m, m, r * DPR); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(soft, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, s, s); return { c: c, r: r }; };
    spr = [sprite(1.7, .45), sprite(2.8, .4), sprite(4.3, .3), sprite(11, .05)];
    var size = function () { var r = cv.getBoundingClientRect(); if (Math.abs(r.width - w) < 1 && Math.abs(r.height - h) < 1) return; w = r.width; h = r.height; cv.width = w * DPR; cv.height = h * DPR; g.setTransform(DPR, 0, 0, DPR, 0, 0); fill(); };
    var seed = function (p, first) {
      var k = Math.random(); p.k = k < .5 ? 0 : k < .82 ? 1 : k < .965 ? 2 : 3; if (o.small && p.k > 1) p.k = 1; if (o.nobig && p.k > 2) p.k = 2;
      p.v = [.35, .62, 1, 1.9][p.k] * (.8 + Math.random() * .5) * (o.speed || 1); p.a = [.55, .8, .95, .24][p.k] * (.7 + Math.random() * .3); p.s = [.8, 1, 1.1, 1.2][p.k] * (.8 + Math.random() * .5);
      p.x = Math.random() * (w + 80) - 40; p.y = first ? Math.random() * h : -12 - Math.random() * 40; p.ph = Math.random() * TAU; p.f = .0004 + Math.random() * .0006; return p;
    };
    var fill = function () { var n = Math.round(clamp(w * h / (o.per || 9000), o.min || 26, o.max || 170)); P.length = 0; for (var i = 0; i < n; i++) P.push(seed({}, true)); };
    size(); W.addEventListener('resize', size);
    loop(cv, function (t, dt) {
      var q = dt / 16.7, wind = (Math.sin(t * .00013) * .35 + Math.sin(t * .00031 + 2) * .2) + (o.wind || 0); g.clearRect(0, 0, w, h);
      for (var i = 0; i < P.length; i++) {
        var p = P[i], s = spr[p.k], r = s.r * p.s; p.y += p.v * q; p.x += (wind * p.v + Math.sin(t * p.f + p.ph) * .28) * q;
        if (p.y > h + 14 || p.x < -60 || p.x > w + 60 || (o.land && o.land(p, t))) { seed(p, false); continue; }
        var a = p.a * (o.alpha || 1) * clamp((h - p.y) / (h * .22), 0, 1) * (o.fade ? o.fade(p, w, h) : 1); if (a < .02) continue;
        g.globalAlpha = a; g.drawImage(s.c, p.x - r, p.y - r, r * 2, r * 2);
      }
      g.globalAlpha = 1;
    });
    return cv;
  };

  var LEDGES = {"base":0.7826,"step":0.02,"wDom":6.6941,"runs":[{"x":0.32,"l":1,"y":[-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.388,-0.398,-0.42]},{"x":0.08,"l":0,"y":[-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.685,-0.68,-0.675,-0.665,-0.655,-0.64,-0.623,-0.598,-0.56]},{"x":0.79,"l":1,"y":[-0.235,-0.198,-0.16,-0.123,-0.088,-0.05,-0.013]},{"x":0.99,"l":1,"y":[-0.128,-0.158,-0.18,-0.2,-0.215,-0.23,-0.245,-0.26,-0.273,-0.285,-0.298,-0.31,-0.323,-0.335,-0.345,-0.358,-0.37,-0.383,-0.393,-0.405,-0.42,-0.435,-0.46]},{"x":0.99,"l":0,"y":[-0.55,-0.585,-0.608,-0.625,-0.64,-0.65,-0.66,-0.668,-0.675,-0.68,-0.685,-0.69,-0.693,-0.695,-0.698,-0.698,-0.7,-0.7,-0.7,-0.7,-0.698,-0.698,-0.695,-0.693,-0.688,-0.685,-0.68,-0.673,-0.665,-0.655,-0.645,-0.63,-0.61,-0.585]},{"x":1.3,"l":2,"y":[-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178,-0.178]},{"x":1.79,"l":0,"y":[-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688]},{"x":2.04,"l":0,"y":[-0.393,-0.41,-0.428,-0.445,-0.465,-0.483,-0.5,-0.52,-0.538,-0.555,-0.575,-0.593,-0.61,-0.63,-0.648,-0.665,-0.685,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688]},{"x":2.37,"l":1,"y":[-0.403,-0.378,-0.35,-0.325,-0.298,-0.273,-0.245,-0.22,-0.195,-0.168,-0.143,-0.115,-0.09,-0.063,-0.038,-0.013]},{"x":3.06,"l":0,"y":[-0.233,-0.233,-0.233,-0.233,-0.233,-0.233,-0.233,-0.233,-0.233,-0.233,-0.233,-0.233]},{"x":3.3,"l":1,"y":[-0.188,-0.168,-0.16,-0.153,-0.15,-0.148,-0.148,-0.148,-0.148,-0.148,-0.148,-0.148,-0.15,-0.155,-0.163,-0.185]},{"x":3.08,"l":0,"y":[-0.555,-0.588,-0.608,-0.625,-0.638,-0.65,-0.658,-0.665,-0.673,-0.678,-0.683,-0.688,-0.69,-0.693,-0.695,-0.698,-0.698,-0.7,-0.7,-0.7,-0.7,-0.698,-0.698,-0.695,-0.695,-0.693,-0.688,-0.685,-0.68,-0.675,-0.668,-0.66,-0.653,-0.64,-0.628,-0.61,-0.588,-0.553]},{"x":3.32,"l":1,"y":[-0.498,-0.478,-0.47,-0.465,-0.463,-0.46,-0.458,-0.455,-0.453,-0.45,-0.448,-0.445,-0.443,-0.44,-0.438,-0.433,-0.43,-0.425,-0.42,-0.413,-0.405,-0.398,-0.388,-0.375,-0.358,-0.338,-0.303]},{"x":3.95,"l":0,"y":[-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688]},{"x":4.2,"l":0,"y":[-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445,-0.445]},{"x":4.56,"l":0,"y":[-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688]},{"x":5.17,"l":1,"y":[-0.27,-0.233,-0.21,-0.195,-0.183,-0.175,-0.168,-0.163,-0.16,-0.16,-0.16,-0.16,-0.163,-0.165,-0.173,-0.18,-0.19,-0.205,-0.225,-0.255]},{"x":4.94,"l":0,"y":[-0.5,-0.535,-0.56,-0.58,-0.598,-0.615,-0.628,-0.638,-0.648,-0.658,-0.665,-0.673,-0.678,-0.683,-0.688,-0.69,-0.693,-0.695,-0.698,-0.7,-0.7,-0.7,-0.7,-0.7,-0.698,-0.698,-0.695,-0.693,-0.688,-0.685,-0.68,-0.675,-0.668,-0.66,-0.653,-0.643,-0.633,-0.62,-0.605,-0.588,-0.568,-0.545,-0.515]},{"x":6.17,"l":1,"y":[-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.375,-0.378,-0.385,-0.403]},{"x":5.93,"l":0,"y":[-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.688,-0.685,-0.683,-0.678,-0.67,-0.66,-0.648,-0.63,-0.61,-0.583]}]};
  var pileTitle = function (h1, o) {
    if (!LEDGES || h1.textContent.trim().toUpperCase() !== 'R2K SHOP') return;
    var cv = mk('canvas', 'nl-pile', h1), g = cv.getContext('2d'), fs = 0, PX = .12, PT = .25, grow = 0, R = rnd(77);
    var runs = LEDGES.runs.map(function (q) {
      var n = q.y.length, len = n * LEDGES.step, ph = R() * 9, ph2 = R() * 9, hs = [], top = q.l === 0;
      for (var i = 0; i < n; i++) {
        var a = q.y[Math.max(0, i - 1)], b = q.y[Math.min(n - 1, i + 1)], sl = Math.abs(b - a) / (LEDGES.step * (i && i < n - 1 ? 2 : 1)), hold = clamp(1.28 - sl * 1.05, 0, 1);
        var u = i / (n - 1 || 1), edge = Math.pow(1 - Math.pow(Math.abs(2 * u - 1), Math.max(3, len * 14)), .5);
        var x = q.x + i * LEDGES.step, nz = .78 + .16 * Math.sin(x * 6.1 + ph) + .1 * Math.sin(x * 14.3 + ph2) + .04 * Math.sin(x * 37);
        hs.push(hold * edge * nz * Math.min(1, .35 + len * 1.5));
      }
      for (var k = 0; k < 3; k++) hs = hs.map(function (v, j) { return (hs[Math.max(0, j - 1)] + v * 2 + hs[Math.min(n - 1, j + 1)]) / 4; });
      return { x: q.x, y: q.y, h: hs, m: top ? o.max || .125 : (o.max || .125) * .55, top: top };
    });
    var draw = function () {
      g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.save(); g.scale(fs, fs); g.translate(PX, PT + LEDGES.base);
      runs.forEach(function (q) {
        var n = q.y.length, st = LEDGES.step, k = q.m * grow, i, X = function (j) { return q.x + j * st; };
        g.beginPath(); for (i = 0; i < n; i++) { if (q.h[i] * k < .004) { continue; } g.lineTo(X(i), q.y[i] - .004); } for (i = n - 1; i >= 0; i--) { if (q.h[i] * k < .004) continue; g.lineTo(X(i), q.y[i] + .02 + q.h[i] * k * .42); } g.closePath(); g.fillStyle = o.shade || 'rgba(60,22,0,.42)'; g.fill();
        g.beginPath(); var go = false;
        for (i = 0; i < n; i++) { var y = q.y[i] - q.h[i] * k; if (!go) { g.moveTo(X(i) - .006, q.y[i] + .008); go = true; } g.lineTo(X(i), y); }
        for (i = n - 1; i >= 0; i--) g.lineTo(X(i) + (i === n - 1 ? .006 : 0), q.y[i] + q.h[i] * k * .16 + .004 * Math.sin(X(i) * 21));
        g.closePath(); var mn = Math.min.apply(null, q.y) - q.m, mx = Math.max.apply(null, q.y); var gr = g.createLinearGradient(0, mn, 0, Math.min(mx, mn + .4)); gr.addColorStop(0, '#ffffff'); gr.addColorStop(.28, '#fbfcff'); gr.addColorStop(1, '#d5deeb'); g.fillStyle = gr; g.fill();
      });
      g.restore();
    };
    var size = function () { var f = parseFloat(getComputedStyle(h1).fontSize); if (Math.abs(f - fs) < .1) return; fs = f; var w = LEDGES.wDom + PX * 2, h = 1.3 + PT; cv.style.cssText = 'left:' + (-PX * fs) + 'px;top:' + (-PT * fs) + 'px;width:' + w * fs + 'px;height:' + h * fs + 'px'; cv.width = w * fs * DPR; cv.height = h * fs * DPR; draw(); };
    size(); W.addEventListener('resize', size);
    var t0 = 0; var up = function (t) { if (!t0) t0 = t; var u = clamp((t - t0 - 500) / 9000, 0, 1); grow = 1 - Math.pow(1 - u, 2.2); draw(); if (u < 1) requestAnimationFrame(up); }; requestAnimationFrame(up);
  };
  var pileBtn = function (b, seed, o) {
    if (!b) return; o = o || {}; var cv = mk('canvas', 'nl-pile', b), g = cv.getContext('2d'), R = rnd(seed || 5), a = R() * 9, c = R() * 9, w = 0, grow = 0;
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative'; b.style.overflow = 'visible';
    var M = o.m || 11, draw = function () {
      g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w + 8, 40); g.translate(4, o.y || 18); var rad = o.rad || 13, x0 = 3, x1 = w - 3, n = Math.round((x1 - x0) / (o.step || 3)), P = [], f = o.f || 1;
      for (var i = 0; i <= n; i++) { var x = x0 + (x1 - x0) * i / n, d = Math.min(x, w - x), e = d < rad ? rad - Math.sqrt(Math.max(0, rad * rad - (rad - d) * (rad - d))) : 0, u = i / n, ed = Math.pow(1 - Math.pow(Math.abs(2 * u - 1), o.ex || 22), .5); P.push([x, e, ed * (.66 + .2 * Math.sin(x * .045 * f + a) + .12 * Math.sin(x * .11 * f + c)) * M * grow]); }
      g.beginPath(); P.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](p[0], p[1] - p[2]); }); P.slice().reverse().forEach(function (p) { g.lineTo(p[0], p[1] + p[2] * .3 + .6 * Math.sin(p[0] * .2)); }); g.closePath();
      var gr = g.createLinearGradient(0, -M, 0, 6); gr.addColorStop(0, '#fff'); gr.addColorStop(.6, '#f6f8fc'); gr.addColorStop(1, '#cfd8e6'); g.shadowColor = o.shade || 'rgba(70,25,0,.45)'; g.shadowBlur = 3 * DPR; g.shadowOffsetY = 1.5 * DPR; g.fillStyle = gr; g.fill(); g.shadowColor = 'transparent';
    };
    var size = function () { var q = b.offsetWidth; if (q === w || !q) return; w = q; cv.style.cssText = 'left:-5px;top:-19px;width:' + (w + 8) + 'px;height:40px'; cv.width = (w + 8) * DPR; cv.height = 40 * DPR; draw(); };
    size(); W.addEventListener('resize', size);
    var t0 = 0, up = function (t) { if (!t0) t0 = t; var u = clamp((t - t0 - 900) / 8000, 0, 1); grow = 1 - Math.pow(1 - u, 2); draw(); if (u < 1) requestAnimationFrame(up); }; requestAnimationFrame(up);
  };

  var hat = function (h1, cls) {
    if (!h1) return; var s = mk('span', 'nl-hat' + (cls || ''), h1);
    s.innerHTML = '<svg viewBox="0 0 200 170" width="100%" height="100%"><defs>' +
      '<linearGradient id="nlh1" x1="0" y1="0" x2="1" y2=".55"><stop offset="0" stop-color="#ff4a4a"/><stop offset=".34" stop-color="#d9141f"/><stop offset=".75" stop-color="#a30612"/><stop offset="1" stop-color="#6d020a"/></linearGradient>' +
      '<linearGradient id="nlh2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#f1f3f8"/><stop offset="1" stop-color="#b9c2d2"/></linearGradient>' +
      '<radialGradient id="nlh3" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#eef1f7"/><stop offset="1" stop-color="#a9b3c6"/></radialGradient>' +
      '<filter id="nlf" x="-15%" y="-30%" width="130%" height="160%"><feTurbulence type="fractalNoise" baseFrequency=".16" numOctaves="3" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="9" xChannelSelector="R" yChannelSelector="G"/></filter>' +
      '<filter id="nlb" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.2"/></filter><clipPath id="nlc"><path d="M25 128C28 84 52 34 96 17c30-11 62 2 80 30 6 10 9 22 9 33-12-13-24-18-35-16 4 22 5 44 4 64z"/></clipPath></defs>' +
      '<path d="M25 128C28 84 52 34 96 17c30-11 62 2 80 30 6 10 9 22 9 33-12-13-24-18-35-16 4 22 5 44 4 64z" fill="url(#nlh1)"/>' +
      '<g clip-path="url(#nlc)"><path d="M150 64c-14-18-34-24-52-20 24 4 38 18 46 40 4 14 5 30 4 46h14z" fill="#4e0107" opacity=".55" filter="url(#nlb)"/><path d="M40 118C46 82 64 48 94 32" fill="none" stroke="#ff8a84" stroke-width="7" opacity=".5" filter="url(#nlb)"/><path d="M78 122c0-30 8-54 24-70" fill="none" stroke="#5c030a" stroke-width="6" opacity=".4" filter="url(#nlb)"/><path d="M112 22c24-4 46 8 60 32" fill="none" stroke="#ff7a74" stroke-width="5" opacity=".42" filter="url(#nlb)"/></g>' +
      '<g filter="url(#nlf)"><rect x="10" y="114" width="160" height="38" rx="19" fill="url(#nlh2)"/><circle cx="182" cy="92" r="21" fill="url(#nlh3)"/></g></svg>';
  };

  var COL = [['#ffb45a', '#ff8410', '#7a3300', '255,140,30'], ['#fff0d2', '#ffcf85', '#8a5a1c', '255,205,130'], ['#ff8a78', '#f0281e', '#5e0604', '255,60,40']];
  var garland = function (host, o) {
    var cv = mk('canvas', 'nl-lights', host), g = cv.getContext('2d'), w = 0, B = [], C = [], H = o.h; cv.style.height = H + 'px'; if (o.top != null) cv.style.top = o.top + 'px';
    var bulb = function (c, s) {   // ampoule allumée : verre, filament, reflet, culot
      var k = D.createElement('canvas'), bw = 30 * s, bh = 46 * s; k.width = bw * DPR * 2; k.height = bh * DPR * 2; var x = k.getContext('2d'); x.scale(DPR * 2 * s, DPR * 2 * s);
      x.fillStyle = '#15120f'; x.beginPath(); x.moveTo(10.5, 1); x.lineTo(19.5, 1); x.lineTo(20.2, 12); x.lineTo(9.8, 12); x.closePath(); x.fill(); x.fillStyle = 'rgba(255,255,255,.13)'; x.fillRect(12, 1.5, 1.6, 10); x.strokeStyle = 'rgba(0,0,0,.7)'; x.lineWidth = .8; [4, 6.6, 9.2].forEach(function (y) { x.beginPath(); x.moveTo(10, y); x.lineTo(20, y); x.stroke(); });
      x.beginPath(); x.moveTo(10.6, 12); x.bezierCurveTo(4.6, 17, 3.8, 25, 7.6, 32.5); x.bezierCurveTo(10, 37.5, 13.4, 41.6, 15, 44); x.bezierCurveTo(16.6, 41.6, 20, 37.5, 22.4, 32.5); x.bezierCurveTo(26.2, 25, 25.4, 17, 19.4, 12); x.closePath();
      var gr = x.createRadialGradient(15, 24, 1, 15, 26, 18); gr.addColorStop(0, '#fffdf4'); gr.addColorStop(.22, c[0]); gr.addColorStop(.62, c[1]); gr.addColorStop(1, c[2]); x.fillStyle = gr; x.fill(); x.save(); x.clip();
      x.fillStyle = 'rgba(255,255,255,.55)'; x.beginPath(); x.ellipse(10, 21, 1.5, 5.5, .22, 0, TAU); x.fill(); x.fillStyle = 'rgba(255,255,255,.22)'; x.beginPath(); x.ellipse(20.6, 27, 1, 5, -.25, 0, TAU); x.fill(); x.restore(); return { c: k, w: bw, h: bh };
    };
    var halo = function (rgb, r) { var k = D.createElement('canvas'); k.width = k.height = 256; var x = k.getContext('2d'), gr = x.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, 'rgba(' + rgb + ',.5)'); gr.addColorStop(.12, 'rgba(' + rgb + ',.27)'); gr.addColorStop(.35, 'rgba(' + rgb + ',.09)'); gr.addColorStop(1, 'rgba(' + rgb + ',0)'); x.fillStyle = gr; x.fillRect(0, 0, 256, 256); return { c: k, r: r }; };
    var bok = function (rgb) { var k = D.createElement('canvas'); k.width = k.height = 160; var x = k.getContext('2d'), gr = x.createRadialGradient(80, 80, 0, 80, 80, 76); gr.addColorStop(0, 'rgba(' + rgb + ',.5)'); gr.addColorStop(.6, 'rgba(' + rgb + ',.42)'); gr.addColorStop(.85, 'rgba(' + rgb + ',.16)'); gr.addColorStop(1, 'rgba(' + rgb + ',0)'); x.fillStyle = gr; x.fillRect(0, 0, 160, 160); return k; };
    var S = COL.map(function (c) { return { b: bulb(c, o.s || 1), h: halo(c[3], o.halo || 120), k: bok(c[3]) }; });
    var layout = function () {
      var r = cv.getBoundingClientRect(); if (Math.abs(r.width - w) < 1) return; w = r.width; cv.width = w * DPR; cv.height = H * DPR; B = []; C = [];
      var R = rnd(o.seed || 11), n = Math.max(1, Math.round(w / o.span)), sp = w / n, idx = 0;
      if (o.back) { var m = Math.max(2, Math.round(w / (o.span * .74))), sq = w / m; for (var q = 0; q < m; q++) for (var j = 1; j < 8; j++) { var u0 = j / 8; B.push({ z: 0, x: sq * (q + u0) + R() * 8, y: o.y0 - 12 + 4 * o.back * (.75 + R() * .5) * u0 * (1 - u0), c: (q * 8 + j) % 3, r: (o.bokeh || 15) * (.7 + R() * .6), ph: R() * TAU, on: R() }); } }
      for (var i = 0; i < n; i++) {
        var sag = o.sag * (.82 + R() * .36), y0 = o.y0 + (i ? C[i - 1].y1 - o.y0 : 0), y1 = o.y0 + (i === n - 1 ? 0 : R() * 8 - 4); C.push({ x0: i * sp, x1: (i + 1) * sp, y0: y0, y1: y1, s: sag });
        var cnt = Math.max(3, Math.round(sp / o.gap)); for (var k = 0; k < cnt; k++) { var u = (k + .5) / cnt, x = sp * (i + u), y = y0 + (y1 - y0) * u + 4 * sag * u * (1 - u); B.push({ z: 1, x: x, y: y, tilt: -(y1 - y0 + 4 * sag * (1 - 2 * u)) / sp * .35, c: idx++ % 3, ph: R() * TAU, on: x / w }); }
      }
    };
    layout(); W.addEventListener('resize', layout);
    var t0 = 0;
    loop(cv, function (t) {
      if (!t0) t0 = t; var T = (t - t0) / 1000; g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w, H);
      var lit = function (b) { var s = T - .5 - b.on * 1.1; if (s < 0) return 0; var k = clamp(s / .5, 0, 1); if (s < .5) k *= .55 + .45 * Math.abs(Math.sin(s * 34)); return k * (.86 + .14 * Math.sin(T * (1 + (b.ph % 1)) + b.ph)); };
      g.globalCompositeOperation = 'lighter';
      B.forEach(function (b) { if (b.z) return; g.globalAlpha = lit(b) * .26; g.drawImage(S[b.c].k, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2); });
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      var sw = Math.sin(T * .7) * 2.2; g.strokeStyle = '#1d1712'; g.lineWidth = o.s > .7 ? 2.4 : 1.6; g.lineCap = 'round'; g.beginPath(); C.forEach(function (c) { g.moveTo(c.x0, c.y0); g.quadraticCurveTo((c.x0 + c.x1) / 2 + sw, (c.y0 + c.y1) / 2 + c.s * 2, c.x1, c.y1); }); g.stroke(); g.strokeStyle = 'rgba(255,190,120,.16)'; g.lineWidth = .7; g.stroke();
      B.forEach(function (b) {
        if (!b.z) return; var k = lit(b), s = S[b.c], a = b.tilt + Math.sin(T * 1.1 + b.x * .006) * .05, x = b.x + sw * .5; g.save(); g.translate(x, b.y - 1); g.rotate(a);
        g.globalAlpha = 1; if (k < .98) { g.filter = 'none'; } g.drawImage(s.b.c, -s.b.w / 2, 0, s.b.w, s.b.h); if (k < 1) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = (1 - k) * .72; g.fillStyle = '#080605'; g.fillRect(-s.b.w / 2, 0, s.b.w, s.b.h); g.globalCompositeOperation = 'source-over'; }
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = k; var r = s.h.r; g.drawImage(s.h.c, -r, s.b.h * .56 - r, r * 2, r * 2); g.restore();
      });
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    });
    return cv;
  };

  var tree = function () {
    var cv = mk('canvas', 'nl-tree', hero, hero.querySelector('.o-in')), gl = cv.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true }); if (!gl) { cv.remove(); return false; }
    var sh = function (v, f) { var p = gl.createProgram(); [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(function (s) { var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }); gl.linkProgram(p); return p; };
    var CAM = 'uniform float uA,uAsp,uT,uIn;uniform vec2 uOff;const float F=3.1;vec3 view(vec3 p){float c=cos(uA),s=sin(uA);p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c);float k=.12;float ck=cos(k),sk=sin(k);p=vec3(p.x,p.y*ck-p.z*sk,p.y*sk+p.z*ck);return p;}vec4 proj(vec3 v){float z=4.-v.z;return vec4((v.x*F+uOff.x*z)/uAsp,v.y*F+uOff.y*z,(z-2.)/4.*z,z);}';
    var R = rnd(2024), RAD = .5, TOP = .86, BOT = -.74, rad = function (y) { return RAD * Math.pow((TOP - y) / (TOP - BOT), .92); };
    var L = [], tiers = 30;
    for (var t = 0; t < tiers; t++) {
      var f = (t + .5) / tiers, y = TOP - .03 - (TOP - BOT - .03) * Math.pow(f, .93), r = rad(y) * (1 + (R() - .5) * .05), nb = Math.round(7 + 24 * f);
      for (var b = 0; b < nb; b++) {
        var a = TAU * (b + R() * .8) / nb + t * 1.7, len = r * (.82 + R() * .26), ca = Math.cos(a), sa = Math.sin(a), nn = Math.round(20 + 62 * f), drop = .1 + .16 * f;
        for (var n = 0; n < nn; n++) {
          var u = Math.pow((n + R()) / nn, .72), q = len * u, yy = y + .035 * u - drop * len * 1.5 * u * u, nl = (.032 + .03 * f) * (1.1 - u * .55), da = (R() - .5) * 2.3, up = (R() - .42) * .95;
          var dx = ca * Math.cos(da) - sa * Math.sin(da), dz = sa * Math.cos(da) + ca * Math.sin(da), lt = .25 + .75 * u * u;
          var g0 = R(); L.push(ca * q, yy, sa * q, lt * .55, g0, ca * q + dx * nl, yy + up * nl, sa * q + dz * nl, lt, g0);
        }
      }
    }
    var LB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, LB); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L), gl.STATIC_DRAW); var LN = L.length / 5;
    var PL = sh('attribute vec3 p;attribute vec2 l;varying vec3 c;' + CAM + 'void main(){vec3 v=view(p);gl_Position=proj(v);float d=smoothstep(-.5,.5,v.z);float w=.5+.5*sin(p.y*23.+atan(p.z,p.x)*3.);vec3 g=mix(vec3(.014,.05,.026),vec3(.1,.26,.11),l.x*(.65+.5*l.y));vec3 warm=vec3(1.,.52,.15)*pow(l.x,3.)*(.09+.27*w*w)*uIn;c=(g+warm)*(.2+.95*d);}',
      'precision mediump float;varying vec3 c;void main(){gl_FragColor=vec4(c,1.);}');
    var P = [], i; for (i = 0; i < 230; i++) { var h = i / 230, py = TOP - .07 - (TOP - BOT - .1) * Math.pow(h, .8), pa = h * TAU * 7.2, pr = rad(py) * 1.0 + .012; P.push(Math.cos(pa) * pr, py - .035 * h, Math.sin(pa) * pr, .8 + R() * .5, R()); }
    for (i = 0; i < 150; i++) { var y2 = TOP - .1 - (TOP - BOT - .12) * Math.sqrt(R()), a2 = R() * TAU, r2 = rad(y2) * (.8 + R() * .2); P.push(Math.cos(a2) * r2, y2, Math.sin(a2) * r2, .4 + R() * .35, R()); }
    var PB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, PB); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW); var PN = P.length / 5;
    var PP = sh('attribute vec3 p;attribute vec2 s;varying float a;varying float w;uniform float uH;' + CAM + 'void main(){vec3 v=view(p);gl_Position=proj(v);gl_Position.z-=.02;float tw=.72+.28*sin(uT*(1.2+s.y*2.)+s.y*40.);float on=smoothstep(0.,.12,uIn*1.25-(' + TOP.toFixed(2) + '-p.y)/' + (TOP - BOT).toFixed(2) + ');a=tw*on*(.3+.7*smoothstep(-.35,.35,v.z));w=s.y;gl_PointSize=uH*.052*s.x*F/gl_Position.w;}',
      'precision mediump float;varying float a;varying float w;void main(){float d=length(gl_PointCoord-.5)*2.;float k=exp(-d*d*42.)*1.25+exp(-d*d*6.)*.2*(1.-d);if(d>1.)discard;vec3 c=mix(vec3(1.,.55,.16),vec3(1.,.8,.5),step(.6,w));gl_FragColor=vec4((c*k+vec3(1.,.95,.85)*exp(-d*d*130.))*a,0.);}');
    var tiles = [].slice.call(D.querySelectorAll('.o-game-tile:not([aria-hidden])')), G = [], A = [], N = Math.min(tiles.length, 16);
    for (i = 0; i < N; i++) { var e = (i + .75) / N, by = .44 - 1.06 * Math.pow(e, .86), ba = i * 2.399 + .4, br = rad(by) + .02; G.push({ p: [Math.cos(ba) * br, by, Math.sin(ba) * br], r: .078 + .03 * e, i: i, name: tiles[i].getAttribute('aria-label') || '', href: tiles[i].href }); }
    for (i = 0; i < 46; i++) { var sy = .68 - 1.36 * Math.pow((i + R()) / 46, .8), s2 = i * 2.399 + 1.5, sr = rad(sy) * .97; var cp = [Math.cos(s2) * sr, sy, Math.sin(s2) * sr], rr = .017 + .016 * R(), bad = G.some(function (q) { return Math.hypot(q.p[0] - cp[0], q.p[1] - cp[1], q.p[2] - cp[2]) < q.r + rr + .012; }); if (!bad) A.push({ p: cp, r: rr, i: -1 - (i % 3) }); }
    var QB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, QB); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var PQ = sh('attribute vec2 q;uniform vec3 uP;uniform float uR;varying vec2 v;varying float d;varying float yaw;' + CAM + 'void main(){v=q;vec3 c=view(uP);d=smoothstep(-.5,.45,c.z);yaw=clamp(c.x*.8,-.3,.3);gl_Position=proj(c+vec3(q*uR,0.));gl_Position.z-=.06;}',
      'precision highp float;varying vec2 v;varying float d;varying float yaw;uniform sampler2D uTex;uniform float uK,uHot,uIn2;void main(){float r=dot(v,v);' +
      'if(r>1.)discard;float z=sqrt(1.-r);vec3 n=vec3(v,z);float fr=pow(1.-z,2.6);' +
      'vec3 base=uK<.5?vec3(.034,.018,.008):uK<1.5?vec3(.62,.2,.02):uK<2.5?vec3(.42,.03,.02):vec3(.5,.33,.16);' +
      'float up=n.y*.5+.5;vec3 c=base*(.28+.95*pow(up,1.5));' +
      'vec3 l1=normalize(vec3(-.5,.75,.62));float s1=pow(max(dot(n,l1),0.),90.),s2=pow(max(dot(n,l1),0.),9.);' +
      'vec3 l2=normalize(vec3(.72,-.3,.55));float s3=pow(max(dot(n,l2),0.),26.);' +
      'c+=vec3(1.,.86,.66)*(s1*1.25+s2*.11)+vec3(1.,.45,.1)*(s3*.26+fr*.62);' +
      'float refl=pow(max(0.,sin(n.x*15.+3.)*sin(n.y*19.+n.x*5.)),14.)*smoothstep(.35,.95,r);c+=vec3(1.,.62,.24)*refl*.5;' +
      'if(uK<.5){float cy=cos(yaw),sy=sin(yaw);vec3 m=vec3(n.x*cy-n.z*sy,n.y,n.x*sy+n.z*cy);vec2 uv=vec2(.5+asin(clamp(m.x,-1.,1.))*.46,.5-asin(clamp(m.y,-1.,1.))*.46);float o=texture2D(uTex,uv,-.35).r;c+=vec3(1.,.47,.07)*o*(1.5+uHot*.9)*(.45+.55*z);c+=vec3(.1,.048,.012)*z;}' +
      'c*=(.3+.82*d)*uIn2;float aa=smoothstep(1.,.955,r);gl_FragColor=vec4(c*aa,aa);}');
    var gold = function (im) {
      var n = 512, c = D.createElement('canvas'); c.width = c.height = n; var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, n, n); var d; try { d = x.getImageData(0, 0, n, n); } catch (e) { return null; }
      var a = d.data, x0 = n, x1 = 0, y0 = n, y1 = 0, i, X, Y, hist = [], v;
      for (i = 0; i < a.length; i += 4) { v = Math.max(0, a[i] - a[i + 2] * 1.1 - 34); X = (i / 4) % n; Y = (i / 4 / n) | 0; if (Y > n * .735 || Y < n * .04 || X < n * .04 || X > n * .96) v = 0; hist.push(v); }
      var srt = hist.filter(function (q) { return q > 0; }).sort(function (p, q) { return p - q; }), hi = srt[Math.floor(srt.length * .985)] || 120, lo = hi * .5;
      for (i = 0; i < hist.length; i++) { v = clamp((hist[i] - lo) / (hi * .85 - lo), 0, 1); a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = v * 255; a[i * 4 + 3] = 255; if (v > .6) { X = i % n; Y = (i / n) | 0; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; } }
      if (x1 <= x0) return null; x.putImageData(d, 0, 0);
      var o = D.createElement('canvas'); o.width = o.height = 256; var g = o.getContext('2d'), m = Math.max(x1 - x0, y1 - y0) + 8, k = 186 / m, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); g.globalCompositeOperation = 'lighten'; g.imageSmoothingQuality = 'high';
      for (i = 0; i < 9; i++) { var ox = (i % 3 - 1) * 1.1, oy = ((i / 3 | 0) - 1) * 1.1; g.drawImage(c, 0, 0, n, n, 128 - cx * k + ox, 128 - cy * k + oy, n * k, n * k); } return o;
    };
    var tex = G.map(function (q, k) {
      var tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([8, 5, 2, 255]));
      var im = new Image(), src = tiles[k].querySelector('img'); im.onload = function () { var c = gold(im); if (!c) return; gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); q.ok = true; };
      im.src = src ? (src.currentSrc || src.src) : ''; return tx;
    });
    var PS = sh('attribute vec2 q;uniform vec3 uP;uniform float uR;varying vec2 v;' + CAM + 'void main(){v=q;vec3 c=view(uP);gl_Position=proj(c+vec3(q*uR,0.));gl_Position.z=0.;}',
      'precision highp float;varying vec2 v;uniform float uIn2,uT2;float star(vec2 p,float r,float rf){vec2 k1=vec2(.809017,-.587785),k2=vec2(-.809017,-.587785);p.x=abs(p.x);p-=2.*max(dot(k1,p),0.)*k1;p-=2.*max(dot(k2,p),0.)*k2;p.x=abs(p.x);p.y-=r;vec2 ba=rf*vec2(.587785,.809017)-vec2(0.,1.);float h=clamp(dot(p,ba)/dot(ba,ba),0.,r);return length(p-ba*h)*sign(p.y*ba.x-p.x*ba.y);}void main(){float d=star(v,.36,.46),L=length(v);float f=smoothstep(.006,-.006,d);float a=atan(v.x,v.y),s=6.28318/5.;float k=mod(a+s*.5,s)-s*.5;float face=k>0.?1.:.66;vec3 c=mix(vec3(1.,.47,.05),vec3(1.,.86,.55),smoothstep(.34,0.,L))*face;float g=exp(-L*L*9.)*.55+exp(-L*5.)*.3;g*=1.-smoothstep(.7,1.,L);g*=.92+.08*sin(uT2*1.7);gl_FragColor=vec4((c*f+vec3(1.,.5,.12)*g*(1.-f*.6))*uIn2,f*uIn2);}');
    var loc = function (p, n) { return gl.getUniformLocation(p, n); }, U = {}; [['L', PL], ['P', PP], ['Q', PQ], ['S', PS]].forEach(function (q) { var o = {}; ['uA', 'uAsp', 'uT', 'uIn', 'uOff', 'uH', 'uP', 'uR', 'uTex', 'uK', 'uHot', 'uIn2', 'uT2'].forEach(function (n) { o[n] = loc(q[1], n); }); U[q[0]] = o; });
    var w = 0, h2 = 0, asp = 1, off = [0, 0], small = false;
    var size = function () { var r = cv.getBoundingClientRect(); if (Math.abs(r.width - w) < 1 && Math.abs(r.height - h2) < 1) return; w = r.width; h2 = r.height; cv.width = w * DPR; cv.height = h2 * DPR; asp = w / h2; small = W.innerWidth <= 900; off = small ? [0, -.06] : [.0, -.03]; };
    size(); W.addEventListener('resize', size);
    var attr = function (p, n, s, st, o) { var l = gl.getAttribLocation(p, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, st * 4, o * 4); return l; };
    var ang = .5, vel = 0, drag = null, hot = -1, T0 = 0, mouse = null, front = -1, nameEl = null, idle = 0;
    var old = hero.querySelector('.o-game'); if (old && G.length) { nameEl = mk('p', 'nl-name', old.parentNode, old); }
    var say = function (k) { if (k === front || !nameEl || k < 0) return; front = k; nameEl.innerHTML = ''; var em = D.createElement('em'); em.textContent = G[k].name; nameEl.appendChild(em); nameEl.appendChild(D.createTextNode(' cheats')); if (nameEl.animate) nameEl.animate([{ opacity: 0, transform: 'translateY(.4em)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.6,.3,1)' }); };
    var scr = function (p) { var c = Math.cos(ang), s = Math.sin(ang), x = p[0] * c + p[2] * s, z = -p[0] * s + p[2] * c, y = p[1], ck = Math.cos(.12), sk = Math.sin(.12), y3 = y * ck - z * sk, z3 = y * sk + z * ck, d = 4 - z3; return { x: ((x * 3.1 + off[0] * d) / asp / d * .5 + .5) * w, y: (.5 - (y3 * 3.1 + off[1] * d) / d * .5) * h2, z: z3, k: 3.1 / d * h2 * .5 }; };
    var pick = function (mx, my) { var best = -1, bz = -9; G.forEach(function (q, k) { var s = scr(q.p); if (s.z > -.05 && Math.hypot(mx - s.x, my - s.y) < q.r * s.k * 1.08 && s.z > bz) { bz = s.z; best = k; } }); return best; };
    var at = function (e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, a: ang, m: 0, t: performance.now() }; vel = 0; cv.classList.add('is-drag'); try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
    cv.addEventListener('pointermove', function (e) { mouse = at(e); if (drag) { var n = drag.a + (e.clientX - drag.x) / (small ? 130 : 210); vel = (n - ang) * .9; ang = n; drag.m = Math.max(drag.m, Math.abs(e.clientX - drag.x)); } });
    var endDrag = function (e) { if (!drag) return; var m = drag.m; drag = null; cv.classList.remove('is-drag'); if (m < 6 && e.type === 'pointerup') { var q = at(e), k = pick(q[0], q[1]); if (k >= 0) { var u = new URL(G[k].href); if (CFG.preview) u.searchParams.set('noel', V); W.location.href = u.href; } } };
    cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag); cv.addEventListener('pointerleave', function () { mouse = null; });
    gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
    loop(cv, function (t, dt) {
      if (!T0) T0 = t; var T = (t - T0) / 1000, In = clamp((T - .2) / 2.2, 0, 1), ease = 1 - Math.pow(1 - In, 2);
      if (mouse && !drag) { hot = pick(mouse[0], mouse[1]); cv.classList.toggle('is-hit', hot >= 0); } else if (!mouse) { hot = -1; }
      if (!drag) { vel *= Math.pow(.95, dt / 16.7); ang += vel + (hot >= 0 ? 0 : .00017 * dt); }
      if (hot >= 0) { say(hot); idle = T; } else if (T - idle > 3.2 || front < 0) { var bz = -9, bk = -1; G.forEach(function (q, k) { var s = scr(q.p), v = s.z - Math.abs(s.x - w / 2) / h2 * .5; if (v > bz) { bz = v; bk = k; } }); say(bk); idle = T; }
      gl.viewport(0, 0, cv.width, cv.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      var cam = function (p, u) { gl.useProgram(p); gl.uniform1f(u.uA, ang); gl.uniform1f(u.uAsp, asp); gl.uniform1f(u.uT, T); gl.uniform1f(u.uIn, ease); gl.uniform2f(u.uOff, off[0], off[1]); };
      gl.disable(gl.BLEND); gl.depthMask(true);
      cam(PL, U.L); gl.bindBuffer(gl.ARRAY_BUFFER, LB); attr(PL, 'p', 3, 5, 0); attr(PL, 'l', 2, 5, 3); gl.drawArrays(gl.LINES, 0, LN);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      cam(PQ, U.Q); gl.bindBuffer(gl.ARRAY_BUFFER, QB); gl.disableVertexAttribArray(1); attr(PQ, 'q', 2, 2, 0); gl.uniform1i(U.Q.uTex, 0); gl.uniform1f(U.Q.uIn2, .25 + .75 * ease);
      A.concat(G).map(function (q) { return { q: q, z: scr(q.p).z }; }).sort(function (a, b) { return a.z - b.z; }).forEach(function (o) { var q = o.q; gl.uniform3fv(U.Q.uP, q.p); var hit = q.i >= 0 && q.i === hot; q.s = (q.s || 0) + ((hit ? 1 : 0) - (q.s || 0)) * .16; gl.uniform1f(U.Q.uR, q.r * (1 + .14 * q.s)); gl.uniform1f(U.Q.uK, q.i >= 0 ? 0 : -q.i); gl.uniform1f(U.Q.uHot, q.s); if (q.i >= 0) gl.bindTexture(gl.TEXTURE_2D, tex[q.i]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); });
      gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      cam(PP, U.P); gl.uniform1f(U.P.uH, cv.height * .5); gl.bindBuffer(gl.ARRAY_BUFFER, PB); attr(PP, 'p', 3, 5, 0); attr(PP, 's', 2, 5, 3); gl.drawArrays(gl.POINTS, 0, PN);
      gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); cam(PS, U.S); gl.bindBuffer(gl.ARRAY_BUFFER, QB); attr(PS, 'q', 2, 2, 0); gl.uniform3f(U.S.uP, 0, TOP + .045, 0); gl.uniform1f(U.S.uR, .27); gl.uniform1f(U.S.uIn2, ease); gl.uniform1f(U.S.uT2, T); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.DEPTH_TEST);
    });
    return true;
  };

  var small = W.innerWidth <= 900;
  if (hero) {
    var h1 = hero.querySelector('.o-h1'), cta = hero.querySelector('.o-cta .btn--primary');
    if (V === 1) { snow(hero, { before: hero.querySelector('.o-in'), per: small ? 6500 : 7600, max: 210 }); pileTitle(h1, {}); pileBtn(cta, 5); }
    if (V === 2) { garland(hero, small ? { top: 0, h: 260, y0: 66, span: 195, sag: 17, gap: 38, s: .56, halo: 74, back: 0, bokeh: 10, seed: 5 } : { top: 0, h: 420, y0: 78, span: 640, sag: 92, gap: 66, s: .95, halo: 135, back: 60, bokeh: 17, seed: 11 }); }
    if (V === 3) { hat(h1); snow(hero, { before: hero.querySelector('.o-in'), per: small ? 3800 : 5200, max: 320 }); pileTitle(h1, { shade: 'rgba(90,0,8,.5)' }); pileBtn(cta, 9); }
    if (V === 4) { if (tree()) snow(hero, { before: hero.querySelector('.o-in'), per: 22000, max: 70, speed: .7 }); else D.documentElement.classList.remove('nl-4'); }
  } else if (hd && CFG.deco !== 0) {
    var top = mk('div', 'nl-top', D.body, D.body.firstChild); if (V === 3) hat(hd.querySelector('.o-logo__m'), ' is-logo');
    if (V === 2) { top.style.cssText = 'z-index:51;-webkit-mask-image:none;mask-image:none'; garland(top, { top: 0, h: small ? 150 : 165, y0: small ? 65 : 77, span: small ? 190 : 300, sag: 6, gap: small ? 32 : 43, s: .34, halo: 40, seed: 7 }); }
    else snow(top, { per: small ? 5200 : 8200, max: 90 });
  }
  if (V === 3 && CFG.deco !== 0) snow(D.body, { cls: 'nl-snowall', per: small ? 3800 : 5200, max: small ? 180 : 300, alpha: .9, nobig: 1 });
  if (V === 3 && W.MutationObserver) {
    var swap = function (im) { if (!im || im._nl || !/\/wp-content\/uploads\/(?!r2k-noel)/.test(im.src)) return; var o = im.src; im._nl = 1; im.addEventListener('error', function () { im.src = o; }, { once: true }); im.src = o.replace(/\/uploads\/(.+?)(?:\.webp)?(?:\?.*)?$/, '/uploads/r2k-noel/img/$1.webp?v=' + (CFG.iv || 1)); setTimeout(function () { im._nl = 0; }, 400); };
    new MutationObserver(function () { [].forEach.call(D.querySelectorAll('.r2k-sp img'), swap); }).observe(D.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }
  var promo = D.querySelector('.nl-promo'), mnav = D.querySelector('.o-mnav');
  if (promo) {
    var red = /nl-promo--1/.test(promo.className);
    snow(promo, { cls: 'nl-snow nl-promo__snow', before: promo.firstChild, per: red ? 1300 : 2400, min: small ? 10 : 18, max: red ? 64 : 34, speed: .42, small: 1 });
    if (red) pileBtn(promo.querySelector('.nl-promo__p'), 3, { m: 8, rad: 8, f: 3, ex: 5, y: 19.5, step: 1.5, shade: 'rgba(20,0,3,.6)' });
    var end = +promo.getAttribute('data-end') * 1000, left = promo.querySelector('.nl-promo__c b');
    if (end) {
      var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
      var tickc = function () {
        var s = Math.floor((end - Date.now()) / 1000);
        if (s <= 0) { promo.parentNode.removeChild(promo); return; }   // promotion terminée : la ligne s'en va
        if (left) left.textContent = Math.floor(s / 86400) + 'd ' + p2(Math.floor(s % 86400 / 3600)) + 'h ' + p2(Math.floor(s % 3600 / 60)) + 'm ' + p2(s % 60) + 's';
        setTimeout(tickc, 1000 - (end - Date.now()) % 1000 + 5);
      };
      tickc();
    }
  }
  if (promo && mnav && hd && W.MutationObserver) {
    new MutationObserver(function () {
      if (D.documentElement.classList.contains('o-mnav-open')) mnav.style.top = promo.parentNode ? Math.max(0, Math.round(hd.getBoundingClientRect().bottom)) + 'px' : '';
    }).observe(D.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  if (CFG.preview) {
    var to = function (u, n) { var x = new URL(u, W.location.href); x.searchParams.set('noel', n); return x.href; };
    var bar = D.createElement('div'); bar.className = 'nl-bar'; [['1', 'Neige'], ['2', 'Guirlande'], ['3', 'Rouge'], ['4', 'Sapin']].forEach(function (q) { var a = D.createElement('a'); a.href = to(W.location.href, q[0]); a.textContent = q[0] + ' ' + q[1]; if (+q[0] === V) a.className = 'is-on'; a.setAttribute('data-nl', ''); bar.appendChild(a); }); if (V !== 3) D.body.appendChild(bar);   // 3 = version choisie (17 déc.) : montrée telle qu'elle sera
    [].forEach.call(D.querySelectorAll('form[method=get]'), function (f) { var i = D.createElement('input'); i.type = 'hidden'; i.name = 'noel'; i.value = V; f.appendChild(i); });
    D.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href]'); if (!a || a.hasAttribute('data-nl') || a.target === '_blank') return; var u; try { u = new URL(a.href, W.location.href); } catch (_) { return; } if (u.origin !== W.location.origin || (u.hash && u.pathname === W.location.pathname) || /add-to-cart|logout|remove_item|wp-admin|wp-login/.test(u.href)) return; a.href = to(a.href, V); }, true);
  }
  W.R2K_NOEL_OK = 1;
})();
