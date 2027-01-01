// Live camera try-on (tryon.html): camera, hand tracking and the color/design/shape wheel.
// Runs entirely on the phone. script.js supplies sign-in, likes and the chosen salon.
import { locateNails, followFinger, fitNail, measureFinger, backgroundColors, paintNail, paintNailAt, DESIGNS, SHAPES } from './nails.js';
import { createPainter, readScene, readNail, readDirection, readSharpness } from './polish.js';
import { loadNailModel, nailsInMap } from './nail-model.js';

const VENDOR = new URL('vendor/mediapipe', import.meta.url).href;
const STEP = 64; // width of one item on the wheel
const SMALL = 480; // the picture is analysed at this size
const $ = (id) => document.getElementById(id);
const video = $('video'), track = $('track'), rail = $('rail');
// Polish lit by the picture when the browser can (WebGL), drawn flat when it can't.
let view = $('view'), painter = null, ctx = null;
try { painter = createPainter(view); } catch (error) { console.warn('Painting flat:', error?.message || error); }
if (!painter) { view.replaceWith(view = view.cloneNode()); ctx = view.getContext('2d'); }
const small = document.createElement('canvas');
const smallCtx = small.getContext('2d', { willReadFrequently: true });

/* ---------- What script.js knows (it may have failed to load, and try-on still works) ---------- */
const shared = {
    likes: () => { try { return likedColors; } catch { return []; } },
    salon: () => { try { return selectedSalon; } catch { return null; } }
};

/* ---------- The look ---------- */
let colors = [], list = [], color = null, tab = 'color', family = 'all';
let design = DESIGNS[0], shape = SHAPES[0], nailSize = 1;
const textures = new Map();

function hsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
}

function familyOf(hex) {
    const { h, s, l } = hsl(hex);
    if (l < 0.13) return 'dark';
    if (l > 0.9 || (s < 0.12 && l > 0.75)) return 'white';
    if (s < 0.12) return l < 0.3 ? 'dark' : 'gray';
    if (h >= 12 && h < 50 && (s < 0.62 || l > 0.75)) return l < 0.35 ? 'brown' : 'nude';
    if (h < 12 || h >= 348) return l > 0.68 ? 'pink' : 'red';
    if (h < 42) return 'orange';
    if (h < 68) return 'yellow';
    if (h < 165) return 'green';
    if (h < 250) return 'blue';
    if (h < 300) return 'purple';
    return 'pink';
}

const FAMILIES = [
    ['all', 'All'], ['liked', 'My likes'], ['glitter', 'Glitter'], ['pink', 'Pink', '#FE2F76'], ['red', 'Red', '#C4161C'], ['nude', 'Nude', '#D9AE94'],
    ['orange', 'Orange', '#F47B3A'], ['yellow', 'Yellow', '#F5D04C'], ['green', 'Green', '#4E9F6B'], ['blue', 'Blue', '#2F7FC1'],
    ['purple', 'Purple', '#8A4FB0'], ['brown', 'Brown', '#7A4B35'], ['white', 'White', '#FFFFFF'], ['gray', 'Gray', '#9A9A9E'], ['dark', 'Black', '#15101A']
];

// Swatch photos for glitter shades exist on this site for these brands. Photos on other
// sites would stop the browser from saving the picture, so those shades get drawn sparkle.
function textureFor(c) {
    if (!c.glitter || !['DC', 'DIVA', 'DND'].includes(c.brand)) return null;
    let image = textures.get(c.polish_id);
    if (!image) {
        image = new Image();
        image.onload = () => { drawWheel(true); if (still) paintStill(); };
        image.src = `glitter_images/thumbs/${c.brand}_${c.id}_${c.name.replace(/[^a-z0-9]/gi, '_')}.webp`;
        textures.set(c.polish_id, image);
    }
    return image.complete && image.naturalWidth ? image : null;
}

const lookFor = (c, d, s) => ({ color: c.hexcode, glitter: c.glitter === true, texture: textureFor(c), design: d.id, shape: s.id, name: c.polish_id, reach: s.reach });

