// Finds the real nails in the picture with a small neural network (used by tryon.js).
// The network is a YOLOv8 nail model; see vendor/nail-model/README.md for where it comes from and its license.

const SIZE = 320; // the network's picture is SIZE x SIZE
const SURE = 0.25;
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

// Matches a hand's nails to the spots in its map. Landmarks can be a whole finger off, so nails left
// without a spot get a second, wider look among the spots nobody took.
export function nailsInMap(nails, map) {
    const taken = new Set(), found = nails.map((nail) => (nail.show > 0.05 ? nailInMap(nail, map, taken, 0.8) : null));
    return found.map((f, i) => f ?? (nails[i].show > 0.05 ? nailInMap(nails[i], map, taken, 1.8) : null));
}

// The spot of the map that belongs to this nail, as { x, y (cuticle), dx, dy, w, l }, or null when the
// network saw no nail there. The landmarks say where to look; the network says what the nail looks like.
function nailInMap(nail, map, taken, range) {
    const { data, size, cell } = map, step = 2; // the network answers in blocks of 4, so every 2nd spot is plenty
    const cx = (nail.x + nail.dx * nail.l * 0.5 - map.x) / cell, cy = (nail.y + nail.dy * nail.l * 0.5 - map.y) / cell;
    const w = nail.w / cell, l = nail.l / cell, near = Math.max(w, l) * range, reach = near + Math.max(w, l) * 0.8;
    let seed = -1, best = SURE;
    const even = (v) => v - (v % step); // one grid for all nails, so `taken` works
    const x0 = even(Math.max(0, Math.floor(cx - reach))), x1 = Math.min(size - 1, Math.ceil(cx + reach)), y0 = even(Math.max(0, Math.floor(cy - reach))), y1 = Math.min(size - 1, Math.ceil(cy + reach));
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
        if (taken.has(y * size + x)) continue;
        const value = data[y * size + x] * (1 - 0.6 * Math.hypot(x - cx, y - cy) / near);
        if (value > best * 0.999 && Math.hypot(x - cx, y - cy) < near) { best = value; seed = y * size + x; }
    }
    if (seed < 0) return null;
    // everything joined to that spot
    const floor = Math.max(SURE * 0.6, data[seed] * 0.4), seen = new Set([seed]), todo = [seed];
    let n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
    while (todo.length) {
        const p = todo.pop(), x = p % size, y = (p - x) / size;
        n++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y;
        for (const [a, b] of [[x - step, y], [x + step, y], [x, y - step], [x, y + step]]) {
            const o = b * size + a;
            if (a < x0 || a > x1 || b < y0 || b > y1 || seen.has(o) || taken.has(o) || data[o] < floor) continue;
            seen.add(o); todo.push(o);
        }
    }
    if (n < 6) return null;
    const mx = sx / n, my = sy / n;
    xx = xx / n - mx * mx; yy = yy / n - my * my; xy = xy / n - mx * my;
    // turn towards the shape's own long side, but only a little: the finger knows best where it points
    let turn = Math.atan2(nail.dy, nail.dx);
    const long = 0.5 * Math.atan2(2 * xy, xx - yy), spread = Math.hypot(xx - yy, 2 * xy) / (xx + yy);
    let off = long - turn;
    off -= Math.PI * Math.round(off / Math.PI);
    if (Math.abs(off) < 0.6) turn += off * clamp(spread * 1.5, 0, 0.6);
    const dx = Math.cos(turn), dy = Math.sin(turn);
    const along = xx * dx * dx + 2 * xy * dx * dy + yy * dy * dy, across = xx * dy * dy - 2 * xy * dx * dy + yy * dx * dx;
    const found = { w: 3.7 * Math.sqrt(across) * cell, l: 3.7 * Math.sqrt(along) * cell, dx, dy, sure: data[seed] };
    if (found.w < nail.w * 0.6 || found.w > nail.w * 1.5 || found.l < nail.l * 0.5 || found.l > nail.l * 1.7) return null;
    for (const p of seen) taken.add(p);
    found.x = map.x + (mx + 0.5) * cell - dx * found.l / 2; found.y = map.y + (my + 0.5) * cell - dy * found.l / 2;
    return found;
}
