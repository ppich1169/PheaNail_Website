// Follows the nails from picture to picture (used by tryon.js): which ones the camera can see,
// what is covering them, and where they are while the hand moves.
// No page or camera code lives here: give it hand landmarks, the picture, and the nail network if there is one.
import { locateNails, followFinger, fitNail, measureFinger, backgroundColors } from './nails.js';
import { readNail, readDirection } from './polish.js';
import { nailsInMap, nailNear, coverInMap } from './nail-model.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// One Euro filter: steady when the hand is still, quick when it moves.
function smooth(state, value, dt, size) {
    if (state.v === undefined) { state.v = value; state.d = 0; return value; }
    const alpha = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    state.d += alpha(4) * ((value - state.v) / dt - state.d);
    state.v += alpha(3 + (30 * Math.abs(state.d)) / size) * (value - state.v);
    return state.v;
}

// How the whole hand moved, turned and grew since the last picture, agreed between all its landmarks.
function handMove(from, to) {
    let fx = 0, fy = 0, tx = 0, ty = 0;
    from.forEach((p, i) => { fx += p.x / 21; fy += p.y / 21; tx += to[i].x / 21; ty += to[i].y / 21; });
    let a = 0, b = 0, s = 1e-6;
    from.forEach((p, i) => {
        const x = p.x - fx, y = p.y - fy, u = to[i].x - tx, v = to[i].y - ty;
        a += x * u + y * v; b += x * v - y * u; s += x * x + y * y;
    });
    a /= s; b /= s;
    return { a, b, at: (x, y) => ({ x: tx + a * (x - fx) - b * (y - fy), y: ty + b * (x - fx) + a * (y - fy) }) };
}

const middle = (n) => ({ x: n.x + (n.dx * n.l) / 2, y: n.y + (n.dy * n.l) / 2 });

// Without the network, landmarks have to say whether another finger lies over this nail.
function underFinger(nail, i, points) {
    const c = middle(nail), depth = (nail.tip.z + nail.joint.z) / 2;
    for (let k = 1; k < 21; k++) {
        if (k % 4 === 1 || (k - 1) >> 2 === i) continue;
        const a = points[k - 1], b = points[k], lx = b.x - a.x, ly = b.y - a.y;
        const t = clamp(((c.x - a.x) * lx + (c.y - a.y) * ly) / (lx * lx + ly * ly || 1), 0, 1);
        if (Math.hypot(c.x - a.x - lx * t, c.y - a.y - ly * t) < nail.w * 0.5 && a.z + (b.z - a.z) * t < depth - nail.w * 0.5) return true;
    }
    return false;
}

