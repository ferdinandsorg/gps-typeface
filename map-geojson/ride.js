// Graphic of the about dialog. It has two views that blend into each other:
// - satellites: a dot rides the real GPS route of a letter, satellites above the horizon
//   (black) track it, those below (red) do not
// - flat: the letter seen from above, as a glyph with its font metrics or on a map of thin street lines
import { FONT_LINES, getBounds, pointAt, toCapital } from './tracks.js';

const RIDE = 7000; // ms per letter
const PAUSE = 1400;
const BLEND = 800; // ms from one view to the other
const BLUE = '#1414d2';
const RED = '#e01414';
const GREEN = '#0a7d1e';
const TAU = Math.PI * 2;
const PITCH = 1.1;
const LEGEND = 90; // px at the bottom that belong to the legend

const CAP_MIDDLE = 700;
// seen from above the lines of the font fill the graphic, see also .graphic canvas in style.css
const [ASCENDER, DESCENDER] = [1950, -350];
const ABOVE = 22; // px for the label above the ascender
const BELOW = 18; // px below the descender, for the attribution of the map

// orbits: tilt, rotation around the vertical axis, phases of the satellites
const ORBIT_RADIUS = 1.55;
const ORBITS = [
    [1.05, 0.2, [0, 0.27, 0.55, 0.8]],
    [1.05, 2.3, [0.1, 0.38, 0.6, 0.9]],
    [1.05, 4.4, [0.05, 0.3, 0.68]],
];

const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

function orbitPoint([tilt, turn], angle) {
    const x = Math.cos(angle) * ORBIT_RADIUS;
    const y = Math.sin(angle) * Math.cos(tilt) * ORBIT_RADIUS;
    const z = Math.sin(angle) * Math.sin(tilt) * ORBIT_RADIUS;
    return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), z];
}

// map coordinates → ground plane from -1 to 1
function toGround(parts) {
    const [[west, south], [east, north]] = getBounds(parts);
    const shrink = Math.cos(south * Math.PI / 180);
    const scale = 1.9 / Math.max((east - west) * shrink, north - south);
    const project = ([lng, lat]) => [(lng - (west + east) / 2) * shrink * scale, (lat - (south + north) / 2) * scale, 0];
    return { project, height: (north - south) * scale };
}

// part of the line a–b inside of the area from -limit to limit, undefined if there is none
function clip([x1, y1], [x2, y2], limit) {
    let start = 0, end = 1;
    for (const [from, delta] of [[x1, x2 - x1], [y1, y2 - y1]]) {
        if (delta === 0) {
            if (Math.abs(from) > limit) return undefined;
            continue;
        }
        const [t1, t2] = [(-limit - from) / delta, (limit - from) / delta];
        start = Math.max(start, Math.min(t1, t2));
        end = Math.min(end, Math.max(t1, t2));
    }
    if (start >= end) return undefined;
    return [start, end].map((t) => [mix(x1, x2, t), mix(y1, y2, t), 0]);
}

