// Finds the real nails in the picture with a small neural network (used by tryon.js).
// The model file is set by NAIL_MODEL in tryon.js.

const SIZE = 320; // the network's picture is SIZE x SIZE
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The file holds 8-bit weights to halve the download; the graphics chip wants 16-bit floats.
function unpack(file) {
    const view = new DataView(file), length = view.getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length)));
    const channels = head.weights.reduce((n, w) => n + w[1], 0);
    const scales = new Float32Array(file, 4 + length, channels);
    let q = 4 + length + channels * 4, rest = q + head.weights.reduce((n, w) => n + w[1] * w[2], 0), s = 0, at = 0;
    const model = new Uint8Array(head.size), all = new Uint8Array(file), whole = new Int8Array(file);
    const f = new Float32Array(1), bits = new Uint32Array(f.buffer);
    const half = (value) => {
        f[0] = value;
        const b = bits[0], sign = (b >>> 16) & 0x8000, e = ((b >>> 23) & 255) - 112, m = b & 0x7fffff;
        if (e >= 31) return sign | 0x7bff;
        if (e <= 0) return e < -10 ? sign : sign | (((m | 0x800000) >> (14 - e)) + 1 >> 1);
        return sign | Math.min(0x7bff, ((e << 10) | (m >> 13)) + ((m >> 12) & 1));
    };
    const table = new Uint16Array(256);
    for (const [start, rows, each] of head.weights) {
        model.set(all.subarray(rest, rest + start - at), at);
        rest += start - at; at = start;
        for (let r = 0; r < rows; r++, s++) {
            for (let v = -127; v < 128; v++) table[v & 255] = half(v * scales[s]);
            for (let i = 0; i < each; i++, q++, at += 2) { const h = table[whole[q] & 255]; model[at] = h & 255; model[at + 1] = h >> 8; }
        }
    }
    model.set(all.subarray(rest), at);
    return model;
}

// vision: the MediaPipe module. files: from its FilesetResolver. Rejects when the graphics chip can't
// run the network; the try-on then keeps to hand landmarks and finger outlines.
export async function loadNailModel(vision, files, file, delegate = 'GPU') {
    const segmenter = await vision.ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: unpack(file), delegate },
        runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false
    });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');

    // source: the full picture. points: the hand's landmarks, `scale` times smaller than the picture.
    // Returns a map of how likely each spot is nail, and where it lies, in the landmarks' pixels.
    function look(source, points, scale) {
        const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
        const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
        const side = Math.max(right - left, bottom - top) * 1.3, x = (left + right - side) / 2, y = (top + bottom - side) / 2;
        ctx.fillStyle = '#727272';
        ctx.fillRect(0, 0, SIZE, SIZE);
        ctx.drawImage(source, x * scale, y * scale, side * scale, side * scale, 0, 0, SIZE, SIZE);
        let map = null;
        segmenter.segment(canvas, (result) => {
            const mask = result.confidenceMasks[0];
            const data = mask.getAsFloat32Array().slice();
            if (Number.isNaN(data[0]) || Number.isNaN(data[data.length >> 1])) throw new Error('the graphics chip got the network wrong');
            map = { data, size: mask.width, x, y, cell: side / mask.width };
        });
        return map;
    }
    look(canvas, [{ x: 0, y: 0 }, { x: SIZE, y: SIZE }], 1); // the first look is slow, so get it over with
    return { look };
}

const STEP = 2; // the network answers in blocks of 2, so every 2nd spot is enough

// All separate nail-like spots in a map. A spot too big for one nail is looked at again with a
// stricter eye, which parts nails that touch.
function spotsInMap({ data, size }, biggest) {
    const spots = [], owner = new Uint8Array(size * size);
    const grow = (start, floor, mark, list) => {
        const cells = [], todo = [start];
        owner[start] = mark;
        while (todo.length) {
            const p = todo.pop(), x = p % size, y = (p - x) / size;
            cells.push(p);
            for (const [a, b] of [[x - STEP, y], [x + STEP, y], [x, y - STEP], [x, y + STEP]]) {
                const o = b * size + a;
                if (a < 0 || b < 0 || a >= size || b >= size || owner[o] === mark || (list && owner[o] !== mark - 1) || data[o] < floor) continue;
                owner[o] = mark; todo.push(o);
            }
        }
        return cells;
    };
    const take = (cells, floor, mark) => {
        if (cells.length < 6) return;
        if (cells.length * STEP * STEP > biggest && floor < 0.9) {
            const next = floor < 0.5 ? 0.6 : floor + 0.16, parts = [];
            for (const p of cells) if (owner[p] === mark && data[p] >= next) parts.push(grow(p, next, mark + 1, true));
            if (parts.filter((q) => q.length >= 6).length) { for (const part of parts) take(part, next, mark + 1); return; }
        }
        let n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, sure = 0;
        for (const p of cells) { const x = p % size, y = (p - x) / size, v = data[p]; n++; sure += v; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; }
        const x = sx / n, y = sy / n;
        // a stricter eye sees smaller spots
        const more = floor > 0.5 ? 1.12 : 1;
        spots.push({ x, y, xx: (xx / n - x * x) * more, yy: (yy / n - y * y) * more, xy: (xy / n - x * y) * more, sure: sure / n, area: n * STEP * STEP });
    };
    for (let y = 0; y < size; y += STEP) for (let x = 0; x < size; x += STEP) { const p = y * size + x; if (!owner[p] && data[p] >= 0.45) take(grow(p, 0.45, 1, false), 0.45, 1); }
    return spots;
}

