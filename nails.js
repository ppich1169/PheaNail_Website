// Nail geometry and painting for the try-on camera (tryon.html).
// No page or camera code lives here: give it hand landmarks and a canvas context.

const FINGERS = [
    // tip/joint are MediaPipe landmark numbers. back and len are shares of the fingertip
    // segment: how far the cuticle sits behind the tip, and nail length. wid (nail width) and
    // seg (normal fingertip segment length) are shares of the hand's size.
    { name: 'thumb', tip: 4, joint: 3, back: 0.26, len: 0.6, wid: 0.13, seg: 0.29 },
    { name: 'index', tip: 8, joint: 7, back: 0.41, len: 0.7, wid: 0.143, seg: 0.25 },
    { name: 'middle', tip: 12, joint: 11, back: 0.34, len: 0.73, wid: 0.158, seg: 0.26 },
    { name: 'ring', tip: 16, joint: 15, back: 0.31, len: 0.7, wid: 0.152, seg: 0.245 },
    { name: 'little', tip: 20, joint: 19, back: 0.36, len: 0.7, wid: 0.11, seg: 0.21 }
];
const NAIL_TO_FINGER = 0.81; // nail width as a share of the finger's width at the nail

const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// points: 21 landmarks with x, y and z all in pixels (MediaPipe's z times the picture width).
// isLeft: which hand it is. MediaPipe's separate "world" landmarks are not used: on flat hands
// they came back turned the wrong way, while these stayed consistent.
// Returns one entry per finger: cuticle position, angle, size and how much the nail faces the camera.
export function locateNails(points, isLeft) {
    const side = isLeft ? -1 : 1;
    const palmWidth = Math.hypot(...sub(points[17], points[5]));
    const palmLength = Math.hypot(...sub(points[9], points[0]));
    const size = (palmWidth * 1.45 + palmLength) / 2; // steady hand scale, whatever the fingers do
    const across = norm(sub(points[17], points[5])); // index knuckle to little-finger knuckle
    const palm = norm(cross(across, norm(sub(points[9], points[0])))).map((v) => v * side); // out of the back of the hand

    return FINGERS.map((f, i) => {
        const tip = points[f.tip], joint = points[f.joint];
        const along = norm(sub(tip, joint));
        let up = norm(cross(across, along)).map((v) => v * side); // out of the nail
        if (i === 0) {
            // The thumb is rolled towards the index finger, so its nail looks partly sideways.
            const mix = palm.map((v, k) => v * 0.8 - across[k] * 0.6);
            const d = mix[0] * along[0] + mix[1] * along[1] + mix[2] * along[2];
            up = norm(mix.map((v, k) => v - d * along[k]));
        }
        const flat = cross(up, along); // direction across the nail
        const facing = -up[2]; // 1 when the nail looks straight at the camera
        const seen = Math.hypot(tip.x - joint.x, tip.y - joint.y);
        const real = size * f.seg;
        const dx = (tip.x - joint.x) / (seen || 1), dy = (tip.y - joint.y) / (seen || 1);
        const length = clamp(seen, 0, real * 1.3);
        return {
            x: tip.x - dx * length * f.back,
            y: tip.y - dy * length * f.back,
            dx, dy,
            w: size * f.wid * clamp(Math.hypot(flat[0], flat[1]), 0.6, 1),
            l: length * f.len,
            size, facing, tip, joint, before: points[f.tip - 2],
            show: clamp((facing - 0.12) / 0.2, 0, 1) * clamp((seen / (real || 1) - 0.3) / 0.2, 0, 1)
        };
    });
}

