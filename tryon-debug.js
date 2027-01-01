// Debug view for the try-on. Loaded only by tryon.html?debug=1.
const VIEWS = ['Polish', 'Light', 'Shape', 'Bare'];

export function start({ old, repaint, refind }) {
    const box = document.createElement('section'), text = document.createElement('span'), row = document.createElement('div');
    const viewButton = document.createElement('button'), paintButton = document.createElement('button'), edgeButton = document.createElement('button');
    box.className = 'tryon-debug';
    box.setAttribute('aria-label', 'Debug readings');
    row.append(viewButton, paintButton, edgeButton);
    box.append(text, row);
    document.getElementById('stage').append(box);
    const debug = { view: 0, stats: {}, report };
    let flat = false, times = [], track = 0, paint = 0, shown = 0;
    const label = () => { viewButton.textContent = `View: ${VIEWS[debug.view]}`; paintButton.textContent = `Paint: ${flat ? 'old' : 'new'}`; edgeButton.textContent = `Nails: ${debug.guess ? 'guessed' : 'traced'}`; };
    edgeButton.onclick = () => { debug.guess = !debug.guess; label(); refind(); };
    viewButton.onclick = () => { debug.view = (debug.view + 1) % VIEWS.length; label(); repaint(); };
    paintButton.onclick = () => { flat = !flat; old(flat); times = []; label(); };
    // tap the readings to fold them away from the nails
    text.onclick = () => { row.hidden = !row.hidden; shown = 0; };
    label();
    text.textContent = 'Waiting for the camera';

    function report({ nails, scene, start: began, measured, taking, model, lookTime, video, painter }) {
        painter?.finish(); // wait for the graphics chip, so painting is really counted
        const now = performance.now();
        track += 0.1 * (measured - began - track);
        paint += 0.1 * (now - measured + taking - paint);
        times.push(now);
        while (now - times[0] > 3000) times.shift();
        if (now - shown < 400) return;
        shown = now;
        const fps = times.length > 1 ? ((times.length - 1) * 1000) / (now - times[0]) : 0;
        const from = nails.find((n) => n.from)?.from;
        debug.stats = { model, lookTime, traced: nails.filter((n) => n.traced).length, why: nails.map((n) => n.why).join(), fps, track, paint, nails: nails.filter((n) => n.show > 0.3).length, ...scene, from };
        text.textContent = row.hidden ? `${fps.toFixed(1)} fps` : [
            `${fps.toFixed(1)} fps  ${video.videoWidth}x${video.videoHeight}`,
            `find ${track.toFixed(0)} ms  paint ${paint.toFixed(1)} ms`,
            `nails ${debug.stats.nails}  room ${(scene.exposure * 100).toFixed(0)}%  warm ${(scene.warm * 100).toFixed(0)}`,
            `model ${model}${model === 'on' ? ` ${lookTime.toFixed(0)} ms` : ''}  traced ${nails.filter((n) => n.show > 0.3 && n.traced).length}  finger ${nails.filter((n) => n.show > 0.3 && n.followed).length}`,
            ...[0, 1].filter((k) => nails[k * 5]).map((k) => nails.slice(k * 5, k * 5 + 5).map((n, i) => `${'TIMRL'[i]} ${n.why}${n.cover ? ' in part' : ''}`).join(', ')),
            `edge ${(scene.edge ?? 0).toFixed(1)} px  light ${from ? `${from.x.toFixed(2)}, ${from.y.toFixed(2)}` : 'none'}`
        ].join('\n');
    }
    window.tryonDebug = debug;
    return debug;
}