// letters: Map of all letters, metrics: { letter: [lowest, highest] } in font units,
// next: returns the letter that follows a letter, onLegend and onLetter are called on changes
export function startRide(canvas, { letters, metrics, letter, next, onLegend, onLetter, isStatic }) {
    const ctx = canvas.getContext('2d');
    let mode = 'satellites'; // or 'glyph' or 'map'
    let autoplay = true; // go on to the next letter after each ride
    let flat = 0; // 0 satellites … 1 seen from above
    let onMap = 0; // 0 glyph … 1 map
    let streets, scene, request, width, height, unit, legendKey, lastFrame;
    let elapsed = 0; // time of the ride, stands still in the flat view
    let isVisible = true, isDirty = true;

    function loadLetter() {
        const parts = letters.get(letter);
        const { project, height: groundHeight } = toGround(parts);
        scene = {
            name: toCapital(letter),
            parts,
            project,
            groundHeight,
            ground: parts.map((part) => part.coordinates.map(project)),
            total: parts.reduce((sum, part) => sum + part.length, 0),
        };
        elapsed = 0;
        isDirty = true;
        onLetter(letter);
    }

    // only the streets around the letter, prepared when they are needed for the first time
    function getStreets(limit) {
        scene.streets ??= Object.fromEntries(Object.entries(streets).map(([name, lines]) => [name, lines.flatMap((line) => {
            const points = line.map(scene.project);
            const pieces = [];
            for (let i = 1; i < points.length; i++) {
                const piece = clip(points[i - 1], points[i], limit);
                if (piece) pieces.push(piece);
            }
            return pieces;
        })]));
        return scene.streets;
    }

    function resize() {
        const ratio = Math.min(devicePixelRatio, 2);
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        if (!width) return; // hidden on this screen size
        unit = Math.min(width, height - LEGEND) / 3.3;
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        scene.streets = undefined;
        isDirty = true;
        if (isStatic) draw(0);
    }

    function draw(time) {
        if (!width) return;
        const f = ease(flat), m = ease(onMap);
        const yaw = Math.sin(time / 5000) * 0.3 * (1 - f);
        const pitch = mix(PITCH, Math.PI / 2, f);
        const [cosYaw, sinYaw, cosPitch, sinPitch] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];

        // from above the letter has the size and position it has in the font
        const fontUnit = Math.min((height - ABOVE - BELOW) / (ASCENDER - DESCENDER), width / 2350);
        const flatMiddle = height - BELOW - (CAP_MIDDLE - DESCENDER) * fontUnit;
        const [low, high] = metrics[letter];
        const glyphScale = (high - low) * fontUnit / scene.groundHeight;
        const scale = mix(unit, glyphScale, f);
        const middle = [width / 2, mix((height - LEGEND) / 2, flatMiddle, f)];
        const flatShift = ((low + high) / 2 - CAP_MIDDLE) * fontUnit;
        const shift = f * flatShift;

        const project = ([x, y, z]) => {
            const rx = x * cosYaw - y * sinYaw;
            const ry = x * sinYaw + y * cosYaw;
            const zoom = scale * 6 / (6 + ry * cosPitch - z * sinPitch);
            return [middle[0] + rx * zoom, middle[1] - shift - (ry * sinPitch + z * cosPitch) * zoom];
        };
        // draws several lines at once
        const stroke = (lines, color, lineWidth = 1) => {
            ctx.beginPath();
            for (const points of lines) {
                points.forEach((point, i) => ctx[i ? 'lineTo' : 'moveTo'](...project(point)));
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
        };
        const dot = (point, color, radius) => {
            ctx.beginPath();
            ctx.arc(...project(point), radius, 0, TAU);
            ctx.fillStyle = color;
            ctx.fill();
        };
        // everything inside is drawn with this opacity, or left out if it is invisible
        const layer = (opacity, content) => {
            if (opacity < 0.01) return;
            ctx.globalAlpha = opacity;
            content(opacity);
            ctx.globalAlpha = 1;
        };

        ctx.clearRect(0, 0, width, height);
        ctx.lineJoin = 'round';

        layer(0.35 * (1 - f) * (1 - m), () => {
            const lines = [];
            for (let i = -5; i <= 5; i++) {
                lines.push([[i / 5, -1, 0], [i / 5, 1, 0]], [[-1, i / 5, 0], [1, i / 5, 0]]);
            }
            stroke(lines, '#000');
        });

        if (streets && m * f > 0) {
            const { minor, major } = getStreets((Math.max(width / 2, flatMiddle, height - flatMiddle) + Math.abs(flatShift)) / glyphScale);
            layer(0.3 * m * f, () => stroke(minor, '#000', 0.6));
            layer(0.45 * m * f, () => stroke(major, '#000', 1.3));
        }

        layer(f, () => {
            ctx.strokeStyle = ctx.fillStyle = '#000';
            ctx.lineWidth = 1;
            ctx.font = '13px Archivo';
            for (const [name, value] of FONT_LINES) {
                const y = Math.round(middle[1] - (value - CAP_MIDDLE) * fontUnit) + 0.5;
                ctx.setLineDash([2, 3]);
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.lineTo(width, y);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.textAlign = 'left';
                ctx.fillText(name, 2, y - 5);
                ctx.textAlign = 'right';
                ctx.fillText(value, width - 2, y - 5);
            }
        });

        // letter from above: filled as a glyph, only the route on the map
        layer(f * (1 - m), () => {
            ctx.beginPath();
            for (const points of scene.ground) {
                points.forEach((point, i) => ctx[i ? 'lineTo' : 'moveTo'](...project(point)));
                ctx.closePath();
            }
            ctx.fillStyle = '#000';
            ctx.fill('evenodd');
        });
        layer(f * m, () => stroke(scene.ground, '#000', 3));

        const satellites = ORBITS.flatMap((orbit) => orbit[2].map((phase) => orbitPoint(orbit, phase * TAU + time / 6000)));
        const visible = satellites.filter((satellite) => satellite[2] > 0.05);
        const progress = isStatic ? 0.6 : Math.min(1, elapsed / RIDE);
        layer(1 - f, () => {
            stroke(ORBITS.map((orbit) => Array.from({ length: 65 }, (_, i) => orbitPoint(orbit, i / 64 * TAU))), BLUE);

            // planned route in blue, already cycled in black
            stroke(scene.ground, BLUE);
            const { lines, position } = ridden(progress);
            stroke(lines, '#000', 3.5);

            ctx.setLineDash([7, 5]);
            stroke(visible.map((satellite) => [satellite, position]), GREEN);
            ctx.setLineDash([]);
            for (const satellite of satellites) dot(satellite, visible.includes(satellite) ? '#000' : RED, 3.5);
            dot(position, '#000', 7);
        });

        // only touch the page when a value has changed
        const values = {
            letter: scene.name,
            satellites: visible.length,
            distance: `${(progress * scene.total).toFixed(1)} km`,
        };
        const key = Object.values(values).join();
        if (key !== legendKey) onLegend(values);
        legendKey = key;
    }

    // lines up to the given progress (0–1) and the position at their end
    function ridden(progress) {
        const lines = [];
        let left = progress * scene.total;
        let position;
        for (const [i, part] of scene.parts.entries()) {
            const distance = Math.min(left, part.length);
            position = scene.project(pointAt(part, distance));
            lines.push([...scene.ground[i].filter((_, n) => part.distances[n] <= distance), position]);
            left -= distance;
            if (left <= 0) break;
        }
        return { lines, position };
    }

    function frame(now) {
        request = requestAnimationFrame(frame);
        const step = Math.min(100, now - (lastFrame ?? now));
        lastFrame = now;
        if (!isVisible) return;

        const move = (value, target) => (value < target ? Math.min(target, value + step / BLEND) : Math.max(target, value - step / BLEND));
        const before = [flat, onMap].join();
        flat = move(flat, mode === 'satellites' ? 0 : 1);
        onMap = move(onMap, mode === 'map' ? 1 : 0);
        if (flat < 1) {
            if (mode === 'satellites') elapsed += step;
            if (elapsed > RIDE + PAUSE) {
                if (autoplay) letter = next(letter);
                loadLetter();
            }
        } else if (!isDirty && before === [flat, onMap].join()) {
            return; // nothing moves in the flat view
        }
        isDirty = false;
        draw(now);
    }

    loadLetter();
    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    const visibility = new IntersectionObserver(([entry]) => { isVisible = entry.isIntersecting; });
    visibility.observe(canvas);
    resize();
    if (!isStatic) request = requestAnimationFrame(frame);

    return {
        get letter() { return letter; },
        show(newLetter) {
            if (!letters.has(newLetter)) return;
            letter = newLetter;
            loadLetter();
            if (isStatic) draw(0);
        },
        setView(newMode, isAutoplay) {
            mode = newMode;
            autoplay = isAutoplay;
            if (!isStatic) return;
            flat = mode === 'satellites' ? 0 : 1;
            onMap = mode === 'map' ? 1 : 0;
            draw(0);
        },
        setStreets(newStreets) {
            streets = newStreets;
            isDirty = true;
            if (isStatic) draw(0);
        },
        stop() {
            cancelAnimationFrame(request);
            sizes.disconnect();
            visibility.disconnect();
        },
    };
}