// Finds the finger that is really in the picture under a located nail, by looking for its two
// sides (a pair of outlines about one finger-width apart) and its end. Landmarks can sit a few
// pixels off, which is a lot on something as small as a nail.
// image: ImageData. behind: colors from backgroundColors(), so the gap between two
// fingers is not taken for a finger. Each value is null when the outline is not clear enough.
export function measureFinger(nail, image, behind) {
    const { data, width, height } = image;
    const at = (x, y) => {
        const xi = Math.round(x), yi = Math.round(y);
        return xi < 0 || yi < 0 || xi >= width || yi >= height ? -1 : (yi * width + xi) * 4;
    };
    // how much the color changes at distance t along (vx, vy), averaged over three parallel lines
    const change = (ox, oy, vx, vy, sx, sy, t, reach) => {
        let total = 0, lines = 0;
        for (let s = -1; s <= 1; s++) {
            const p = at(ox + vx * (t - reach) + sx * s, oy + vy * (t - reach) + sy * s);
            const q = at(ox + vx * (t + reach) + sx * s, oy + vy * (t + reach) + sy * s);
            if (p < 0 || q < 0) continue;
            total += Math.abs(data[p] - data[q]) + Math.abs(data[p + 1] - data[q + 1]) + Math.abs(data[p + 2] - data[q + 2]);
            lines++;
        }
        return lines > 1 ? total / lines : 0;
    };
    const CLEAR = 36; // smallest color change that counts as an outline
    const nx = -nail.dy, ny = nail.dx;
    const finger = nail.w / NAIL_TO_FINGER;
    const steps = 60, step = (finger * 3.2) / steps, reach = Math.max(1, step);
    const mx = nail.x + nail.dx * nail.l * 0.4, my = nail.y + nail.dy * nail.l * 0.4;
    // how different the picture is from what is behind the hand
    const solid = (t) => {
        const p = at(mx + nx * t, my + ny * t);
        return p < 0 ? 0 : Math.min(200, ...behind.map((c) => Math.abs(data[p] - c[0]) + Math.abs(data[p + 1] - c[1]) + Math.abs(data[p + 2] - c[2])));
    };
    const sides = [], other = [];
    for (let i = 0; i <= steps; i++) {
        sides.push(change(mx, my, nx, ny, nail.dx * nail.l * 0.2, nail.dy * nail.l * 0.2, (i - steps / 2) * step, reach));
        other.push(solid((i - steps / 2) * step));
    }
    const past = Math.round((finger * 0.18) / step); // just outside a side
    let best = 0, shift = null, w = null;
    for (let i = 0; i < steps; i++) {
        if (sides[i] < CLEAR) continue;
        for (let j = i + 1; j <= steps; j++) {
            const size = ((j - i) * step) / finger;
            if (size < 0.82 || size > 1.2 || sides[j] < CLEAR) continue;
            const middle = ((i + j) / 2 - steps / 2) * step;
            const inside = (other[Math.round(i * 0.7 + j * 0.3)] + other[Math.round((i + j) / 2)] + other[Math.round(i * 0.3 + j * 0.7)]) / 3;
            const outside = (other[Math.max(0, i - past)] + other[Math.min(steps, j + past)]) / 2;
            const score = clamp((inside - outside) / 40, 0, 1) * Math.min(sides[i], sides[j], 150) * (1 - Math.abs(size - 1)) * (1 - 0.6 * Math.abs(middle) / finger);
            if (score > best) { best = score; shift = middle; w = (j - i) * step * NAIL_TO_FINGER; }
        }
    }
    const bx = nail.x + nx * (shift || 0), by = nail.y + ny * (shift || 0);
    let end = CLEAR, l = null;
    for (let i = 0; i <= 20; i++) {
        const t = nail.l * (0.88 + i * 0.021);
        const c = change(bx, by, nail.dx, nail.dy, nx * nail.w * 0.12, ny * nail.w * 0.12, t, reach);
        if (c > end) { end = c; l = t; }
    }
    return { shift, w, l };
}

