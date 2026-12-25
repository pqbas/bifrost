// Animated art for Bifrost, the canvas below picks its scene with data-art
(() => {
  const W = 804, H = 430, TAU = Math.PI * 2;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (6 * x - 15) + 10); };
  const mix = (a, b, k) => a + (b - a) * k;

  // Points spread over whatever `draw` paints on a sheet, 400 x 400 unless told otherwise
  const sample = (n, depth, draw, w = 400, h = 400) => {
    const o = document.createElement('canvas'); o.width = w; o.height = h;
    const g = o.getContext('2d', { willReadFrequently: true });
    g.translate(w / 2, h / 2); g.lineWidth = 15; g.lineCap = g.lineJoin = 'round'; draw(g);
    const px = g.getImageData(0, 0, w, h).data, on = [];
    for (let i = 0; i < w * h; i++) if (px[i * 4 + 3] > 128) on.push(i);
    return Array.from({ length: n }, () => {
      const i = on[Math.floor(rnd() * on.length)];
      return [i % w - w / 2 + rnd(), Math.floor(i / w) - h / 2 + rnd(), (rnd() - .5) * depth];
    });
  };

  // A figure: its points, plus `solid`, the same drawing with crisp lines for when it is fully formed
  const figure = (n, draw) => {
    const Q = 4, sheet = document.createElement('canvas'); sheet.width = sheet.height = 400 * Q;
    const g = sheet.getContext('2d');
    g.scale(Q, Q); g.translate(200, 200); g.lineCap = g.lineJoin = 'round'; draw(g);
    const tints = {};
    const solid = (c, color, alpha, y = 0, narrow = 1) => {
      if (alpha <= 0) return;
      if (!tints[color]) {
        const o = tints[color] = document.createElement('canvas'); o.width = o.height = 400 * Q;
        const k = o.getContext('2d'); k.drawImage(sheet, 0, 0); k.globalCompositeOperation = 'source-in';
        k.fillStyle = color; k.fillRect(0, 0, 400 * Q, 400 * Q);
      }
      c.globalAlpha = alpha; c.drawImage(tints[color], -200 * narrow, y - 200, 400 * narrow, 400);
    };
    return { points: sample(n, 8, draw), solid };
  };

  // The step list on the left of each piece
  const list = (c, title, names, active, ink, accent, show = 1) => {
    const cy = H / 2;
    c.font = '400 23px "IBM Plex Mono", monospace'; c.textBaseline = 'middle';
    c.globalAlpha = .55 * show; c.fillStyle = ink; c.fillText(title, 44, cy - 66);
    names.forEach((name, i) => {
      const y = cy - 18 + i * 42, now = i === active;
      c.globalAlpha = (now ? 1 : .4) * show; c.fillStyle = now ? accent : ink;
      if (now) c.fillRect(44, y - 6, 11, 11);
      c.fillText(name, 70, y);
    });
  };

  // A word as points around `cx`, plus the place and radius of the dot of its i, which is left out
  const FONT = '500 218px Newsreader, Georgia, serif', LINE = 48;
  const spell = (n, before, after, cx) => {
    const mid = W / 2 - cx;
    let x0 = 0, left = 0;
    const points = sample(n, 6, (g) => {
      g.font = FONT;
      left = -g.measureText(`${before}i${after}`).width / 2;
      g.fillText(`${before}\u0131${after}`, left, LINE);
      x0 = left + g.measureText(before).width + g.measureText('i').width / 2;
    }, W, H).map(([x, y, z]) => [x + mid, y, z]);
    const o = document.createElement('canvas'); o.width = 200; o.height = H;
    const g = o.getContext('2d'); g.font = FONT; g.textAlign = 'center'; g.fillText('i', 100, H / 2 + LINE);
    const px = g.getImageData(0, 0, 200, H).data;
    const row = (y) => { let a = 0; for (let x = 0; x < 200; x++) a += px[(y * 200 + x) * 4 + 3] > 128; return a; };
    let top = 0; while (top < H - 1 && !row(top)) top++;
    let end = top; while (end < H - 1 && row(end)) end++;
    // the same word as solid type, for the moment it is fully formed
    const write = (c, color, alpha) => {
      if (alpha <= 0) return;
      c.font = FONT; c.textBaseline = 'alphabetic'; c.fillStyle = color; c.globalAlpha = alpha;
      c.fillText(`${before}\u0131${after}`, left + mid, LINE);
    };
    return { points, write, dot: [x0 + mid, (top + end) / 2 - H / 2, (end - top) / 2 + 2] };
  };
  const solidity = (v, from, to) => ease((v - from) / .6) * (1 - ease((v - to) / .4));
  const fontReady = (then) => document.fonts.load(FONT, 'generic\u0131').then(then, then);
  // The Bifrost tile: watercolor rainbow stripes on paper, clipped to a rounded square, as in the app logo
  const STRIPES = ['#b9a6e6', '#93bfe8', '#9fd6b4', '#e8df98', '#f3bf8c', '#ec9c8c'];
  let tile = null;
  {
    const bars = STRIPES.map((color, i) => `<rect x="${i ? i * 4 : -2}" y="-2" width="${i === 0 || i === 5 ? 6 : 4}" height="28" fill="${color}"/>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 24 24"><defs>`
      + `<clipPath id="c"><rect width="24" height="24" rx="6"/></clipPath>`
      + `<filter id="w" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.35" numOctaves="2" seed="7" result="n"/>`
      + `<feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="b"/><feGaussianBlur in="b" stdDeviation="0.55"/></filter>`
      + `</defs><g clip-path="url(#c)"><rect width="24" height="24" fill="#f4efe6"/><g filter="url(#w)" opacity="0.9">${bars}</g></g></svg>`;
    const img = new Image();
    img.onload = () => {
      const o = document.createElement('canvas'); o.width = o.height = 480;
      o.getContext('2d').drawImage(img, 0, 0); tile = o;
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  const hull = (pts) => {
    const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => list.reduce((h, q) => { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); return h; }, []);
    const lo = half(p), hi = half(p.reverse());
    return [...lo.slice(0, -1), ...hi.slice(0, -1)];
  };
  const scatter = (n) => Array.from({ length: n }, () => [(rnd() - .5) * 900, (rnd() - .5) * 480, 0]);

  // Bifrost: the word becomes a laptop, a bridge grows up from it, and the blue system rises to the cloud
  function bifrost() {
    // the particles split in three: those that stay in the laptop, those of the bridge and those of the cloud
    const STAY = 1300, RAILS = 1300, N = 4000, UP = 440, cx = 470, cy = H / 2;
    const far = scatter(N), lag = Array.from({ length: N }, () => rnd() * .5);
    const { points: laptop, solid: laptopLines } = figure(N, (g) => {
      g.lineWidth = 4;
      g.beginPath(); g.roundRect(-132, -128, 264, 184, 14); g.stroke();
      g.beginPath(); g.moveTo(-132, 74); g.lineTo(132, 74); g.lineTo(174, 114); g.lineTo(-174, 114); g.closePath(); g.stroke();
    });
    const bridge = Array.from({ length: RAILS }, (_, i) => {
      const p = rnd(), side = i % 2 ? 1 : -1, rail = i % 3;
      return { p, x: side * (66 + rail * 21) + rnd() * 2, y: mix(-130, 108 - UP, p) };
    });
    const { points: cloud, solid: cloudLines } = figure(N - STAY - RAILS, (g) => {
      const puffs = [[-104, 34, 72], [-34, -40, 92], [74, -12, 76], [118, 48, 58]];
      const body = (d) => {
        g.beginPath(); for (const [x, y, r] of puffs) { g.moveTo(x + r + d, y); g.arc(x, y, r + d, 0, TAU); }
        g.rect(-104, 30 - d, 222, 76 + 2 * d); g.fill();
      };
      body(1.7); g.globalCompositeOperation = 'destination-out'; body(-1.7);
    });
    let word = far, dot = [0, 0, 18], write = () => {};
    fontReady(() => { ({ points: word, dot, write } = spell(N, 'b', 'frost', cx)); });

    const cube = Array.from({ length: 620 }, (_, i) => {
      const q = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1], e = Math.floor(rnd() * 3);
      q[e] = q[e] < 0 ? -1 : 1;
      if (i % 4) { const f = (e + 1) % 3; q[f] = q[f] < 0 ? -1 : 1; }
      return q;
    });
    const WORD = .1, LAPTOP = 3.1, BRIDGE = 6.6, RISE = 8, ALL = 15.8;

    // how far a particle is into its trips, and where it is once the laptop exists, before the camera moves
    const place = (i, v) => {
      const a = laptop[i];
      if (i < STAY) return [...a, 0];
      if (i < STAY + RAILS) {
        const b = bridge[i - STAY], k = ease((v - BRIDGE - b.p * 1.1) / .8);
        const e = cloud[i % cloud.length], j = ease((v - RISE - 2 - (1 - b.p) * .5 - lag[i]) / 1); // the cloud takes the bridge in
        return [mix(mix(a[0], b.x, k), e[0], j), mix(mix(a[1], b.y, k), e[1] - UP, j), mix(a[2] * (1 - k), e[2], j), k + j];
      }
      const b = cloud[i - STAY - RAILS], k = ease((v - BRIDGE - .9 - lag[i] * 2.6) / 1.7);
      return [mix(a[0], b[0], k) * (1 - .5 * Math.sin(Math.PI * k)), mix(a[1], b[1] - UP, k), mix(a[2], b[2], k), k < 1 ? k * .99 : 2];
    };

    return (c, t, ink, accent) => {
      const v = t % ALL, first = t < ALL;
      const camera = (at) => UP * ease((at - RISE - .35) / 2.6);
      const spelled = (l) => ease((v - WORD - l) / 1.1), built = (l) => ease((v - LAPTOP - l) / 1.1);
      const step = !first && v < 2 ? 2 : v < BRIDGE + .3 ? 0 : v < RISE + 2.6 ? 1 : 2;
      list(c, 'step', ['draw', 'deploy', 'watch'], step, ink, accent, v < 2 ? (first ? 0 : 1 - ease(v / .5)) : ease((v - 3.7) / .8));

      c.translate(cx, cy);
      const solid = solidity(v, WORD + 1, LAPTOP);
      write(c, ink, solid);
      const sway = Math.sin(t * .9) * .24 * Math.max(built(0), first ? 0 : 1 - spelled(0));

      // crisp lines for whatever is complete: laptop, bridge and cloud
      const cam = camera(v), cos = Math.cos(sway);
      const laptopOn = ease((v - LAPTOP - 1.35) / .45), railsOn = 1 - ease((v - RISE - 1.9) / .3);
      const cloudOn = Math.max(ease((v - RISE - 2.5) / .6), first ? 0 : 1 - ease(v / .3));
      laptopLines(c, ink, laptopOn, cam, cos);
      const top = Math.min(1, (v - BRIDGE - .75) / 1.1);
      if (top > 0 && railsOn > 0) {
        // the six rails are the rainbow of the logo, Bifrost being the rainbow bridge
        c.globalAlpha = railsOn; c.lineWidth = 2.6; c.lineCap = 'butt';
        [-107, -86, -65, 67, 88, 109].forEach((x, n) => {
          c.strokeStyle = STRIPES[n]; c.beginPath();
          c.moveTo(x * cos, -128 + cam); c.lineTo(x * cos, mix(-128, 106 - UP, top) + cam); c.stroke();
        });
      }
      cloudLines(c, ink, cloudOn, v < LAPTOP ? 0 : cam - UP, cos);

      // traffic: three lights running along the outline of the cloud
      const live = v < LAPTOP ? cloudOn : ease((v - RISE - 3.6) / .6);
      if (live > 0) {
        c.save(); c.beginPath();
        for (let m = 0; m < 3; m++) {
          const a = ((m + .87) / 3 + t * .16) * TAU;
          c.moveTo(0, 20); c.arc(0, 20, 400, a, a + TAU * .13 / 3); c.closePath();
        }
        c.clip(); cloudLines(c, accent, live, 0, cos); c.restore();
      }

      for (let i = 0; i < N; i++) {
        const l = lag[i], w = spelled(l), k = built(l);
        const from = first ? far[i] : place(i, ALL), end = place(i, v);
        const shift = first ? 0 : camera(ALL), puff = 1 + .3 * Math.sin(Math.PI * k);
        const x = mix(mix(from[0], word[i][0], w), end[0], k) * puff, z = mix(mix(from[2], word[i][2], w), end[2], k);
        const y = mix(mix(from[1] + shift, word[i][1], w), end[1] + cam, k) * puff;
        if (Math.abs(y) > cy + 4) continue;
        // a particle at rest hides behind the crisp line of its figure
        const at = end[3];
        const show = k < 1 ? (w > 0 || first ? 1 - solid : 1 - cloudOn)
          : at <= 0 ? 1 - laptopOn : at < 1 ? 1 : at === 1 ? 1 - railsOn : at < 2 ? 1 : 1 - cloudOn;
        const size = 2.2, px = x * Math.cos(sway) + z * Math.sin(sway);
        c.globalAlpha = (first ? mix(.2, 1, w) : 1) * show;
        c.fillStyle = ink;
        c.fillRect(px - size / 2, y - size / 2, size, size);
      }

      // the blue cube: dot of the i, drawing on the screen, load on the bridge, system in the cloud
      const up = ease((v - RISE) / 2.7), w = spelled(.25), k = built(.25);
      const start = first ? [dot[0], dot[1], 0] : [0, 3, 42], small = 10 * Math.sin(Math.PI * up);
      const ox = mix(mix(start[0], dot[0], w), 0, k);
      const oy = mix(mix(start[1], dot[1], w), mix(-36, 3 - UP, up) + cam, k);
      const r = mix(mix(start[2], dot[2] * .8, w), 42 - small, k);
      const ay = t * .8, ax = .5;
      const corner = (n) => {
        const a = n & 1 ? 1 : -1, b = n & 2 ? 1 : -1, d = n & 4 ? 1 : -1;
        const x0 = a * Math.cos(ay) + d * Math.sin(ay), z0 = d * Math.cos(ay) - a * Math.sin(ay);
        return [ox + x0 * r, oy + (b * Math.cos(ax) - z0 * Math.sin(ax)) * r, z0 * Math.cos(ax) + b * Math.sin(ax)];
      };
      // the logo: the cube sits dark on the rainbow tile
      if (r > .5) {
        const side = r * 3.5;
        if (tile) { c.globalAlpha = 1; c.drawImage(tile, ox - side / 2, oy - side / 2, side, side); }
        const shape = hull(Array.from({ length: 8 }, (_, n) => corner(n)));
        c.globalAlpha = 1; c.fillStyle = '#0d0f13'; c.strokeStyle = '#0d0f13'; c.lineJoin = 'round'; c.lineWidth = Math.min(5, r / 5);
        c.beginPath(); shape.forEach(([x, y], n) => (n ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); c.stroke();
      }
      c.fillStyle = accent;
      for (const q of cube) {
        const x0 = q[0] * Math.cos(ay) + q[2] * Math.sin(ay), z0 = q[2] * Math.cos(ay) - q[0] * Math.sin(ay);
        const y1 = q[1] * Math.cos(ax) - z0 * Math.sin(ax), z1 = z0 * Math.cos(ax) + q[1] * Math.sin(ax);
        c.globalAlpha = Math.min(1, .8 - z1 * .28);
        c.fillRect(ox + x0 * r - 1.2, oy + y1 * r - 1.2, 2.4, 2.4);
      }
      c.strokeStyle = accent; c.lineWidth = Math.min(2.8, r / 9); c.lineCap = 'round';
      for (let n = 0; n < 8; n++) for (const bit of [1, 2, 4]) if (!(n & bit)) {
        const a = corner(n), b = corner(n | bit);
        c.globalAlpha = Math.min(1, .75 - (a[2] + b[2]) * .16);
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      }
    };
  }

  // Generic: the word turns into a sphere, its dot becomes the blue core, and the particles around it become one agent after another
  function generic() {
    const N = 2300, R = 158, cx = 470, cy = H / 2;
    const ball = (n, r, jitter) => Array.from({ length: n }, (_, i) => {
      const y = 1 - (2 * (i + .5)) / n, q = Math.sqrt(1 - y * y), a = i * 2.399963, k = r * (1 - jitter * rnd());
      return [Math.cos(a) * q * k, y * k, Math.sin(a) * q * k];
    });
    const sphere = ball(N, R, .04), core = ball(420, 46, 0);
    const agents = [
      ['sales', figure(N, (g) => { g.lineWidth = 4; // shopping cart, the core is the product
        g.beginPath(); g.moveTo(-176, -126); g.lineTo(-128, -126); g.lineTo(-76, 84); g.lineTo(118, 84); g.stroke();
        g.beginPath(); g.moveTo(-114, -72); g.lineTo(160, -72); g.lineTo(126, 40); g.lineTo(-87, 40); g.stroke();
        for (const x of [-52, 94]) { g.beginPath(); g.arc(x, 130, 19, 0, TAU); g.stroke(); }
      }), 20, -16],
      ['support', figure(N, (g) => { g.lineWidth = 4; // headset, the core is the head
        g.beginPath(); g.arc(0, -8, 132, Math.PI, 0); g.stroke();
        g.beginPath(); g.roundRect(-156, -12, 52, 100, 20); g.stroke();
        g.beginPath(); g.roundRect(104, -12, 52, 100, 20); g.stroke();
        g.beginPath(); g.moveTo(130, 84); g.quadraticCurveTo(128, 142, 34, 142); g.stroke();
        g.beginPath(); g.roundRect(-14, 126, 52, 32, 14); g.stroke();
      }), 0, 24],
      ['booking', figure(N, (g) => { g.lineWidth = 4; // calendar
        g.beginPath(); g.roundRect(-146, -118, 292, 270, 22); g.stroke();
        g.beginPath(); g.moveTo(-146, -62); g.lineTo(146, -62); g.stroke();
        for (const x of [-74, 74]) { g.beginPath(); g.moveTo(x, -154); g.lineTo(x, -96); g.stroke(); }
        for (const x of [-96, 96]) for (const y of [-14, 45, 104]) { g.beginPath(); g.roundRect(x - 15, y - 15, 30, 30, 6); g.stroke(); }
      }), 0, 45],
    ];
    const lag = Array.from({ length: N }, () => rnd() * .5);
    const far = scatter(N);
    let word = sphere, dot = [0, 0, 46], write = () => {};
    fontReady(() => { ({ points: word, dot, write } = spell(N, 'gener', 'c', cx)); });

    const LOOP = 5, INTRO = 4.6, ALL = INTRO + LOOP * agents.length;

    return (c, t, ink, accent) => {
      const v = t % ALL, first = t < INTRO, intro = v < INTRO;
      const spelled = (l) => (intro ? ease((v - .1 - l) / 1.1) * (1 - ease((v - 3.1 - l * .7) / 1.1)) : 0);
      const n = intro ? (!first && v < 2 ? agents.length - 1 : 0) : Math.floor((v - INTRO) / LOOP), u = intro ? 0 : v - INTRO - n * LOOP, id = n;
      const [, { points: shape, solid: lines }, coreX, coreY] = agents[id];
      const amount = (l) => ease((u - .5 - l) / .9) * (1 - ease((u - 3.9 - l * .6) / .8));
      const formed = amount(.25);

      list(c, 'agent', agents.map(([name]) => name), id, ink, accent, intro ? ease((v - 3.7) / .8) + (first ? 0 : 1 - ease(v / .5)) : 1);

      c.translate(cx, cy);
      const solid = intro ? solidity(v, 1.1, 3.1) : 0;
      write(c, ink, solid);
      const spin = t * .5, sway = Math.sin(t * .9) * .32;
      const put = (x, y, z, col, size, base, show = 1) => {
        const s = 620 / (620 + z);
        c.globalAlpha = Math.min(1, Math.max(.1, base * (.62 - z / 330))) * show;
        c.fillStyle = col; const r = size * s;
        c.fillRect(x * s - r / 2, y * s - r / 2, r, r);
      };
      const cs = Math.cos(spin), ss = Math.sin(spin), cw = Math.cos(sway), sw = Math.sin(sway);
      const crisp = intro ? 0 : ease((u - 1.55) / .45) * (1 - ease((u - 3.85) / .3));
      lines(c, ink, crisp, 0, cw);
      for (let i = 0; i < N; i++) {
        const a = sphere[i], b = shape[i], k = amount(lag[i]);
        const ax = a[0] * cs + a[2] * ss, az = a[2] * cs - a[0] * ss;
        const bx = b[0] * cw + b[2] * sw, bz = b[2] * cw - b[0] * sw;
        const puff = 1 + .28 * Math.sin(Math.PI * k);
        if (!intro) { put(mix(ax, bx, k) * puff, mix(a[1], b[1], k) * puff, mix(az, bz, k) * (1 - k), ink, mix(2.7, 2.2, k), mix(.85, 1.6, k), 1 - crisp); continue; }
        if (solid >= 1) continue;
        const q = spelled(lag[i]), d = word[i], open = first && v < 2, f = open ? far[i] : [ax, a[1], az];
        put(mix(f[0], d[0], q), mix(f[1], d[1], q), mix(f[2], d[2], q), ink, 2.7, mix(open ? .2 : .85, 1.6, q), 1 - solid);
      }
      const beat = 1 + .05 * Math.sin(t * 2.4);
      const q = spelled(.25), opening = first && v < 2, size = opening ? dot[2] / 46 * q : mix(1, dot[2] / 46, q);
      const dx = opening ? dot[0] : mix(coreX * formed, dot[0], q), dy = opening ? dot[1] : mix(coreY * formed, dot[1], q);
      for (const p of core) {
        const x = p[0] * cs - p[2] * ss, z = p[2] * cs + p[0] * ss;
        put(x * beat * size + dx, p[1] * beat * size + dy, z * 2.2 * size * (1 - q), accent, mix(4, 3, q), 1.6);
      }
    };
  }

  const scenes = { bifrost, generic };
  document.querySelectorAll('canvas[data-art]').forEach((el) => {
    const slide = el.closest('.slide'), c = el.getContext('2d'), draw = scenes[el.dataset.art]();
    el.width = W * 2; el.height = H * 2;
    let start = 0;
    const paint = (t) => {
      const css = getComputedStyle(el), v = (n) => css.getPropertyValue(n).trim();
      c.setTransform(2, 0, 0, 2, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, W, H);
      c.save(); draw(c, t, v('--ink'), v('--accent'), v('--paper')); c.restore();
    };
    const frame = (now) => {
      if (!slide.classList.contains('on')) { start = 0; return; }
      start ||= now;
      paint((now - start) / 1000);
      requestAnimationFrame(frame);
    };
    const wake = () => { if (slide.classList.contains('on') && !start) requestAnimationFrame(frame); };
    new MutationObserver(wake).observe(slide, { attributes: true, attributeFilter: ['class'] });
    wake();
  });
})();
