/**
 * A slow, flowing noise field drawn by a small WebGL shader, ported from the personal site's hero.
 * Moving the pointer stirs it: a small velocity field (a texture updated on the GPU every frame)
 * takes a push in the direction of the movement, carries itself along, spreads and slowly settles,
 * and the noise is displaced by it, so a pass of the mouse leaves a wake that drifts off.
 *
 * startFlow() draws into the given canvas (which fills its parent) and returns a stop function.
 * It pauses when scrolled away or the tab is hidden, draws one still frame for
 * prefers-reduced-motion, and does nothing without WebGL.
 */
type Rgb = [number, number, number];

const PALETTES: Record<'light' | 'dark', { base: Rgb; a: Rgb; b: Rgb }> = {
  // matches --bg: #f6f4ef and #14171f, with the app's blue accent and a soft violet
  light: { base: [0.965, 0.957, 0.937], a: [0.68, 0.84, 0.9], b: [0.8, 0.82, 0.93] },
  dark: { base: [0.078, 0.09, 0.122], a: [0.1, 0.27, 0.33], b: [0.2, 0.17, 0.33] },
};

const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
const NOISE = [
  'float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
  'float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);',
  '  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }',
  'float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }',
].join('\n');

// the velocity field: advect itself, spread a little, settle, and take the pointer's push
const SIM = [
  'precision highp float;',
  'uniform sampler2D u_prev; uniform vec2 u_texel; uniform vec2 u_mouse; uniform vec2 u_push; uniform float u_aspect; uniform float u_packed;',
  'vec2 get(vec2 uv) { vec2 v = texture2D(u_prev, uv).xy; return u_packed > 0.5 ? v * 2.0 - 1.0 : v; }',
  'void main() {',
  '  vec2 uv = gl_FragCoord.xy * u_texel;',
  '  vec2 v = get(uv);',
  '  vec2 carried = get(uv - v * u_texel * 1.6);',
  '  vec2 around = (get(uv + vec2(u_texel.x, 0.0)) + get(uv - vec2(u_texel.x, 0.0)) + get(uv + vec2(0.0, u_texel.y)) + get(uv - vec2(0.0, u_texel.y))) * 0.25;',
  '  vec2 next = mix(carried, around, 0.2) * 0.993;',
  '  vec2 d = uv - u_mouse; d.x *= u_aspect;',
  '  next += u_push * exp(-dot(d, d) * 160.0);',
  '  next = clamp(next, -1.0, 1.0);',
  '  gl_FragColor = vec4(u_packed > 0.5 ? next * 0.5 + 0.5 : next, 0.0, 1.0);',
  '}',
].join('\n');

const DRAW = [
  'precision mediump float;',
  'uniform vec2 u_res; uniform float u_time; uniform vec3 u_base; uniform vec3 u_a; uniform vec3 u_b;',
  'uniform sampler2D u_flow; uniform float u_packed;',
  NOISE,
  'void main() {',
  '  vec2 uv = gl_FragCoord.xy / u_res;',
  '  float aspect = u_res.x / u_res.y;',
  '  vec2 flow = texture2D(u_flow, uv).xy; if (u_packed > 0.5) flow = flow * 2.0 - 1.0;',
  '  vec2 p = uv; p.x *= aspect;',
  '  p -= flow * vec2(aspect, 1.0) * 0.22;',
  '  float t = u_time * 0.05;',
  '  vec2 q = vec2(fbm(p * 1.4 + vec2(t, -t * 0.6)), fbm(p * 1.4 + vec2(5.2, 1.3) - t * 0.8));',
  '  vec2 r = vec2(fbm(p * 1.2 + 3.0 * q + vec2(1.7, 9.2) + t * 0.9), fbm(p * 1.2 + 3.0 * q + vec2(8.3, 2.8) - t * 0.7));',
  '  vec2 w = vec2(fbm(p + 2.5 * r + vec2(4.1, 7.7) + t * 0.4), fbm(p + 2.5 * r + vec2(4.1, 7.7) - t * 0.3));',
  '  float f = fbm(p * 1.05 + 2.6 * w);',
  '  vec3 col = mix(u_base, u_a, smoothstep(0.3, 0.85, f) * 0.85);',
  '  col = mix(col, u_b, smoothstep(0.35, 0.95, w.y) * 0.65);',
  '  col += pow(smoothstep(0.55, 0.95, f * 0.6 + w.x * 0.5), 3.0) * 0.18;',
  '  gl_FragColor = vec4(col, 1.0);',
  '}',
].join('\n');

interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
}

/** `opts.speed` and `opts.interactive` can be changed while it runs; the picture speeds up or slows down smoothly. */
export function startFlow(canvas: HTMLCanvasElement, opts: { speed: number; interactive: boolean }): () => void {
  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false });
  if (!gl) return () => undefined;
  const g: WebGLRenderingContext = gl;

  const compile = (type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    return g.getShaderParameter(s, g.COMPILE_STATUS) ? s : null;
  };
  const program = (frag: string) => {
    const vs = compile(g.VERTEX_SHADER, VERT);
    const fs = compile(g.FRAGMENT_SHADER, frag);
    if (!vs || !fs) return null;
    const pr = g.createProgram()!;
    g.attachShader(pr, vs);
    g.attachShader(pr, fs);
    g.linkProgram(pr);
    return g.getProgramParameter(pr, g.LINK_STATUS) ? pr : null;
  };
  const drawProg = program(DRAW);
  const simProg = program(SIM);
  if (!drawProg || !simProg) return () => undefined;

  const quad = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, quad);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
  const uniforms = (pr: WebGLProgram, names: string[]) => Object.fromEntries(names.map((n) => [n, g.getUniformLocation(pr, n)])) as Record<string, WebGLUniformLocation | null>;
  const ud = uniforms(drawProg, ['u_res', 'u_time', 'u_base', 'u_a', 'u_b', 'u_flow', 'u_packed']);
  const us = uniforms(simProg, ['u_prev', 'u_texel', 'u_mouse', 'u_push', 'u_aspect', 'u_packed']);
  const bindProgram = (pr: WebGLProgram) => {
    g.useProgram(pr);
    const loc = g.getAttribLocation(pr, 'p');
    g.enableVertexAttribArray(loc);
    g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  };

  // the field: two small textures, ping-ponged. half floats where the gpu can render to them,
  // otherwise bytes with the velocity packed into 0..1
  const SIM_W = 192;
  let simH = 64;
  const half = g.getExtension('OES_texture_half_float');
  const halfLinear = g.getExtension('OES_texture_half_float_linear');
  let packed = 1;
  const target = (type: number, w: number, h: number): Target | null => {
    const tex = g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, tex);
    const filter = type === g.UNSIGNED_BYTE || halfLinear ? g.LINEAR : g.NEAREST;
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, filter);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, filter);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, type, null);
    const fb = g.createFramebuffer()!;
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0);
    const ok = g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE;
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    return ok ? { tex, fb } : null;
  };
  let fields: Target[] | null = null;
  const makeFields = (h: number): Target[] | null => {
    simH = h;
    let a: Target | null = null;
    let b: Target | null = null;
    if (half) {
      a = target(half.HALF_FLOAT_OES, SIM_W, simH);
      b = a && target(half.HALF_FLOAT_OES, SIM_W, simH);
      packed = 0;
    }
    if (!a || !b) {
      a = target(g.UNSIGNED_BYTE, SIM_W, simH);
      b = target(g.UNSIGNED_BYTE, SIM_W, simH);
      packed = 1;
    }
    if (!a || !b) return null;
    for (const f of [a, b]) {
      g.bindFramebuffer(g.FRAMEBUFFER, f.fb);
      g.clearColor(packed ? 0.5 : 0, packed ? 0.5 : 0, 0, 1);
      g.clear(g.COLOR_BUFFER_BIT);
    }
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    return [a, b];
  };

  const root = document.documentElement;
  const paletteNow = () => {
    const forced = root.getAttribute('data-theme');
    const dark = forced ? forced === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? PALETTES.dark : PALETTES.light;
  };
  let colours = paletteNow();
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onTheme = () => {
    colours = paletteNow();
    frame(performance.now());
  };
  mq.addEventListener('change', onTheme);
  const themeObserver = new MutationObserver(onTheme);
  themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const wantH = Math.max(16, Math.round((SIM_W * h) / w));
    if (!fields || wantH !== simH) fields = makeFields(wantH);
  };

  // the pointer: its position (0..1 across the canvas) and how far it moved since the last frame
  const pointer = { x: 0, y: 0, dx: 0, dy: 0, has: false };
  const onMove = (ev: PointerEvent) => {
    if (!opts.interactive) {
      pointer.has = false;
      return;
    }
    const r = canvas.getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) {
      pointer.has = false;
      return;
    }
    const x = (ev.clientX - r.left) / r.width;
    const y = 1 - (ev.clientY - r.top) / r.height;
    if (pointer.has) {
      pointer.dx += x - pointer.x;
      pointer.dy += y - pointer.y;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.has = true;
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let clock = 12;
  let last = performance.now();
  function frame(now: number) {
    resize();
    clock += Math.min((now - last) / 1000, 0.1) * opts.speed;
    last = now;
    g.bindBuffer(g.ARRAY_BUFFER, quad);
    if (fields && !still) {
      bindProgram(simProg!);
      g.bindFramebuffer(g.FRAMEBUFFER, fields[1].fb);
      g.viewport(0, 0, SIM_W, simH);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, fields[0].tex);
      g.uniform1i(us.u_prev, 0);
      g.uniform2f(us.u_texel, 1 / SIM_W, 1 / simH);
      g.uniform2f(us.u_mouse, pointer.x, pointer.y);
      const push = 6.0;
      g.uniform2f(us.u_push, Math.max(-1, Math.min(1, (pointer.dx * push * canvas.width) / canvas.height)), Math.max(-1, Math.min(1, pointer.dy * push)));
      g.uniform1f(us.u_aspect, canvas.width / canvas.height);
      g.uniform1f(us.u_packed, packed);
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      fields.reverse();
      pointer.dx = 0;
      pointer.dy = 0;
    }
    bindProgram(drawProg!);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, canvas.width, canvas.height);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, fields ? fields[0].tex : null);
    g.uniform1i(ud.u_flow, 0);
    g.uniform1f(ud.u_packed, packed);
    g.uniform2f(ud.u_res, canvas.width, canvas.height);
    g.uniform1f(ud.u_time, still ? 12.0 : clock);
    g.uniform3fv(ud.u_base, colours.base);
    g.uniform3fv(ud.u_a, colours.a);
    g.uniform3fv(ud.u_b, colours.b);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  }

  let visible = true;
  let running = false;
  let stopped = false;
  let raf = 0;
  const loop = (now: number) => {
    if (stopped || !visible || document.hidden) {
      running = false;
      return;
    }
    frame(now);
    raf = requestAnimationFrame(loop);
  };
  const wake = () => {
    if (!running && !still && visible && !document.hidden && !stopped) {
      running = true;
      raf = requestAnimationFrame(loop);
    }
  };

  frame(performance.now());
  const ro = new ResizeObserver(() => frame(performance.now()));
  ro.observe(canvas);
  const io = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    wake();
  });
  io.observe(canvas);
  document.addEventListener('visibilitychange', wake);
  wake();

  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('visibilitychange', wake);
    mq.removeEventListener('change', onTheme);
    themeObserver.disconnect();
    ro.disconnect();
    io.disconnect();
  };
}
