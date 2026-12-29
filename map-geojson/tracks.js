// letters.json is generated from the GPX files, see tools/build-letters.mjs
export const lettersReady = fetch('data/letters.json')
    .then((response) => {
        if (!response.ok) throw new Error(`letters.json: ${response.status}`);
        return response.json();
    })
    .then((data) => new Map(Object.entries(data).map(([letter, parts]) => [letter, parts.map(decodePart)])));

// more data, loaded once when it is needed
const load = (file, convert = (data) => data) => {
    let promise;
    return () => (promise ??= fetch(file).then((response) => response.json()).then(convert));
};

// lines of the font in font units, same values as in tools/build-font.py
export const FONT_LINES = [['Ascender', 1950], ['Cap height', 1400], ['Baseline', 0], ['Descender', -350]];

// lowest and highest point of every character in the font
export const loadMetrics = load('data/metrics.json');

// { major: [line, …], minor: [line, …] }, each line is a list of [lng, lat]
export const loadStreets = load('data/streets.json', (data) => Object.fromEntries(
    Object.entries(data).map(([name, lines]) => [name, lines.map(decodeLine)]),
));

// undo the delta encoding
function decodeLine(flat) {
    const coordinates = [];
    let x = 0, y = 0;
    for (let i = 0; i < flat.length; i += 2) {
        x += flat[i];
        y += flat[i + 1];
        coordinates.push([x / 1e5, y / 1e5]);
    }
    return coordinates;
}

// … and add the length of the way up to each point
function decodePart(flat) {
    const coordinates = decodeLine(flat);
    const distances = [0];
    const kmPerLat = 111.32;
    const kmPerLng = kmPerLat * Math.cos(coordinates[0][1] * Math.PI / 180);
    for (let i = 1; i < coordinates.length; i++) {
        const [a, b] = [coordinates[i - 1], coordinates[i]];
        distances.push(distances[i - 1] + Math.hypot((b[0] - a[0]) * kmPerLng, (b[1] - a[1]) * kmPerLat));
    }
    return { coordinates, distances, length: distances.at(-1) };
}

// position after a given distance (km) on a part
export function pointAt({ coordinates, distances }, distance) {
    let low = 1, high = distances.length - 1;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (distances[middle] < distance) low = middle + 1;
        else high = middle;
    }
    const [a, b] = [coordinates[low - 1], coordinates[low]];
    const t = Math.min(1, (distance - distances[low - 1]) / (distances[low] - distances[low - 1] || 1));
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// JavaScript turns ß into SS instead of the capital ẞ
export const toCapital = (letter) => (letter === 'ß' ? 'ẞ' : letter.toUpperCase());

export function getBounds(parts) {
    const points = parts.flatMap((part) => part.coordinates);
    const lngs = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
}