// Follows the finger from its last joint out to its end, row by row, by color: this finger's own
// skin against what is around it. Because it starts on the finger and never jumps, it can't end up
// on the keyboard next to it. Returns null when skin and background look too much alike.
export function followFinger(nail, image, points) {
    const { data, width, height } = image;
    // color as [brightness, two shares of color], so shadows on the finger count less than a change of color
    const look = (x, y) => {
        const xi = Math.round(x), yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= width || yi >= height) return null;
        const p = (yi * width + xi) * 4, r = data[p], g = data[p + 1], b = data[p + 2], v = r * 0.3 + g * 0.59 + b * 0.11;
        return [v * 0.5, (110 * (r - g)) / (v + 25), (110 * (g - b)) / (v + 25)];
    };
    const { joint, tip, before } = nail, dx = nail.dx, dy = nail.dy, nx = -dy, ny = dx;
    const wide = nail.w / NAIL_TO_FINGER, long = (tip.x - joint.x) * dx + (tip.y - joint.y) * dy;
    if (long < wide * 0.5) return null;
    const skin = [], around = [];
    for (const t of [0.15, 0.35, 0.55, 0.75, 0.95]) for (const u of [-0.22, 0.22]) {
        const c = look(before.x + (joint.x - before.x) * t + nx * u * wide, before.y + (joint.y - before.y) * t + ny * u * wide);
        if (c) skin.push(c);
    }
    // around the fingertip, but not on another finger
    const bones = [];
    for (let i = 1; i < 21; i++) { const a = points[i], b = points[i % 4 === 1 ? 0 : i - 1]; bones.push([a, b]); }
    const onHand = (x, y) => bones.some(([a, b]) => {
        const lx = b.x - a.x, ly = b.y - a.y, k = clamp(((x - a.x) * lx + (y - a.y) * ly) / (lx * lx + ly * ly || 1), 0, 1);
        return Math.hypot(x - a.x - lx * k, y - a.y - ly * k) < wide * 0.85;
    });
    for (let t = 0.1; t < 2.3; t += 0.22) for (const u of [-1.7, -1.35, -1, 1, 1.35, 1.7, -0.5, 0, 0.5]) {
        if (Math.abs(u) < 1 && t * long < long + wide * 0.8) continue;
        const x = joint.x + dx * long * t + nx * u * wide, y = joint.y + dy * long * t + ny * u * wide;
        if (onHand(x, y)) continue;
        const c = look(x, y);
        if (c) around.push(c);
    }
    const near = (c, list) => { let best = 1e9; for (const o of list) { const d = Math.abs(c[0] - o[0]) + Math.abs(c[1] - o[1]) + Math.abs(c[2] - o[2]); if (d < best) best = d; } return best; };
    // a landmark that is off can put these samples on the finger itself
    const behind = around.filter((c) => near(c, skin) > 14);
    if (skin.length < 6 || behind.length < 6 || behind.length < around.length * 0.4) return null;

    const cell = Math.max(1, wide / 24), half = Math.ceil((wide * 1.25) / cell), n = half * 2 + 1, rowStep = Math.max(1.5, wide / 14);
    const rows = [], last = long + wide * 0.75;
    let middle = 0, slack = 0.6, gone = 0, end = null;
    const sum = new Float32Array(n + 1);
    const bx = joint.x - before.x, by = joint.y - before.y, below = Math.min(Math.hypot(bx, by) * 0.6, wide * 1.2);
    for (let t = -below; t < last; t += rowStep) {
        // before the joint, rows sit on the bone leading to it
        const k = t < 0 ? t / (Math.hypot(bx, by) || 1) : 0, ox = t < 0 ? joint.x + bx * k : joint.x + dx * t, oy = t < 0 ? joint.y + by * k : joint.y + dy * t;
        for (let i = 0; i < n; i++) {
            const u = (i - half) * cell, c = look(ox + nx * u, oy + ny * u);
            sum[i + 1] = sum[i] + (c ? clamp((near(c, behind) - near(c, skin)) / 14, -1, 1) : -1);
        }
        const total = (a, b) => sum[clamp(b, 0, n)] - sum[clamp(a, 0, n)];
        let best = -1e9, from = 0, to = 0;
        const rim = Math.round((wide * 0.2) / cell);
        for (let size = Math.round((wide * 0.7) / cell); size <= (wide * 1.35) / cell; size++) {
            const c0 = middle / cell + half;
            for (let a = Math.max(0, Math.round(c0 - size / 2 - (wide * slack) / cell)); a <= c0 - size / 2 + (wide * slack) / cell && a + size <= n; a++) {
                const score = total(a, a + size) - 1.3 * (total(a - rim, a) + total(a + size, a + size + rim)) - Math.abs(size * cell / wide - 1) * 3;
                if (score > best) { best = score; from = a; to = a + size; }
            }
        }
        const core = Math.round((wide * 0.14) / cell), c1 = Math.round(middle / cell) + half;
        const solid = total(c1 - core, c1 + core + 1) / (2 * core + 1);
        if (solid < 0) { if (++gone * rowStep >= wide * 0.14 && t > long * 0.7) { end = t - gone * rowStep; break; } continue; }
        gone = 0; slack = Math.max(0.14, slack - 0.15);
        const fill = total(from, to) / (to - from), m = ((from + to) / 2 - half) * cell;
        if (t < long + wide * 0.05) middle += 0.6 * (m - middle);
        if (t > 0) rows.push({ t, m, w: (to - from) * cell, fill, edge: -(total(from - rim, from) + total(to, to + rim)) / (2 * rim) });
    }
    const stop = (end ?? long + wide * 0.3) - wide * 0.4, good = rows.filter((q) => q.t < stop && q.fill > 0.35 && q.edge > 0.15);
    if (good.length < 4 || good.length < rows.filter((q) => q.t < stop).length * 0.55) return null;
    // straight line through the middles
    const mt = good.reduce((v, q) => v + q.t, 0) / good.length, mm = good.reduce((v, q) => v + q.m, 0) / good.length;
    let st = 0, sm = 0;
    for (const q of good) { st += (q.t - mt) ** 2; sm += (q.t - mt) * (q.m - mm); }
    const lean = clamp(sm / (st + wide * wide * 0.15), -0.25, 0.25);
    const top = good.slice(-Math.max(3, good.length >> 1)).map((q) => q.w).sort((a, b) => a - b);
    return { at: (t) => mm + lean * (t - mt), lean, finger: top[top.length >> 1], end, long, wide };
}

