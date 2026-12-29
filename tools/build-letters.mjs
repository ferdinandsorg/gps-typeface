// Builds map-geojson/data/letters.json from all GPX files in gpx/.
//
//   node tools/build-letters.mjs
//
// File names:  gpx/typeface-<letter>.gpx            one line
//              gpx/typeface-<letter>_<part>.gpx     several lines (outline, punze …)
//              gpx/typeface-<name>_….gpx            special characters, see NAMES
//
// Umlauts only have files for their dots, the letter below is added from A, O and U.
//
// Format: { "a": [part, part, …] }, each part is a flat list
//         [lng, lat, dLng, dLat, dLng, dLat, …] in 1/100000 degrees (≈ 1 m).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const PRECISION = 1e5;
// file names that differ from the character (some characters are not allowed in file names)
const NAMES = {
    '-': '–', AE: 'ä', OE: 'ö', UE: 'ü', SZ: 'ß', exclamation: '!', question: '?',
    colon: ':', semicolon: ';', ellipsis: '…', apostrophe: "'", quotes: '"', 'parenthesis-left': '(', 'parenthesis-right': ')',
    slash: '/', ampersand: '&', plus: '+', equal: '=', asterisk: '*', hash: '#', percent: '%', euro: '€', dollar: '$', pound: '£', at: '@', degree: '°', 'bracket-left': '[', 'bracket-right': ']',
};
const UMLAUTS = { ä: 'a', ö: 'o', ü: 'u' };

const letters = {};
const files = readdirSync(new URL('gpx/', root)).filter((f) => f.endsWith('.gpx')).sort();

for (const file of files) {
    const [, name] = file.match(/^typeface-(.+?)(?:_[^_]+)?\.gpx$/) ?? [];
    if (!name) throw new Error(`Unexpected file name: ${file}`);
    const letter = NAMES[name] ?? name.toLowerCase();

    const gpx = readFileSync(new URL(`gpx/${encodeURIComponent(file)}`, root), 'utf8');
    const part = [];
    let x = 0, y = 0;
    for (const [tag] of gpx.matchAll(/<(?:trkpt|rtept)\s[^>]*>/g)) {
        const lng = Math.round(tag.match(/lon="([^"]+)"/)[1] * PRECISION);
        const lat = Math.round(tag.match(/lat="([^"]+)"/)[1] * PRECISION);
        if (part.length && lng === x && lat === y) continue; // skip duplicate points
        part.push(lng - x, lat - y);
        x = lng;
        y = lat;
    }
    if (part.length < 4) throw new Error(`No track found in ${file}`);
    (letters[letter] ??= []).push(part);
}

for (const [umlaut, letter] of Object.entries(UMLAUTS)) {
    if (letters[umlaut]) letters[umlaut] = [...letters[letter], ...letters[umlaut]];
}

const json = JSON.stringify(letters).replaceAll(']],', ']],\n');
writeFileSync(new URL('map-geojson/data/letters.json', root), json + '\n');
console.log(`${Object.keys(letters).length} letters (${Object.keys(letters).join(' ')}), ${(json.length / 1024).toFixed(1)} KB`);