export function createFollower() {
    const memory = new Map(); // hand -> what each finger's nail looked like in the last pictures
    let lastLook = -1e9, lookTime = 0, lookedAt = '';

    // hands: [{ side: 'Left' or 'Right', points: 21 landmarks }], in the picture's pixels.
    // look: asks the network for its map of a hand, or null without one.
    // Returns one entry per finger. `show` (0 to 1) says how much of its polish to paint.
    function follow(hands, image, { moving, time, look }) {
        if (!hands.length) { memory.clear(); return []; }
        const w = image.width, h = image.height, seen = new Set(), nails = [];
        hands.forEach(({ side, points }) => {
            const key = seen.has(side) ? `${side}2` : side, wrist = points[0];
            seen.add(key);
            let m = memory.get(key);
            // a jump means this is a different hand, so start afresh
            if (!moving || !m || time - m.time > 400 || Math.hypot(wrist.x - m.points[0].x, wrist.y - m.points[0].y) > w * 0.35) {
                m = { fingers: Array.from({ length: 5 }, () => ({ filters: {}, misses: 0 })), time: time - 33 };
                memory.set(key, m);
            }
            const dt = Math.max(0.008, (time - m.time) / 1000), move = m.points ? handMove(m.points, points) : null;
            m.time = time; m.points = points;
            const behind = backgroundColors(points, image), guesses = locateNails(points, side === 'Left');
            guesses.forEach((nail, i) => { nail.facingShow = nail.show; if (nail.show > 0.05) fitFinger(nail, m.fingers[i], i, image, points, behind); });

            // The network is slower than a camera picture, so it looks a few times a second. In between, its
            // answer moves along with the finger, as shares of the nail's size.
            const turn = hands.length < 2 || key !== lookedAt, wait = m.hurry ? Math.max(60, lookTime * 2) : Math.max(120, lookTime * 4);
            if (look && (!moving || (turn && time - lastLook > wait))) {
                const start = performance.now(), map = look(points);
                lookTime += (lookTime ? 0.3 : 1) * (performance.now() - start - lookTime);
                lastLook = time; lookedAt = key; m.hurry = false;
                if (map) { m.mapped = true; m.map = map; learn(guesses, m, map, time); }
            }
            const mine = guesses.map((nail, i) => place(nail, i, m, { look, move, dt, time, moving, points, image }));
            m.map = null;
            m.from = readDirection(mine, m.from);
            for (const nail of mine) { nail.from = m.from; nails.push(nail); }
        });
        for (const key of memory.keys()) if (!seen.has(key)) memory.delete(key);
        oneEach(nails);
        return nails;
    }

    // Moves the landmarks' guess onto the finger in the picture.
    function fitFinger(nail, f, i, image, points, behind) {
        // How far off the first guess was is remembered as shares of the nail's size,
        // because a finger is not clear in every picture.
        const seen = followFinger(nail, image, points), k = f.ready ? 0.4 : 1, first = { ...nail };
        const keep = (name, value) => { f[name] = f[name] === undefined ? value : f[name] + k * (value - f[name]); };
        if (seen) {
            const fit = fitNail(nail, seen, i), ox = fit.x - nail.x, oy = fit.y - nail.y;
            keep('shift', (-nail.dy * ox + nail.dx * oy) / nail.w);
            keep('slide', (nail.dx * ox + nail.dy * oy) / nail.w);
            keep('w', fit.w / nail.w); keep('l', fit.l / nail.l);
            Object.assign(nail, { x: fit.x, y: fit.y, dx: fit.dx, dy: fit.dy });
            f.ready = true; f.missed = 0;
        } else {
            const real = i > 0 ? measureFinger(nail, image, behind) : { shift: null, w: null, l: null };
            if (real.w !== null) keep('w', real.w / nail.w);
            if (real.l !== null) keep('l', real.l / nail.l);
            f.missed = (f.missed ?? 0) + 1;
            // the last clear look, for a moment, then only what this picture shows
            const old = f.missed < 12, side = real.shift ?? (old ? (f.shift ?? 0) * nail.w : 0), up = old ? (f.slide ?? 0) * nail.w : 0;
            nail.x += -first.dy * side + first.dx * up; nail.y += first.dx * side + first.dy * up;
        }
        nail.followed = !!seen;
        nail.w *= f.w ?? 1; nail.l *= f.l ?? 1;
    }

    // Takes in what the network saw of each nail.
    function learn(guesses, m, map, time) {
        nailsInMap(guesses, map).forEach((real, i) => {
            const nail = guesses[i], f = m.fingers[i], old = f.real && time - f.real.time < 1000 ? f.real : null;
            if (!real) {
                // Blur can hide a nail from the network for one look, so a moving nail gets a few more chances.
                const near = nailNear(nail, map);
                f.misses += near < 0.5 ? 1 : 0.5;
                if ((f.speed ?? 0) > nail.size * 1.5) f.misses -= 0.6;
                return;
            }
            f.misses = 0;
            const ox = real.x + (real.dx * real.l) / 2 - nail.x - (nail.dx * nail.l) / 2, oy = real.y + (real.dy * real.l) / 2 - nail.y - (nail.dy * nail.l) / 2;
            const now = { across: (-nail.dy * ox + nail.dx * oy) / nail.w, along: (nail.dx * ox + nail.dy * oy) / nail.w, w: real.w / nail.w, l: real.l / nail.l, turn: nail.dx * real.dy - nail.dy * real.dx };
            for (const name in now) if (old) now[name] = old[name] + 0.5 * (now[name] - old[name]);
            f.real = { ...now, time, facing: nail.facing };
        });
    }

    // The nail with the network's corrections on it. trust: 0 (ignore them) to 1.
    function shaped(nail, real, trust) {
        const { dx, dy, w, l } = nail, side = real.across * w * trust, along = real.along * w * trust, size = Math.hypot(1, real.turn * trust);
        const c = middle(nail), out = { ...nail, w: w * (1 + (real.w - 1) * trust), l: l * (1 + (real.l - 1) * trust) };
        out.dx = (dx - dy * real.turn * trust) / size; out.dy = (dy + dx * real.turn * trust) / size;
        out.x = c.x - dy * side + dx * along - (out.dx * out.l) / 2; out.y = c.y + dx * side + dy * along - (out.dy * out.l) / 2;
        return out;
    }

    function place(guess, i, m, { look, move, dt, time, moving, points, image }) {
        const f = m.fingers[i], real = f.real, fresh = real && look ? clamp(2 - (time - real.time) / Math.max(1000, lookTime * 5), 0, 1) : 0;
        const nail = fresh ? shaped(guess, real, fresh) : guess;
        // Seen by the network, and the finger has not turned since: painted, even where the landmarks
        // would say that the nail faces away.
        const sure = fresh > 0 && Math.abs(nail.facing - real.facing) < 0.35 && f.misses < 2;
        let show = sure ? 1 : guess.facingShow, why = sure ? 'seen' : show > 0.3 ? 'guessed' : 'turned away';
        if (look && m.mapped && !sure && f.misses >= (moving ? 2 : 1)) { show = 0; why = 'hidden'; }
        if (!sure && show && underFinger(nail, i, points)) { show = 0; why = 'under a finger'; }
        const c = middle(nail);
        if (c.x < 0 || c.y < 0 || c.x >= image.width || c.y >= image.height) { show = 0; why = 'outside'; }

        // Carry last picture's nail along with the whole hand first, so only the finger's own movement gets smoothed.
        const k = f.filters;
        let dx = 0, dy = 0;
        if (move && k.x) {
            const to = move.at(k.x.v, k.y.v), far = Math.hypot(to.x - k.x.v, to.y - k.y.v) / nail.size;
            const much = clamp((far - 0.003) / 0.012, 0, 1); // landmarks tremble a little even on a still hand
            dx = (to.x - k.x.v) * much; dy = (to.y - k.y.v) * much;
            k.x.v += dx; k.y.v += dy;
            const a = 1 + (move.a - 1) * much, b = move.b * much, u = k.dx.v, v = k.dy.v;
            k.dx.v = a * u - b * v; k.dy.v = b * u + a * v;
            k.w.v *= Math.hypot(a, b); k.l.v *= Math.hypot(a, b);
        }
        for (const name of ['x', 'y', 'w', 'l']) nail[name] = smooth(k[name] ??= {}, nail[name], dt, nail.size);
        for (const name of ['dx', 'dy']) nail[name] = smooth(k[name] ??= {}, nail[name], dt, 1);
        f.speed = nail.speed = Math.hypot(k.x.d + dx / dt, k.y.d + dy / dt);
        const light = show > 0 || f.show > 0.03 ? readNail(nail, image) : null;
        // The network needs a moment. Until it has looked, a nail that suddenly has another color or brightness
        // than a moment ago has something in front of it.
        if (light && moving && f.light) {
            const ratio = light.usual / f.light.usual, changed = Math.hypot(light.r - f.light.r, light.g - f.light.g) > 0.07 || ratio < 0.35 || ratio > 2.8 || (light.trust < 0.2 && f.light.trust > 0.5);
            if (f.changed && real?.time > f.changed) { f.light = light; f.changed = 0; f.settled = time + 600; } // the network still sees the nail, so this is its new look
            else if (!changed || f.cover || time < f.settled) f.changed = 0; else f.changed ||= time;
            if (f.changed && time - f.changed < 1000) { show = 0; why = 'covered'; m.hurry = true; }
        }
        // polish leaves faster than it arrives: late color on skin looks worse than a late nail
        f.show = f.show === undefined ? show : f.show + (show - f.show) * (1 - Math.exp(-dt / (show < f.show ? 0.02 : 0.05)));
        nail.show = f.show < 0.03 ? 0 : f.show;
        if (m.map) {
            // leave out the part that something lies over
            const cover = why === 'seen' ? coverInMap(nail, m.map) : null;
            f.cover = cover && cover.filter((v) => v < 64).length > 14 ? cover : null;
        }
        nail.why = why; nail.traced = fresh > 0; nail.cover = f.cover;
        if (light && !f.changed) f.light = f.light ? Object.fromEntries(Object.keys(light).map((name) => [name, f.light[name] + 0.25 * (light[name] - f.light[name])])) : light;
        nail.light = f.light;
        return nail;
    }

    // Two nails can't be in one place: the one that was really seen stays.
    function oneEach(nails) {
        const worth = (n) => n.show + (n.why === 'seen' ? 1 : 0);
        nails.forEach((a, i) => nails.slice(0, i).forEach((b) => {
            if (!a.show || !b.show) return;
            const p = middle(a), q = middle(b);
            if (Math.hypot(p.x - q.x, p.y - q.y) > Math.min(a.w, b.w) * 0.55) return;
            const lose = worth(a) > worth(b) ? b : a;
            lose.show = 0; lose.why = 'same spot';
        }));
    }

    return { follow, forget: () => memory.clear(), lookTime: () => lookTime };
}