// Matches a hand's nails to the spots in its map: the nearest pairs first, each spot for one nail only.
// Landmarks can be a whole finger off on a closed hand, so distance counts in nail sizes, not in pixels.
// Returns { x, y (cuticle), dx, dy, w, l, sure } per nail, or null where the network saw none.
export function nailsInMap(nails, map) {
    const { cell } = map, found = nails.map(() => null), pairs = [];
    const spots = spotsInMap(map, (2.1 * Math.max(...nails.map((n) => n.w * Math.max(n.l, n.w)))) / cell ** 2);
    nails.forEach((nail, i) => {
        const out = nail.show <= 0.05, full = Math.max(nail.w, nail.l, nail.size * 0.16) / cell;
        // a finger seen straight from its inside can't show its nail, whatever the network thinks
        if (out && i > 0 && nail.facing < INSIDE) return;
        const cx = (nail.x + nail.dx * nail.l * 0.5 - map.x) / cell, cy = (nail.y + nail.dy * nail.l * 0.5 - map.y) / cell;
        for (const spot of spots) {
            const far = Math.hypot(spot.x - cx, spot.y - cy) / full, fit = (spot.area * cell * cell) / (nail.w * Math.max(nail.l, nail.w * 1.1));
            if (far > (out ? 1.1 : 1.8) || fit < 0.15 || fit > 4 || (out && spot.sure < 0.75)) continue;
            pairs.push({ i, spot, cost: far + (out ? 0.5 : 0) + 0.25 * Math.abs(Math.log(fit)) });
        }
    });
    const taken = new Set();
    for (const { i, spot } of pairs.sort((a, b) => a.cost - b.cost)) {
        if (found[i] || taken.has(spot)) continue;
        taken.add(spot);
        found[i] = shapeOf(spot, nails[i], map);
    }
    return found;
}
const INSIDE = -0.6;

function shapeOf({ x, y, xx, yy, xy, sure }, nail, map) {
    // turn towards the shape's own long side, but only a little: the finger knows best where it points
    let turn = Math.atan2(nail.dy, nail.dx);
    const long = 0.5 * Math.atan2(2 * xy, xx - yy), spread = Math.hypot(xx - yy, 2 * xy) / (xx + yy);
    let off = long - turn;
    off -= Math.PI * Math.round(off / Math.PI);
    if (Math.abs(off) < 0.6) turn += off * clamp(spread * 1.5, 0, 0.6);
    const dx = Math.cos(turn), dy = Math.sin(turn), { cell } = map;
    const along = xx * dx * dx + 2 * xy * dx * dy + yy * dy * dy, across = xx * dy * dy - 2 * xy * dx * dy + yy * dx * dx;
    const l = 3.7 * Math.sqrt(along) * cell, w = 3.7 * Math.sqrt(across) * cell;
    return { x: map.x + (x + 0.5) * cell - (dx * l) / 2, y: map.y + (y + 0.5) * cell - (dy * l) / 2, dx, dy, w, l, sure };
}

// The network's surest spot around a nail, 0 to 1.
export function nailNear(nail, { data, size, x, y, cell }) {
    const cx = (nail.x + nail.dx * nail.l * 0.5 - x) / cell, cy = (nail.y + nail.dy * nail.l * 0.5 - y) / cell, r = (Math.max(nail.w, nail.l) * 0.6) / cell;
    let best = 0;
    for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(size - 1, cy + r); j += 2) for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(size - 1, cx + r); i += 2) best = Math.max(best, data[j * size + i]);
    return best;
}

// Which parts of a nail the camera sees, as 8 x 8 bytes: across the nail, and from cuticle to tip.
export function coverInMap(nail, { data, size, x, y, cell }) {
    return Uint8Array.from({ length: 64 }, (_, n) => {
        const u = ((n % 8) + 0.5) / 8 - 0.5, v = ((n >> 3) + 0.5) / 8;
        // the corners are outside the nail's rounded shape, so they copy the spot nearest to them inside it
        const k = Math.min(1, 0.42 / (Math.hypot(u, v - 0.5) || 1)), a = u * k * nail.w, b = (0.5 + (v - 0.5) * k) * nail.l;
        const i = Math.round((nail.x + nail.dx * b - nail.dy * a - x) / cell), j = Math.round((nail.y + nail.dy * b + nail.dx * a - y) / cell);
        return i < 0 || j < 0 || i >= size || j >= size ? 0 : data[j * size + i] * 255;
    });
}