function buildList() {
    const brands = shared.salon()?.brands;
    const carried = brands?.length ? colors.filter((c) => brands.includes(c.brand)) : colors;
    const liked = new Set(shared.likes().map((c) => c.polish_id));
    list = family === 'all' ? carried
        : family === 'liked' ? colors.filter((c) => liked.has(c.polish_id))
        : family === 'glitter' ? carried.filter((c) => c.glitter)
        : carried.filter((c) => c.family === family);
}

/* ---------- The wheel ---------- */
const items = () => (tab === 'color' ? list : tab === 'design' ? DESIGNS : SHAPES);
const chosen = () => (tab === 'color' ? list.indexOf(color) : tab === 'design' ? DESIGNS.indexOf(design) : SHAPES.indexOf(shape));
const drawn = new Map(); // only the items near the middle exist: there are over 1,700 colors
let settleTimer = 0, openWheel = false;

function drawWheel(repaint = false) {
    const all = items(), side = track.clientWidth / 2 - STEP / 2;
    if (repaint) { rail.replaceChildren(); drawn.clear(); }
    rail.style.width = `${side * 2 + Math.max(1, all.length) * STEP}px`;
    const middle = Math.round(track.scrollLeft / STEP), reach = Math.ceil(track.clientWidth / STEP / 2) + 2;
    for (const [i, el] of drawn) if (Math.abs(i - middle) > reach) { el.remove(); drawn.delete(i); }
    const now = chosen();
    for (let i = Math.max(0, middle - reach); i <= Math.min(all.length - 1, middle + reach); i++) {
        let el = drawn.get(i);
        if (!el) {
            el = document.createElement('button');
            el.style.left = `${side + i * STEP}px`;
            const c = document.createElement('canvas'), k = 2, x = c.getContext('2d');
            c.width = 40 * k; c.height = 56 * k;
            const item = all[i];
            const look = lookFor(tab === 'color' ? item : color, tab === 'design' ? item : design, tab === 'shape' ? item : shape);
            const reachOf = (tab === 'shape' ? item : shape).reach;
            x.scale(k, k); x.translate(20, 52);
            paintNail(x, look, 27, tab === 'shape' ? 30 : 46 / reachOf);
            el.append(c);
            el.onclick = () => (i === chosen() ? takePhoto() : track.scrollTo({ left: i * STEP, behavior: 'smooth' }));
            drawn.set(i, el);
            rail.append(el);
        }
        const item = all[i], name = tab === 'color' ? `${item.name}, ${item.brand} ${item.id}` : item.name;
        el.setAttribute('aria-label', i === now ? `${name}, selected. Take photo` : name);
        el.setAttribute('aria-current', i === now ? 'true' : 'false');
    }
}

function openTab(next) {
    tab = next;
    for (const b of $('tabs').children) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    $('families').hidden = tab !== 'color';
    $('design-note').hidden = tab !== 'design';
    $('size-row').hidden = tab !== 'shape';
    openWheel = false; // moving the wheel into place must not count as a choice
    drawWheel(true);
    track.scrollLeft = Math.max(0, chosen()) * STEP;
    drawWheel();
    requestAnimationFrame(() => { openWheel = true; });
}

track.addEventListener('scroll', () => {
    if (!openWheel) return;
    const all = items(), i = Math.min(all.length - 1, Math.max(0, Math.round(track.scrollLeft / STEP)));
    if (all[i] && i !== chosen()) {
        if (tab === 'color') color = all[i]; else if (tab === 'design') design = all[i]; else shape = all[i];
        showLook();
    }
    drawWheel();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
        if (Math.abs(track.scrollLeft - i * STEP) > 1) track.scrollTo({ left: i * STEP, behavior: 'smooth' });
    }, 140);
}, { passive: true });
// a computer mouse wheel scrolls up and down; the color wheel goes sideways
track.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); track.scrollLeft += e.deltaY; }
}, { passive: false });

function showLook() {
    if (!color) return;
    $('look-name').textContent = color.name;
    $('look-detail').textContent = `${color.brand} ${color.id} · ${design.name} · ${shape.name}`;
    showLike();
    if (still) paintStill();
}

function showLike() {
    if (!color) return;
    const on = shared.likes().some((c) => c.polish_id === color.polish_id);
    $('like').setAttribute('aria-pressed', String(on));
    $('like').firstElementChild.textContent = on ? 'favorite' : 'favorite_border';
}

