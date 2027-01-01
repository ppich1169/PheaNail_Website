// Paints polish that is lit by the picture itself (used by tryon.js).
// readScene() and readNail() measure the light in a small copy of the camera picture.
// createPainter() then colors the nails on the graphics chip, pixel by pixel, from the full picture.
import { paintPolish, nailOutline } from './nails.js';

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const brightness = (d, p) => LINEAR[d[p]] * 0.2126 + LINEAR[d[p + 1]] * 0.7152 + LINEAR[d[p + 2]] * 0.0722;

/* ---------- Measuring the light ---------- */

// How bright and how warm the room is, from the brightest parts of the whole picture.
// Skin is never used as the yardstick: dark skin in a bright room is still a bright room.
export function readScene(image, nails, previous) {
    const { data, width, height } = image, step = Math.max(4, Math.round(width / 48)), found = [];
    for (let y = step >> 1; y < height; y += step) for (let x = step >> 1; x < width; x += step) {
        const p = (y * width + x) * 4;
        found.push([brightness(data, p), p]);
    }
    found.sort((a, b) => b[0] - a[0]);
    const bright = found[Math.floor(found.length * 0.05)][0];
    const shine = Math.max(0, ...nails.filter((n) => n.show > 0.3).map((n) => n.light?.peak ?? 0)); // highlights on the nails
    const exposure = clamp((Math.max(bright, shine * 0.8) / 0.5) ** 0.6, 0.3, 1);
    // color of the light: the brightest tenth of the picture, taken only as warm or cool, and only partly
    let r = 0, b = 0, g = 0;
    for (const [, p] of found.slice(0, Math.ceil(found.length * 0.1))) { r += LINEAR[data[p]]; g += LINEAR[data[p + 1]]; b += LINEAR[data[p + 2]]; }
    const warm = clamp((Math.log2((r + 1e-3) / (b + 1e-3)) || 0) * 0.07, -0.05, 0.08);
    const k = previous ? 0.08 : 1, mix = (name, value) => (previous ? previous[name] + k * (value - previous[name]) : value);
    return { exposure: mix('exposure', exposure), warm: mix('warm', warm) };
}

// The bare nail's usual brightness and color, its brightest spot, and which way the light falls across it.
// Paint can reach past the finger, so spots that don't look like this finger's skin are left out,
// and `trust` says how much of the nail was really seen (0 to 1).
export function readNail(nail, image) {
    const { data, width, height } = image;
    const spot = (u, v) => {
        const x = Math.round(nail.x + nail.dx * v * nail.l - nail.dy * u * nail.w), y = Math.round(nail.y + nail.dy * v * nail.l + nail.dx * u * nail.w);
        if (x < 0 || y < 0 || x >= width || y >= height) return null;
        const p = (y * width + x) * 4, r = LINEAR[data[p]], g = LINEAR[data[p + 1]], b = LINEAR[data[p + 2]], sum = r + g + b + 0.003;
        return { value: brightness(data, p), r: r / sum, g: g / sum };
    };
    const middle = (list, name) => list.map((s) => s[name]).sort((a, b) => a - b)[list.length >> 1];
    const skin = [];
    for (const v of [-0.9, -0.65, -0.4, -0.2]) for (const u of [-0.15, 0, 0.15]) { const s = spot(u, v); if (s) skin.push(s); }
    if (skin.length < 6) return null;
    const own = { value: Math.max(0.004, middle(skin, 'value')), r: middle(skin, 'r'), g: middle(skin, 'g') };
    const seen = [], half = { left: [0, 0], right: [0, 0], base: [0, 0], tip: [0, 0] };
    const add = (name, value) => { half[name][0] += value; half[name][1]++; };
    let tried = 0;
    for (let i = -2; i <= 2; i++) for (let j = 0; j < 5; j++) {
        const s = spot(i * 0.17, 0.2 + j * 0.14);
        if (!s) continue;
        tried++;
        if (s.value < own.value * 0.3 || s.value > own.value * 3 || Math.hypot(s.r - own.r, s.g - own.g) > 0.14) continue;
        seen.push(s);
        if (i) add(i < 0 ? 'left' : 'right', s.value);
        if (j !== 2) add(j < 2 ? 'base' : 'tip', s.value);
    }
    if (tried < 12) return null;
    const trust = clamp((seen.length / tried - 0.35) / 0.35, 0, 1);
    const lean = (a, b) => (a[1] > 3 && b[1] > 3 ? (b[0] / b[1] - a[0] / a[1]) / (b[0] / b[1] + a[0] / a[1] + 1e-4) : 0);
    const from = seen.length > 4 ? seen : skin;
    return {
        usual: Math.max(0.004, middle(from, 'value')), r: middle(from, 'r'), g: middle(from, 'g'), trust,
        peak: Math.max(0, ...seen.map((s) => s.value)),
        across: lean(half.left, half.right) * trust, along: lean(half.base, half.tip) * trust
    };
}