// Moves a located nail onto the finger that is really in the picture. Changes only what was clearly seen.
export function fitNail(nail, seen, i) {
    const { joint, dx, dy } = nail, nx = -dy, ny = dx;
    let t = (nail.x - joint.x) * dx + (nail.y - joint.y) * dy;
    const fit = { l: nail.l, w: nail.w };
    if (seen.end !== null && i > 0) {
        const end = seen.end + seen.wide * 0.05;
        fit.l = clamp(end - t, nail.l * 0.88, nail.l * 1.15); t = end - fit.l;
    }
    if (i > 0) fit.w = clamp(seen.finger * 0.78, nail.w * 0.75, nail.w * 1.25);
    // The thumb's nail sits to one side of its outline, so its middle is moved only when it is far off.
    const middle = seen.at(t), m = i > 0 ? middle : middle - clamp(middle, -seen.wide * 0.25, seen.wide * 0.25), k = Math.hypot(1, seen.lean);
    fit.x = joint.x + dx * t + nx * m; fit.y = joint.y + dy * t + ny * m;
    fit.dx = (dx + nx * seen.lean) / k; fit.dy = (dy + ny * seen.lean) / k;
    return fit;
}

/* ---------- Looks ---------- */

export const DESIGNS = [
    { id: 'plain', name: 'Plain' }, { id: 'french', name: 'French tip' }, { id: 'chrome', name: 'Chrome' },
    { id: 'ombre', name: 'Ombré' }, { id: 'aura', name: 'Aura' }, { id: 'hearts', name: 'Hearts' },
    { id: 'dots', name: 'Dots' }, { id: 'swirl', name: 'Swirl' }
];
export const SHAPES = [
    { id: 'natural', name: 'Natural', reach: 1 }, { id: 'oval', name: 'Oval', reach: 1.3 },
    { id: 'almond', name: 'Almond', reach: 1.5 }, { id: 'square', name: 'Square', reach: 1.25 },
    { id: 'coffin', name: 'Coffin', reach: 1.55 }
];

function outline(shape, w, l, L) {
    const h = w / 2, b = l * 0.35, p = new Path2D();
    p.moveTo(-h, -b);
    p.bezierCurveTo(-h, -l * 0.03, -h * 0.6, 0, 0, 0);
    p.bezierCurveTo(h * 0.6, 0, h, -l * 0.03, h, -b);
    if (shape === 'almond') {
        p.bezierCurveTo(h, -L * 0.72, h * 0.45, -L, 0, -L);
        p.bezierCurveTo(-h * 0.45, -L, -h, -L * 0.72, -h, -b);
    } else if (shape === 'square') {
        p.lineTo(h * 0.96, -(L - h * 0.3)); p.quadraticCurveTo(h * 0.96, -L, h * 0.66, -L);
        p.lineTo(-h * 0.66, -L); p.quadraticCurveTo(-h * 0.96, -L, -h * 0.96, -(L - h * 0.3));
    } else if (shape === 'coffin') {
        p.lineTo(h * 0.97, -L * 0.55); p.lineTo(h * 0.6, -L * 0.96); p.quadraticCurveTo(h * 0.55, -L, h * 0.4, -L);
        p.lineTo(-h * 0.4, -L); p.quadraticCurveTo(-h * 0.55, -L, -h * 0.6, -L * 0.96); p.lineTo(-h * 0.97, -L * 0.55);
    } else {
        const s = Math.max(b, L - h * 1.05), k = Math.max(b, L - h * 0.3);
        p.lineTo(h, -s); p.bezierCurveTo(h, -k, h * 0.55, -L, 0, -L);
        p.bezierCurveTo(-h * 0.55, -L, -h, -k, -h, -s);
    }
    p.closePath();
    return p;
}