function refreshList() {
    if (!colors.length) return;
    buildList();
    if (list.length && !list.includes(color)) color = list[0];
    showLook();
    if (tab === 'color') openTab('color');
}

/* ---------- Finding and following nails ---------- */
let tracker = null, trackerLoading = null, trackerMode = 'VIDEO', lastStamp = 0;
let scene = null, frames = 0; // the room's light, and how sharp the camera is
const memory = new Map(); // hand -> what each finger's nail looked like in the last pictures

// The nail network loads after the camera is running, because the try-on works without it.
const NAIL_MODEL = ''; // address of the model file; empty: nails come from the hand landmarks and finger outlines
let nailModel = null, modelLoading = null, modelNote = 'none', lastLook = 0, lookTime = 0, lookedAt = '';
function startNailModel() {
    if (!NAIL_MODEL) return null;
    modelLoading ||= (async () => {
        const [vision, files, response] = await Promise.all([
            import(`${VENDOR}/vision_bundle.mjs`),
            import(`${VENDOR}/vision_bundle.mjs`).then((v) => v.FilesetResolver.forVisionTasks(VENDOR)), fetch(NAIL_MODEL)
        ]);
        if (!response.ok) throw new Error(`nail model: ${response.status}`);
        modelNote = 'starting';
        nailModel = await loadNailModel(vision, files, await response.arrayBuffer());
        modelNote = 'on';
        if (still) usePhoto(still.file);
    })().catch((error) => { modelNote = 'off'; console.warn('Nail shapes without the network:', error?.message || error); });
    return modelLoading;
}

function loadTracker(onProgress = () => {}) {
    trackerLoading ||= (async () => {
        const [{ HandLandmarker, FilesetResolver }, model] = await Promise.all([
            import(`${VENDOR}/vision_bundle.mjs`), download(`${VENDOR}/hand_landmarker.task`, onProgress)
        ]);
        const files = await FilesetResolver.forVisionTasks(VENDOR);
        const make = (delegate) => HandLandmarker.createFromOptions(files, {
            baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', numHands: 2
        });
        try { tracker = await make('GPU'); } catch (error) {
            console.warn('Hand tracking without the graphics chip:', error?.message || error);
            tracker = await make('CPU');
        }
    })().catch((error) => { trackerLoading = null; throw error; });
    return trackerLoading;
}

async function download(url, onProgress) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const total = Number(response.headers.get('content-length')) || 7819105;
    if (!response.body) return new Uint8Array(await response.arrayBuffer());
    const parts = [], reader = response.body.getReader();
    let got = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        onProgress(Math.min(1, got / total));
    }
    const all = new Uint8Array(got);
    let at = 0;
    for (const part of parts) { all.set(part, at); at += part.length; }
    return all;
}

// One Euro filter: steady when the hand is still, quick when it moves.
function smooth(state, value, dt, size) {
    if (state.v === undefined) { state.v = value; state.d = 0; return value; }
    const alpha = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    state.d += alpha(3) * ((value - state.v) / dt - state.d);
    state.v += alpha(3 + (25 * Math.abs(state.d)) / size) * (value - state.v);
    return state.v;
}