// Direction the light comes from in the picture, agreed between all the nails of a hand.
export function readDirection(nails, previous) {
    let x = 0, y = 0, n = 0;
    for (const nail of nails) {
        if (!nail.light || nail.show < 0.3) continue;
        const a = nail.light.across, b = nail.light.along * 0.5;
        x += -nail.dy * a + nail.dx * b; y += nail.dx * a + nail.dy * b; n++;
    }
    if (!n) return previous ?? { x: 0, y: -0.2 };
    x = clamp((x / n) * 3, -1, 1); y = clamp((y / n) * 3, -1, 1);
    const k = previous ? 0.1 : 1;
    return previous ? { x: previous.x + k * (x - previous.x), y: previous.y + k * (y - previous.y) } : { x, y };
}

// How many pixels wide a sharp edge is in this camera picture, measured on the side of a finger.
const patch = document.createElement('canvas');
patch.width = patch.height = 48;
const patchCtx = patch.getContext('2d', { willReadFrequently: true });
export function readSharpness(source, nail, scale) {
    const side = (nail.w / 0.81 / 2) * scale;
    const x = nail.x * scale + nail.dx * nail.l * 0.3 * scale - nail.dy * side, y = nail.y * scale + nail.dy * nail.l * 0.3 * scale + nail.dx * side;
    patchCtx.clearRect(0, 0, 48, 48);
    patchCtx.drawImage(source, x - 24, y - 24, 48, 48, 0, 0, 48, 48);
    const { data } = patchCtx.getImageData(0, 0, 48, 48), at = (i, j) => data[(j * 48 + i) * 4 + 1];
    let low = 255, high = 0, steep = 0;
    for (let j = 1; j < 47; j++) for (let i = 1; i < 47; i++) {
        const v = at(i, j);
        if (v < low) low = v;
        if (v > high) high = v;
        steep = Math.max(steep, Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / 2);
    }
    return high - low < 40 ? null : clamp((high - low) / steep, 1, 7);
}

/* ---------- Painting ---------- */

const MARGIN = 0.12; // empty border in the pattern textures, so soft edges have room

const PICTURE_VERTEX = `
attribute vec2 a; varying vec2 uv;
void main() { uv = a; gl_Position = vec4(a.x * 2. - 1., 1. - a.y * 2., 0., 1.); }`;
const PICTURE_FRAGMENT = `
precision mediump float; varying vec2 uv; uniform sampler2D picture;
void main() { gl_FragColor = vec4(texture2D(picture, uv).rgb, 1.); }`;