function isLight(hex) {
    const n = parseInt(hex.slice(1), 16);
    return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 165;
}

const SPECKS = Array.from({ length: 130 }, (_, i) => {
    const r = (k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
    return { x: r(1) - 0.5, y: r(2), r: 0.012 + r(3) * 0.022, c: ['rgba(255,255,255,.75)', 'rgba(255,227,168,.65)', 'rgba(0,0,0,.2)'][i % 3] };
});

const reachOf = (id) => (SHAPES.find((s) => s.id === id) || SHAPES[0]).reach;

// The nail's shape for a full length of L, cuticle at 0,0 and tip pointing up.
export const nailOutline = (shape, w, L) => outline(shape, w, L / reachOf(shape), L);

// Fills the whole nail area with the color and design only: no light, no nail shape.
// look: { color: '#RRGGBB', glitter, texture (image or null), design, shape }
// lit: true when the caller adds real light itself, as polish.js does.
export function paintPolish(ctx, look, w, L, lit = false) {
    const h = w / 2;
    const light_ = isLight(look.color), ink = light_ ? '#C2405F' : '#FFFFFF', d = look.design;
    const disc = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
    ctx.fillStyle = d === 'french' ? '#F3D3C8' : look.color;
    ctx.fillRect(-w, -L * 1.3, w * 2, L * 1.6);

    if (look.glitter && d !== 'french') {
        if (look.texture) {
            // the middle of the swatch photo, scaled to cover the nail
            const t = look.texture, s = Math.min(t.naturalWidth || t.width, t.naturalHeight || t.height) * 0.5;
            const cx = ((t.naturalWidth || t.width) - s) / 2, cy = ((t.naturalHeight || t.height) - s) / 2, z = Math.max(w, L);
            ctx.drawImage(t, cx, cy, s, s, -z / 2, -L / 2 - z / 2, z, z);
        } else {
            for (const k of SPECKS) { ctx.fillStyle = k.c; disc(k.x * w, -k.y * L, k.r * w); }
        }
    }
    if (d === 'french') {
        ctx.fillStyle = look.color;
        ctx.beginPath(); ctx.moveTo(-w, -L * 0.66); ctx.quadraticCurveTo(0, -L * 0.9, w, -L * 0.66);
        ctx.lineTo(w, -L * 1.2); ctx.lineTo(-w, -L * 1.2); ctx.fill();
    } else if (d === 'chrome' && !lit) {
        const g = ctx.createLinearGradient(-h, -L, h, -L * 0.2);
        [[0, '255,255,255,.1'], [0.3, '255,255,255,.85'], [0.48, '255,255,255,.1'], [0.62, '0,0,0,.28'], [0.8, '255,255,255,.65'], [1, '0,0,0,.2']]
            .forEach(([o, c]) => g.addColorStop(o, `rgba(${c})`));
        ctx.fillStyle = g; ctx.fillRect(-w, -L, w * 2, L);
    } else if (d === 'ombre') {
        const c = light_ ? '221,86,117' : '255,241,236', g = ctx.createLinearGradient(0, -L * 0.2, 0, -L);
        g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(0.75, `rgba(${c},.9)`);
        ctx.fillStyle = g; ctx.fillRect(-w, -L, w * 2, L);
    } else if (d === 'aura') {
        const c = light_ ? '255,111,145' : '255,243,217', g = ctx.createRadialGradient(0, -L * 0.52, 0, 0, -L * 0.52, h * 0.95);
        g.addColorStop(0.1, `rgba(${c},.95)`); g.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = g; ctx.fillRect(-w, -L, w * 2, L);
    } else if (d === 'hearts') {
        ctx.fillStyle = ink;
        for (const [x, y, z] of [[0, -L * 0.68, 1], [-h * 0.42, -L * 0.32, 0.72], [h * 0.45, -L * 0.4, 0.6]]) {
            const r = w * 0.17 * z;
            ctx.beginPath(); ctx.moveTo(x, y + r * 1.5);
            ctx.bezierCurveTo(x - r * 2.6, y - r * 0.2, x - r * 1.1, y - r * 1.7, x, y - r * 0.5);
            ctx.bezierCurveTo(x + r * 1.1, y - r * 1.7, x + r * 2.6, y - r * 0.2, x, y + r * 1.5); ctx.fill();
        }
    } else if (d === 'dots') {
        ctx.fillStyle = ink;
        for (const [x, y] of [[0, 0.8], [-0.5, 0.6], [0.5, 0.6], [0, 0.42], [-0.5, 0.24], [0.5, 0.24]]) disc(x * h, -y * L, w * 0.075);
    } else if (d === 'swirl') {
        ctx.fillStyle = ink;
        for (const [y, t] of [[0.78, 0.13], [0.5, 0.1], [0.25, 0.08]]) {
            ctx.beginPath(); ctx.moveTo(-w, -L * y);
            ctx.bezierCurveTo(-h * 0.3, -L * (y + 0.28), h * 0.2, -L * (y - 0.28), w, -L * (y + 0.06));
            ctx.lineTo(w, -L * (y + 0.06 - t));
            ctx.bezierCurveTo(h * 0.2, -L * (y - 0.28 - t), -h * 0.3, -L * (y + 0.28 - t), -w, -L * (y - t)); ctx.fill();
        }
    }

}

// One finished nail with drawn-on light: for the wheel, where there is no camera picture, and
// for browsers that can't run polish.js. light: 1 = normal room light.
export function paintNail(ctx, look, w, l, light = 1) {
    const L = l * reachOf(look.shape), h = w / 2;
    ctx.save();
    ctx.clip(nailOutline(look.shape, w, L));
    paintPolish(ctx, look, w, L);
    // match the room: dim the polish in a dark picture
    if (light < 1) { ctx.fillStyle = `rgba(20,10,8,${((1 - light) * 0.8).toFixed(3)})`; ctx.fillRect(-w, -L, w * 2, L); }
    // the nail curves away at both sides
    const g = ctx.createLinearGradient(-h, 0, h, 0);
    [[0, 0.3], [0.28, 0], [0.74, 0], [1, 0.34]].forEach(([o, a]) => g.addColorStop(o, `rgba(0,0,0,${a})`));
    ctx.fillStyle = g; ctx.fillRect(-w, -L, w * 2, L);
    // shine
    const s = ctx.createLinearGradient(0, -L * 0.82, 0, -L * 0.3);
    s.addColorStop(0, `rgba(255,255,255,${0.7 * light})`); s.addColorStop(1, `rgba(255,255,255,${0.1 * light})`);
    ctx.fillStyle = s; ctx.beginPath(); ctx.moveTo(-h * 0.62, -L * 0.3);
    ctx.bezierCurveTo(-h * 0.7, -L * 0.55, -h * 0.62, -L * 0.72, -h * 0.36, -L * 0.82);
    ctx.bezierCurveTo(-h * 0.44, -L * 0.62, -h * 0.44, -L * 0.45, -h * 0.42, -L * 0.3); ctx.fill();
    ctx.restore();
}

// Colors just past each fingertip, where the picture shows what is behind the hand.
export function backgroundColors(points, image) {
    const found = [];
    for (const [tip, joint] of [[8, 7], [12, 11], [16, 15], [20, 19]]) {
        for (const far of [0.75, 1.1]) {
            const x = Math.round(points[tip].x + (points[tip].x - points[joint].x) * far);
            const y = Math.round(points[tip].y + (points[tip].y - points[joint].y) * far);
            if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
            const p = (y * image.width + x) * 4;
            found.push([image.data[p], image.data[p + 1], image.data[p + 2]]);
        }
    }
    return found;
}

export function paintNailAt(ctx, look, nail, light) {
    if (nail.show <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = nail.show;
    ctx.translate(nail.x, nail.y);
    ctx.rotate(Math.atan2(nail.dx, -nail.dy));
    paintNail(ctx, look, nail.w, nail.l, light);
    ctx.restore();
}