// Reads the picture in `small` and returns the nails in it, in `small`'s pixels.
function findNails(moving, time, source, scale) {
    const w = small.width, h = small.height;
    const found = moving ? tracker.detectForVideo(small, time) : tracker.detect(small);
    const image = smallCtx.getImageData(0, 0, w, h);
    if (!found.landmarks.length) { memory.clear(); scene = readScene(image, [], moving ? scene : null); return []; }
    const seen = new Set(), nails = [];
    found.landmarks.forEach((marks, n) => {
        const hand = found.handedness[n][0].categoryName, key = seen.has(hand) ? `${hand}2` : hand;
        seen.add(key);
        let m = memory.get(key);
        const wrist = { x: marks[0].x * w, y: marks[0].y * h };
        // a jump means this is a different hand, so start afresh
        if (!moving || !m || time - m.time > 400 || Math.hypot(wrist.x - m.wrist.x, wrist.y - m.wrist.y) > w * 0.35) {
            m = { fingers: Array.from({ length: 5 }, () => ({ filters: {} })), time: time - 33 };
            memory.set(key, m);
        }
        const dt = Math.max(0.008, (time - m.time) / 1000);
        m.time = time; m.wrist = wrist;
        const points = marks.map((p) => ({ x: p.x * w, y: p.y * h, z: p.z * w }));
        const behind = backgroundColors(points, image), mine = [], guesses = locateNails(points, hand === 'Left');
        guesses.forEach((nail, i) => {
            const f = m.fingers[i];
            if (nail.show > 0.05) {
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
        });
        // The network is slower than a camera picture, so it looks a few times a second. In between, its
        // answer moves along with the finger, as shares of the nail's size.
        const turn = found.landmarks.length < 2 || key !== lookedAt;
        if (nailModel && !debug?.guess && guesses.some((n) => n.show > 0.05) && (!moving || (turn && time - lastLook > Math.max(120, lookTime * 4)))) {
            const start = performance.now();
            let map = null;
            try { map = nailModel.look(source, points, scale); } catch (error) { nailModel = null; modelNote = 'failed'; console.warn(error); }
            lookTime += (lookTime ? 0.3 : 1) * (performance.now() - start - lookTime);
            lastLook = time; lookedAt = key;
            if (map) nailsInMap(guesses, map).forEach((real, i) => {
                const nail = guesses[i], f = m.fingers[i];
                if (!real) return;
                const ox = real.x + real.dx * real.l / 2 - nail.x - nail.dx * nail.l / 2, oy = real.y + real.dy * real.l / 2 - nail.y - nail.dy * nail.l / 2;
                const now = { across: (-nail.dy * ox + nail.dx * oy) / nail.w, along: (nail.dx * ox + nail.dy * oy) / nail.w, w: real.w / nail.w, l: real.l / nail.l, turn: nail.dx * real.dy - nail.dy * real.dx };
                const old = f.real && time - f.real.time < 1000 ? f.real : null;
                for (const name in now) if (old) now[name] = old[name] + 0.5 * (now[name] - old[name]);
                f.real = { ...now, time };
            });
        }
        guesses.forEach((nail, i) => {
            const f = m.fingers[i], real = f.real, trust = real && !debug?.guess ? Math.min(1, Math.max(0, 2 - (time - real.time) / Math.max(1000, lookTime * 5))) : 0;
            nail.traced = trust > 0;
            if (trust) {
                const { dx, dy } = nail, w = nail.w, side = real.across * w * trust, up = real.along * w * trust + (nail.l * (1 - (1 + (real.l - 1) * trust))) / 2;
                const mx = nail.x - dy * side + dx * up, my = nail.y + dx * side + dy * up;
                const size = Math.hypot(1, real.turn * trust);
                nail.w *= 1 + (real.w - 1) * trust; nail.l *= 1 + (real.l - 1) * trust;
                nail.dx = (dx - dy * real.turn * trust) / size; nail.dy = (dy + dx * real.turn * trust) / size;
                // turn about the nail's middle, not its cuticle
                nail.x = mx + (dx - nail.dx) * nail.l / 2; nail.y = my + (dy - nail.dy) * nail.l / 2;
            }
            for (const name of ['x', 'y', 'w', 'l']) nail[name] = smooth(f.filters[name] ??= {}, nail[name], dt, nail.size);
            for (const name of ['dx', 'dy', 'show']) nail[name] = smooth(f.filters[name] ??= {}, nail[name], dt, 1);
            nail.w *= nailSize; nail.l *= nailSize;
            nail.speed = Math.hypot(f.filters.x.d, f.filters.y.d);
            const light = nail.show > 0.02 ? readNail(nail, image) : null;
            if (light) f.light = f.light ? Object.fromEntries(Object.keys(light).map((name) => [name, f.light[name] + 0.25 * (light[name] - f.light[name])])) : light;
            nail.light = f.light;
            mine.push(nail);
        });
        m.from = readDirection(mine, m.from);
        for (const nail of mine) { nail.from = m.from; nails.push(nail); }
    });
    for (const key of memory.keys()) if (!seen.has(key)) memory.delete(key);
    scene = { ...readScene(image, nails, moving ? scene : null), edge: moving ? scene?.edge : undefined };
    return nails;
}

// Checks now and then how sharp the picture is, so the polish can have the same edges.
function checkSharpness(source, nails, scale) {
    const nail = nails.find((n) => n.show > 0.6);
    if (!nail || (scene.edge && frames++ % 15)) return;
    const edge = readSharpness(source, nail, scale);
    if (edge) scene.edge = scene.edge ? scene.edge + 0.3 * (edge - scene.edge) : edge;
}

// Takes the picture that the polish goes on.
function takePicture(source) {
    if (painter) painter.load(source); else ctx.drawImage(source, 0, 0, view.width, view.height);
}

function paint(nails, scale) {
    const look = color && lookFor(color, design, shape);
    if (painter) { painter.draw(nails, look, scene, scale, debug?.view); return; }
    if (!look) return;
    ctx.save();
    ctx.scale(scale, scale);
    for (const nail of nails) paintNailAt(ctx, look, nail, scene.exposure);
    ctx.restore();
}

function fitCanvases(w, h) {
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
    const sw = Math.round(w > h ? (SMALL * w) / h : SMALL), sh = Math.round((sw * h) / w);
    if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
}

/* ---------- Camera ---------- */
let stream = null, facing = 'environment', running = false, still = null, lastFrame = -1, lastSeen = 0, shown = 0, tipShown = '';

function tip(text) {
    if (text === tipShown) return;
    tipShown = text;
    $('tip').textContent = text;
    $('tip').hidden = !text;
}

function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    if (video.readyState < 2 || !video.videoWidth || video.currentTime === lastFrame) return;
    lastFrame = video.currentTime;
    fitCanvases(video.videoWidth, video.videoHeight);
    // The polish goes on the same picture it was measured from, so it never trails behind the hand.
    const began = performance.now();
    takePicture(video);
    const taking = performance.now() - began;
    smallCtx.drawImage(video, 0, 0, small.width, small.height);
    const now = Math.max(performance.now(), lastStamp + 1);
    lastStamp = now;
    let nails = [];
    try { nails = findNails(true, now, video, view.width / small.width); } catch (error) { failed(error); return; }
    const measured = performance.now(), scale = view.width / small.width;
    if (nails.length) checkSharpness(video, nails, scale);
    paint(nails, scale);
    debug?.report({ nails, scene, start: now, measured, taking, model: modelNote, lookTime, video, painter });
    if (nails.some((n) => n.show > 0.3)) { lastSeen = now; shown ||= now;
        tip(now - shown < 5000 ? 'Tap the camera to take a photo' : '');
    }
    else if (now - lastSeen > 700) tip(nails.length ? 'Turn your hand so your nails face the camera' : 'Hold the back of your hand in view');
}