const NAIL_VERTEX = `
attribute vec2 a; varying vec2 at;
uniform vec2 size, base, along, nail; uniform float pad;
void main() {
    at = vec2((a.x - .5) * (nail.x + 2. * pad), a.y * (nail.y + 2. * pad) - pad); // across, and from cuticle to tip
    vec2 p = (base + along * at.y + vec2(-along.y, along.x) * at.x) / size;
    gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
}`;
const NAIL_FRAGMENT = `
precision highp float; varying vec2 at;
uniform sampler2D picture, pattern, mask, cover;
uniform vec2 size, base, along, nail, light, tone;
uniform float bed, usual, trust, exposure, warm, soft, show, sparkle, plain, chrome, view, covered;

vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
vec3 seen(vec2 p) { return toLinear(texture2D(picture, (base + along * p.y + vec2(-along.y, along.x) * p.x) / size).rgb); }
// 1 where the camera sees this nail, 0 where it sees something else, judged by brightness and color.
float isNail(vec3 c) {
    float v = lum(c) / usual;
    return smoothstep(.2, .4, v) * (1. - smoothstep(1.7, 2.3, v)) * (1. - smoothstep(.09, .17, distance(c.rg / (c.r + c.g + c.b + .003), tone)));
}
vec2 onPattern(vec2 p) { return vec2(.5 + p.x / nail.x * ${(1 - 2 * MARGIN).toFixed(2)}, ${MARGIN.toFixed(2)} + (1. - p.y / nail.y) * ${(1 - 2 * MARGIN).toFixed(2)}); }

void main() {
    // edge, as soft as the camera's own edges
    float edge = texture2D(mask, onPattern(at)).a * .25;
    for (int i = 0; i < 8; i++) { float t = float(i) * .7854; edge += texture2D(mask, onPattern(at + soft * vec2(cos(t), sin(t)))).a * .09375; }
    // where something lies over the nail; a longer tip goes with the nail's own end
    if (covered > .5) edge *= smoothstep(.2, .45, texture2D(cover, vec2(at.x / nail.x + .5, clamp(at.y / bed, 0., 1.))).r);
    if (edge < .004) discard;

    // Read light from inside the real nail only: not from the skin beside it, nor from what is behind a longer tip.
    vec2 q = vec2(at.x * .8, bed * (.08 + .8 * clamp(at.y / bed, 0., 1.)));
    float onBed = 1. - smoothstep(bed * .95, bed * 1.1, at.y);
    vec3 c0 = seen(q);
    float here = lum(c0) / usual, total = isNail(c0) + .001, around = min(here, 1.5) * total, off = 0., r = nail.x * .15;
    for (int i = 0; i < 8; i++) {
        float t = float(i) * .7854;
        vec3 there = seen(q + r * (mod(float(i), 2.) * .5 + .5) * vec2(cos(t), sin(t)));
        float ours = isNail(there);
        around += min(lum(there) / usual, 1.5) * ours;
        total += ours;
        off += .125 * (1. - ours);
    }
    around /= total;
    // Where the paint reaches past the finger the camera sees a desk or keyboard: take no light from it.
    float real = trust * (1. - smoothstep(.1, .55, off));
    float shade = mix(1., clamp(pow(around, .85), .4, 1.25), real);        // shadows and falloff
    float detail = (here / max(around, .05) - 1.) * onBed * trust * (1. - smoothstep(.05, .3, off)); // texture and small highlights
    shade *= 1. + clamp(detail, -.2, .2) * .7;
    float shine = smoothstep(.1, .7, detail) * smoothstep(1.1, 1.6, here) * .6 + smoothstep(2., 4., here) * .4 * onBed * trust * (1. - smoothstep(.05, .3, off));

    // Polish is glossier than a bare nail, so it also mirrors the light, on the side the light comes from.
    vec2 n = vec2(at.x / nail.x * 2., at.y / nail.y);
    vec2 spot = vec2(light.x * .55, .55 + light.y * .24), away = n - spot;
    float bow = away.x + away.y * away.y * .5 * sign(spot.x);              // a reflection bends with the nail
    float glow = exp(-away.x * away.x / .09 - away.y * away.y / .09);
    float gloss = glow * .05 + .42 * smoothstep(.3, .8, exp(-bow * bow / .0098 - away.y * away.y / .085));
    shade = min(shade, 1. + (shade - 1.) * .4);                            // leave light shades room below white
    shade *= 1.03 - .2 * smoothstep(.2, 1.5, length(away));                // a curved nail darkens away from the light
    float rim = pow(clamp(abs(n.x), 0., 1.), 4.) * .025;

    vec3 room = exposure * vec3(1. + warm, 1., 1. - warm);
    vec3 paint = toLinear(texture2D(pattern, onPattern(at)).rgb);
    float glint = sparkle * smoothstep(.02, .35, lum(paint) - plain) * (.12 + .9 * exp(-dot(n - spot, n - spot) * 3.));
    float band = .5 + .5 * sin(n.x * 4.2 + n.y * 1.6 - light.x * 3.);
    vec3 metal = paint * (.3 + 1.25 * band * band) + .55 * pow(band, 6.);
    vec3 c = mix(paint, metal, chrome) * room * shade + room * ((shine * .75 + gloss + rim) * (1. - .6 * lum(paint)) + glint);
    c = mix(c, .8 + .2 * (1. - exp((.8 - c) / .2)), step(.8, c)); // roll off instead of clipping to white

    if (view > 1.5) c = vec3(0., .8, .5);                                 // debug: shape
    else if (view > .5) c = vec3(.4 * shade * exposure) + shine + gloss; // debug: light
    gl_FragColor = vec4(toScreen(c), edge * show * (view > 1.5 ? .6 : 1.));
}`;

// Returns null when the browser can't do this; tryon.js then paints flat.
export function createPainter(canvas) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl || gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision === 0) return null;
    let picture, nailProgram, corners, textures, patternKey, last = null, lost = false;

    function program(vertex, fragment) {
        const p = gl.createProgram();
        for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
            const s = gl.createShader(type);
            gl.shaderSource(s, text); gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
            gl.attachShader(p, s);
        }
        gl.bindAttribLocation(p, 0, 'a');
        gl.linkProgram(p);
        const where = new Map();
        return { p, at: (name) => { if (!where.has(name)) where.set(name, gl.getUniformLocation(p, name)); return where.get(name); } };
    }
    function setUp() {
        picture = program(PICTURE_VERTEX, PICTURE_FRAGMENT);
        nailProgram = program(NAIL_VERTEX, NAIL_FRAGMENT);
        corners = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, corners);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        textures = [0, 1, 2, 3].map((unit) => {
            const t = gl.createTexture();
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, t);
            for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
            return t;
        });
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        patternKey = '';
    }
    function upload(unit, source) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    // The chosen color and design, unlit, and the nail's shape: drawn once per look, not once per picture.
    function setLook(look) {
        const key = `${look.color}|${look.name}|${look.design}|${look.shape}|${!!look.texture}`;
        if (key === patternKey) return;
        patternKey = key;
        const W = 208, H = 256, w = W * (1 - 2 * MARGIN), L = H * (1 - 2 * MARGIN);
        for (const unit of [1, 2]) {
            const c = document.createElement('canvas'), x = c.getContext('2d');
            c.width = W; c.height = H;
            x.translate(W / 2, H * (1 - MARGIN));
            if (unit === 1) paintPolish(x, look, w, L, true); else { x.fillStyle = '#fff'; x.fill(nailOutline(look.shape, w, L)); }
            upload(unit, c);
        }
    }
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { lost = false; setUp(); });
    setUp();

    // Takes the picture to paint on. Separate from draw() because a video moves on while the nails are being found.
    function load(source) { if (!lost) upload(0, source); }
    // nails: from tryon.js, in the small copy's pixels, `scale` times smaller than the picture.
    function draw(nails, look, scene, scale, view = 0) {
        if (lost) return;
        last = [nails, look, scene, scale, view];
        const w = canvas.width, h = canvas.height;
        gl.viewport(0, 0, w, h);
        gl.disable(gl.BLEND);
        gl.useProgram(picture.p);
        gl.uniform1i(picture.at('picture'), 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (!look || view === 3) return; // 3 is the debug view without polish
        setLook(look);
        const { p, at } = nailProgram;
        gl.useProgram(p);
        gl.enable(gl.BLEND);
        gl.uniform1i(at('picture'), 0); gl.uniform1i(at('pattern'), 1); gl.uniform1i(at('mask'), 2); gl.uniform1i(at('cover'), 3);
        gl.uniform2f(at('size'), w, h);
        gl.uniform1f(at('exposure'), scene.exposure); gl.uniform1f(at('warm'), scene.warm);
        gl.uniform1f(at('sparkle'), look.glitter && look.design !== 'french' ? 1 : 0);
        gl.uniform1f(at('chrome'), look.design === 'chrome' ? 1 : 0);
        gl.uniform1f(at('view'), view);
        const n = parseInt(look.color.slice(1), 16);
        gl.uniform1f(at('plain'), LINEAR[n >> 16] * 0.2126 + LINEAR[(n >> 8) & 255] * 0.7152 + LINEAR[n & 255] * 0.0722);
        for (const nail of nails) {
            if (nail.show <= 0.02 || !nail.light) continue;
            const width = nail.w * scale, bed = nail.l * scale, soft = clamp((scene.edge ?? 2) * 0.4 + (nail.speed ?? 0) * scale * 0.008, 0.7, width * 0.08);
            gl.uniform2f(at('base'), nail.x * scale, nail.y * scale);
            const d = Math.hypot(nail.dx, nail.dy) || 1, dx = nail.dx / d, dy = nail.dy / d;
            gl.uniform2f(at('along'), dx, dy);
            gl.uniform2f(at('nail'), width, bed * look.reach);
            gl.uniform2f(at('light'), -dy * nail.from.x + dx * nail.from.y, dx * nail.from.x + dy * nail.from.y);
            gl.uniform1f(at('bed'), bed); gl.uniform1f(at('pad'), width * 0.12);
            gl.uniform1f(at('usual'), nail.light.usual); gl.uniform1f(at('trust'), nail.light.trust);
            gl.uniform2f(at('tone'), nail.light.r, nail.light.g);
            gl.uniform1f(at('covered'), nail.cover ? 1 : 0);
            if (nail.cover) {
                gl.activeTexture(gl.TEXTURE3);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 8, 8, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, nail.cover);
            }
            gl.uniform1f(at('soft'), soft); gl.uniform1f(at('show'), nail.show);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
    }
    return { load, draw, redraw: () => last && draw(...last), finish: () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)) };
}