function failed(error) {
    console.error('Try-on stopped:', error);
    stopCamera();
    showStart('Something went wrong while looking for your nails. Try again, or use a photo.', 'Try again');
}

function showStart(text, button) {
    $('start-text').textContent = text;
    $('start-camera').textContent = button;
    $('start-camera').disabled = false;
    $('start').hidden = false;
    $('flip').hidden = true;
    $('shutter').setAttribute('aria-label', 'Start camera');
    tip('');
}

function stopCamera() {
    running = false;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
}

async function startCamera() {
    const button = $('start-camera');
    button.disabled = true;
    button.textContent = 'Starting…';
    if (!navigator.mediaDevices?.getUserMedia) {
        showStart('This browser can’t open the camera. Open the page in Safari or Chrome, or use a photo.', 'Try again');
        return;
    }
    // ask for the camera and fetch the tracker side by side
    const ready = loadTracker((p) => { button.textContent = `Getting ready… ${Math.round(p * 100)}%`; });
    ready.catch(() => {});
    try {
        stopCamera();
        stream = await navigator.mediaDevices.getUserMedia({
            audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        video.srcObject = stream;
        await video.play();
    } catch (error) {
        console.warn('Camera:', error?.name, error?.message);
        stopCamera();
        showStart(error?.name === 'NotAllowedError'
            ? 'The camera is blocked for this site. Allow it in your browser’s settings for this page, or use a photo.'
            : 'We couldn’t open a camera here. You can use a photo of your hand instead.', 'Try again');
        return;
    }
    try { await ready; if (trackerMode !== 'VIDEO') { await tracker.setOptions({ runningMode: 'VIDEO' }); trackerMode = 'VIDEO'; } } catch (error) {
        console.error('Hand tracker:', error);
        stopCamera();
        showStart('The nail finder didn’t download. Check your connection and try again.', 'Try again');
        return;
    }
    if (!stream) return; // closed while loading
    still = null;
    memory.clear();
    lastFrame = -1;
    view.classList.remove('is-still');
    view.classList.toggle('is-mirrored', facing === 'user');
    $('start').hidden = true;
    $('flip').hidden = false;
    $('flip').setAttribute('aria-label', 'Switch camera');
    $('flip').firstElementChild.textContent = 'cameraswitch';
    $('shutter').setAttribute('aria-label', 'Take photo');
    running = true;
    requestAnimationFrame(frame);
    startNailModel();
}

/* ---------- A photo in place of the camera ---------- */
async function usePhoto(file) {
    const button = $('start-camera');
    const image = new Image(), url = URL.createObjectURL(file);
    try {
        image.src = url;
        await image.decode();
    } catch {
        showStart('That file couldn’t be opened as a photo. Try another one.', 'Start camera');
        URL.revokeObjectURL(url);
        return;
    }
    button.disabled = true;
    try {
        await loadTracker((p) => { button.textContent = `Getting ready… ${Math.round(p * 100)}%`; });
        stopCamera();
        if (trackerMode !== 'IMAGE') { await tracker.setOptions({ runningMode: 'IMAGE' }); trackerMode = 'IMAGE'; }
        const k = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
        fitCanvases(Math.round(image.naturalWidth * k), Math.round(image.naturalHeight * k));
        smallCtx.drawImage(image, 0, 0, small.width, small.height);
        // the picture at the size it is shown, which is also what the graphics chip can take
        const picture = document.createElement('canvas');
        picture.width = view.width; picture.height = view.height;
        picture.getContext('2d').drawImage(image, 0, 0, view.width, view.height);
        const keep = nailSize;
        nailSize = 1; // the slider is applied when painting, so it can still be moved
        const nails = findNails(false, performance.now(), picture, view.width / small.width);
        nailSize = keep;
        still = { image: picture, nails, file };
        checkSharpness(picture, nails, view.width / small.width);
        still.scene = scene;
    } catch (error) { failed(error); return; } finally { URL.revokeObjectURL(url); }
    view.classList.add('is-still');
    view.classList.remove('is-mirrored');
    $('start').hidden = true;
    $('flip').hidden = false;
    $('flip').setAttribute('aria-label', 'Back to the camera');
    $('flip').firstElementChild.textContent = 'photo_camera';
    tip(still.nails.some((n) => n.show > 0.3) ? '' : 'No nails found. Try a photo of the back of your hand');
    $('shutter').setAttribute('aria-label', 'Take photo');
    paintStill();
    startNailModel();
}

function paintStill() {
    scene = still.scene;
    takePicture(still.image);
    paint(still.nails.map((n) => ({ ...n, w: n.w * nailSize, l: n.l * nailSize })), view.width / small.width);
}

/* ---------- Taking and saving the picture ---------- */
let picture = null;

function takePhoto() {
    if (!running && !still) return;
    painter?.redraw(); // the graphics chip only keeps its picture until the end of this step
    const out = document.createElement('canvas'), x = out.getContext('2d');
    // save what is on screen: the live picture is cropped to fill the space above the controls
    const box = view.getBoundingClientRect(), k = still ? 0 : Math.max(box.width / view.width, box.height / view.height);
    out.width = k ? Math.round(box.width / k) : view.width;
    out.height = k ? Math.round(box.height / k) : view.height;
    if (view.classList.contains('is-mirrored')) { x.translate(out.width, 0); x.scale(-1, 1); }
    x.drawImage(view, (out.width - view.width) / 2, (out.height - view.height) / 2);
    out.toBlob((blob) => {
        if (!blob) return;
        const name = `${color.brand}-${color.id}-${color.name}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
        picture = new File([blob], `nails-${name}.jpg`, { type: 'image/jpeg' });
        $('result-image').src = URL.createObjectURL(blob);
        $('result').hidden = false;
        $('save').focus();
    }, 'image/jpeg', 0.92);
}

async function savePicture() {
    if (navigator.canShare?.({ files: [picture] })) {
        try { await navigator.share({ files: [picture] }); return; } catch (error) {
            if (error?.name === 'AbortError') return; // closed the share sheet
        }
    }
    const a = document.createElement('a');
    a.href = $('result-image').src;
    a.download = picture.name;
    a.click();
}

function closeResult() {
    $('result').hidden = true;
    URL.revokeObjectURL($('result-image').src);
    $('result-image').removeAttribute('src');
}

/* ---------- Debug view: tryon.html?debug=1 ---------- */
const debug = new URLSearchParams(location.search).has('debug') ? (await import('./tryon-debug.js')).start({
    old: (on) => { // the flat painting, to compare looks and speed
        if (on && painter) { view.painter = painter; painter = null; view.hidden = true; const flat = view.cloneNode(); flat.hidden = false; flat.lit = view; view.after(flat); view = flat; ctx = view.getContext('2d'); }
        else if (!on && view.lit) { const lit = view.lit; lit.className = view.className; view.remove(); lit.hidden = false; view = lit; painter = lit.painter; }
        if (still) { fitCanvases(still.image.width, still.image.height); paintStill(); }
    },
    repaint: () => still && paintStill(),
    refind: () => still && usePhoto(still.file)
}) : null;

/* ---------- Wiring ---------- */
$('start-camera').onclick = startCamera;
$('shutter').onclick = () => { if (!$('start').hidden) { if (!$('start-camera').disabled) startCamera(); } else takePhoto(); };
$('start-photo').onclick = () => $('photo-input').click();
$('photo-input').onchange = (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) usePhoto(file); };
$('flip').onclick = () => { if (!still) facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
$('save').onclick = savePicture;
$('retake').onclick = closeResult;
$('size').oninput = (e) => { nailSize = e.target.value / 100; if (still) paintStill(); };
for (const b of $('tabs').children) b.onclick = () => color && openTab(b.dataset.tab);
$('like').onclick = async () => {
    if (!color || typeof window.toggleLikeColor !== 'function') return;
    $('like').disabled = true;
    try { await window.toggleLikeColor(color, null, 'tryon'); } finally { $('like').disabled = false; showLike(); }
};
document.addEventListener('phea:likes', () => (family === 'liked' ? refreshList() : showLike()));
document.addEventListener('phea:salon', () => refreshList());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('result').hidden) closeResult(); });
addEventListener('resize', () => openTab(tab));
// let go of the camera when the page is out of sight, and pick it up again after
let resume = false;
document.addEventListener('visibilitychange', () => {
    if (document.hidden && running) { resume = true; stopCamera(); }
    else if (!document.hidden && resume) { resume = false; startCamera(); }
});
addEventListener('pagehide', stopCamera);

for (const [id, name, dot] of FAMILIES) {
    const b = document.createElement('button');
    if (dot) { const i = document.createElement('i'); i.style.background = dot; b.append(i); }
    b.append(name);
    b.setAttribute('aria-pressed', String(id === family));
    b.onclick = () => {
        const before = family;
        family = id;
        buildList();
        if (!list.length) {
            family = before;
            buildList();
            window.showToast?.(id === 'liked' ? 'Colors you like will show up here.' : 'Your salon has no colors in this family.');
            return;
        }
        for (const other of $('families').children) other.setAttribute('aria-pressed', String(other === b));
        refreshList();
    };
    $('families').append(b);
}

try {
    const data = await (await fetch('colors.json')).json();
    const order = FAMILIES.map(([id]) => id);
    colors = data.colors.map((c) => ({ ...c, family: familyOf(c.hexcode), light: hsl(c.hexcode).l }))
        .sort((a, b) => order.indexOf(a.family) - order.indexOf(b.family) || b.light - a.light);
    const asked = new URLSearchParams(location.search).get('color');
    buildList();
    color = colors.find((c) => c.polish_id === asked) || list.find((c) => c.name === 'Pink Lemonade') || list[0];
    showLook();
    openTab('color');
} catch (error) {
    console.error('Colors:', error);
    $('look-name').textContent = 'Colors didn’t load';
    $('look-detail').textContent = 'Check your connection and reload the page.';
}
