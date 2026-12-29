import { FONT_LINES, getBounds, lettersReady, loadMetrics, pointAt, toCapital } from './tracks.js';

// boxes of the bar at the bottom, the last three rotate through several characters
const BOXES = [
    ...[...'abcdefghijklmnopqrstuvwxyz'].map((letter) => [letter]),
    [...'äöüß'],
    [...'0123456789'],
    [...'.,–!?:;…\'"()/&+=*#%°€$£@[]'],
];
const ALPHABET = BOXES.flat();
const START_LETTER = 'a';
const MAPBOX_TOKEN = 'pk.eyJ1IjoiZmVyZGluYW5kc29yZyIsImEiOiI0ODBhMzAzN2IxZTQwZWRmNjE5Mjk0MDUwYzI5MWRlZCJ9.HoD_1Y8j8vO6bPsQqDOZtA';
const MAP_STYLE = 'mapbox://styles/ferdinandsorg/cl84ctid4008214qqirroum55'; // satellite with Archivo
const COLOR = '#AEF553';
const MAX_PARTS = 4; // lines per letter: outline + punzen

const $ = (selector, parent = document) => parent.querySelector(selector);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- interface ---------- */

const letterButtons = new Map();
const arrows = [[$('#arrowPrev'), -1], [$('#arrowNext'), 1]];
const coordinatesLabel = $('#coordinates');
const aboutDialog = $('#about');
let letters = new Map();
let currentLetter = START_LETTER;

function buildLetterOverview() {
    const list = $('#letterOverview');
    for (const characters of BOXES) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button letterButton';
        button.innerHTML = '<span></span>';
        for (const letter of characters) letterButtons.set(letter, button);
        setBoxLetter(button, characters[0]);
        if (characters.length > 1) button.title = characters.map(toCapital).join(' ');
        const item = document.createElement('li');
        item.append(button);
        list.append(item);
    }
}

function setBoxLetter(button, letter) {
    button.dataset.letter = letter;
    button.dataset.label = button.firstChild.textContent = toCapital(letter);
}

// the first click selects the visible character, every further click the next one in the box
function selectBox(button) {
    const box = BOXES.find((characters) => characters.includes(button.dataset.letter));
    const index = box.indexOf(currentLetter);
    selectLetter(index < 0 ? button.dataset.letter : box[(index + 1) % box.length]);
}

const charHtml = (char) => {
    const html = char.replace('"', '&quot;');
    return `<span class="char" data-label="${html}"><span>${html}</span></span>`;
};

// wrap every character, so each one can change its font style on hover
function splitText(element) {
    element.innerHTML = element.textContent.trim().split(/\s+/)
        .map((word) => `<span class="word">${[...word].map(charHtml).join('')}</span>`)
        .join(' ');
}

function buildMarquees() {
    for (const marquee of document.querySelectorAll('.marquee')) {
        const title = '<span class="split">Global Positioning System – Typeface</span><span class="world">🌍</span>';
        marquee.innerHTML = `<div class="track">${title.repeat(4)}</div>`;
    }
    document.querySelectorAll('.split').forEach(splitText);
}

// closest existing character before (-1) or after (1) the given one
function neighbour(direction, from = currentLetter) {
    let index = ALPHABET.indexOf(from);
    for (let i = 0; i < ALPHABET.length; i++) {
        index = (index + direction + ALPHABET.length) % ALPHABET.length;
        if (letters.has(ALPHABET[index])) return ALPHABET[index];
    }
    return from;
}

function markCurrentLetter() {
    const activeButton = letterButtons.get(currentLetter);
    for (const characters of BOXES) {
        const button = letterButtons.get(characters[0]);
        // the other boxes return to their first character
        setBoxLetter(button, button === activeButton ? currentLetter : characters[0]);
        button.classList.toggle('active', button === activeButton);
        button.toggleAttribute('aria-current', button === activeButton);
    }
    for (const [button, direction] of arrows) {
        $('.arrow-letter', button).textContent = toCapital(neighbour(direction));
    }
    $('#toggleMetrics text').textContent = toCapital(currentLetter);
    showIcon(currentLetter);
    // keep the active letter visible in the scrollable list on small screens
    const list = $('#letterOverview');
    const { offsetLeft, offsetWidth } = activeButton;
    list.scrollTo({ left: offsetLeft - (list.clientWidth - offsetWidth) / 2, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
}

// the icon of the tab shows the selected letter, as large as in the overview of the glyphs
async function showIcon(letter) {
    const [loaded, metrics] = await Promise.all([lettersReady, loadMetrics()]);
    if (letter !== currentLetter || !loaded.has(letter)) return;
    const parts = loaded.get(letter);
    const [[west, south], [east, north]] = getBounds(parts);
    const [low, high] = metrics[letter]; // in font units, the capitals reach from 0 to 1400
    const size = 64, padding = 5, space = size - 2 * padding;
    const lngToLat = Math.cos(south * Math.PI / 180);
    const units = (high - low) / (north - south); // font units per degree
    const scale = Math.min(space / 1400, space / (high - low), space / ((east - west) * lngToLat * units));
    // the middle of the capitals is the middle of the icon, higher and lower characters move inside
    const top = Math.min(Math.max(size / 2 - (high - 700) * scale, padding), size - padding - (high - low) * scale);

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = COLOR;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000';
    for (const { coordinates } of parts) {
        coordinates.forEach(([lng, lat], index) => {
            const x = size / 2 + (lng - (west + east) / 2) * lngToLat * units * scale;
            ctx[index ? 'lineTo' : 'moveTo'](x, top + (north - lat) * units * scale);
        });
        ctx.closePath();
    }
    ctx.fill('evenodd');

    $('link[rel="icon"]').href = canvas.toDataURL();
}

async function selectLetter(letter) {
    letters = await lettersReady;
    if (!letters.has(letter)) return;
    setCurrentLetter(letter);
    showOnMap(letter);
}

function setCurrentLetter(letter) {
    currentLetter = letter;
    markCurrentLetter();
    // the address always leads to the selected letter: ?letter=B or ?letter=dash
    if (letter === getLetterFromUrl()) return;
    const url = new URL(location);
    url.searchParams.set('letter', URL_NAMES[letter] ?? toCapital(letter));
    history.replaceState(null, '', url);
}

// browsers show special characters in an address as codes like %E2%80%93, so they get a name
const URL_NAMES = {
    ä: 'AE', ö: 'OE', ü: 'UE', ß: 'SZ',
    '.': 'period', ',': 'comma', '–': 'dash', '!': 'exclamation', '?': 'question', ':': 'colon', ';': 'semicolon',
    '…': 'ellipsis', "'": 'apostrophe', '"': 'quotes', '(': 'parenthesis-left', ')': 'parenthesis-right',
    '/': 'slash', '&': 'ampersand', '+': 'plus', '=': 'equal', '*': 'asterisk', '#': 'hash', '%': 'percent',
    '°': 'degree', '€': 'euro', $: 'dollar', '£': 'pound', '@': 'at', '[': 'bracket-left', ']': 'bracket-right',
};

// without a valid letter in the address it starts with the A
function getLetterFromUrl() {
    const value = new URLSearchParams(location.search).get('letter')?.toLowerCase();
    const letter = Object.keys(URL_NAMES).find((character) => URL_NAMES[character].toLowerCase() === value) ?? value;
    return ALPHABET.includes(letter) ? letter : START_LETTER;
}

function setHash(hash) {
    history.replaceState(null, '', location.pathname + location.search + hash);
}

// every character is clickable like the letters of the logo
function showCoordinates({ lng, lat }) {
    const text = [`${toDms(lat)} ${lat < 0 ? 'S' : 'N'}`, `${toDms(lng)} ${lng < 0 ? 'W' : 'E'}`];
    // the elements stay in place while the numbers change, otherwise a click could miss them
    const pattern = text.join().replace(/[0-9]/g, '0');
    if (coordinatesLabel.dataset.pattern !== pattern) {
        coordinatesLabel.dataset.pattern = pattern;
        coordinatesLabel.innerHTML = `<span class="bracket">${charHtml('[')}</span>${text.map((part) => `<span class="coordinate">${part.split(' ')
            .map((word) => [...word].map(charHtml).join('')).join(' ')}</span>`).join(' ')}<span class="bracket">${charHtml(']')}</span>`;
    }
    const chars = text.join('').replaceAll(' ', '');
    coordinatesLabel.querySelectorAll('.coordinate .char').forEach((element, index) => setChar(element, chars[index]));
}

function setChar(element, char) {
    if (element.dataset.label === char) return;
    element.dataset.label = element.firstChild.textContent = char;
}

function toDms(decimal) {
    const total = Math.floor(Math.abs(decimal) * 3600);
    const pad = (n) => String(n).padStart(2, '0');
    return `${Math.floor(total / 3600)}° ${pad(Math.floor(total / 60) % 60)}' ${pad(total % 60)}"`;
}

/* ---------- dialogs ---------- */

function openDialog(dialog) {
    if (dialog.open) return;
    dialog.showModal();
    $('.popupWrapper', dialog).scrollTop = 0;

    const worlds = dialog.querySelectorAll('.world');
    let frame = 0;
    const timer = setInterval(() => {
        frame = (frame + 1) % 3;
        worlds.forEach((world) => { world.textContent = ['🌍', '🌏', '🌎'][frame]; });
    }, 250);
    dialog.addEventListener('close', () => clearInterval(timer), { once: true });
}

// the address is stored reversed and encoded to hide it from address collectors
function showEmail() {
    const address = [...atob('Z3JvLnNkbmFuaWRyZWZAdC1zcGc=')].reverse().join('');
    for (const link of document.querySelectorAll('.email')) {
        link.textContent = address;
        link.href = `mailto:${address}`;
    }
}

function openLegal(id) {
    showEmail();
    openDialog($(`#${id}`));
}

const GLYPH_GROUPS = [
    ['Letters', [...'abcdefghijklmnopqrstuvwxyz']],
    ['Umlauts & ẞ', [...'äöüß']],
    ['Numbers', [...'0123456789']],
    ['Punctuation & symbols', BOXES.at(-1)],
];
let about; // overview and graphic, only loaded and only running while the about dialog is open

async function openAbout() {
    openDialog(aboutDialog);
    setHash('#info');
    const letterBefore = currentLetter;
    aboutDialog.addEventListener('close', () => {
        about?.stop();
        about = undefined;
        setHash('');
        // the map follows when another letter was selected
        if (currentLetter !== letterBefore) showOnMap(currentLetter);
    }, { once: true });

    const [{ startAbout }, metrics, loaded] = await Promise.all([import('./glyphs.js'), loadMetrics(), lettersReady]);
    if (!aboutDialog.open || about) return;
    letters = loaded;
    about = startAbout(aboutDialog, {
        letters,
        metrics,
        groups: GLYPH_GROUPS,
        letter: currentLetter,
        next: (letter) => neighbour(1, letter),
        onSelect: setCurrentLetter,
        isStatic: reducedMotion.matches,
    });
}

/* ---------- keyboard ---------- */

// there is only one dash and one kind of quotation marks
const KEY_ALIAS = { '-': '–', '—': '–', '_': '–', '„': '"', '“': '"', '”': '"', '‘': "'", '’': "'", '‚': "'" };

function onKeyDown(event) {
    if (document.querySelector('#imprint[open], #privacy[open]')) return;

    // up and down only work in the glyph overview, everywhere else they scroll as usual
    const row = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (row) {
        const hasModifier = event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;
        if (aboutDialog.open && !hasModifier && about?.moveRow(row)) event.preventDefault();
        return;
    }

    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const key = KEY_ALIAS[event.key] ?? event.key.toLowerCase();
    if (!direction && !ALPHABET.includes(key)) return;
    // leave browser shortcuts alone, but Alt and AltGr are needed to type characters like @ and €
    const isTyped = (event.altKey || event.getModifierState('AltGraph')) && !/^([a-z0-9]|Arrow.*)$/i.test(event.key);
    if (event.metaKey || ((event.ctrlKey || event.altKey) && !isTyped)) return;

    event.preventDefault();
    hideKeyboardHint();
    if (event.repeat) return;

    // in the about dialog the keys change the graphic instead of the map
    if (aboutDialog.open) {
        about?.show(direction ? neighbour(direction, about.letter) : key);
        return;
    }
    const letter = direction ? neighbour(direction) : key;
    // the last clicked button would get a focus ring although it is not selected any more
    const focused = document.activeElement;
    if (focused.matches('.letterButton')) letterButtons.get(letter).focus({ preventScroll: true });
    else focused.blur();
    selectLetter(letter);
}

const keyboardHint = $('#keyboardHint');
let hintTimer;

function showKeyboardHint() {
    keyboardHint.textContent = '⌨️ Type a letter or use ← →';
    keyboardHint.classList.add('visible');
    hintTimer = setTimeout(hideKeyboardHint, 7000);
}

function hideKeyboardHint() {
    clearTimeout(hintTimer);
    keyboardHint.classList.remove('visible');
}

/* ---------- map ---------- */

let map, mapReady, rider;
let run = 0; // increases with every selected letter, cancels older animations
let isRiding = false;
let isIntro = true;

function createMap() {
    mapboxgl.accessToken = MAPBOX_TOKEN;
    map = new mapboxgl.Map({
        container: 'map',
        style: MAP_STYLE,
        keyboard: false, // the keys select letters, see onKeyDown
        center: [-15, 35],
        zoom: innerWidth < 700 ? 0.8 : 1.8,
    });
    mapReady = new Promise((resolve) => {
        map.once('style.load', () => {
            addRouteLayers();
            // start with the first complete picture of the globe, but do not wait forever
            map.once('load', resolve);
            // (counted from the first drawn frame, a tab in the background draws nothing)
            map.once('render', () => setTimeout(resolve, 4000));
        });
    });

    const dot = document.createElement('div');
    dot.className = 'rider';
    rider = new mapboxgl.Marker({ element: dot });

    // coordinates follow the cursor or the map center on touch devices
    map.on('mousemove', (event) => { if (!isRiding) showCoordinates(event.lngLat); });
    map.on('move', moveFontLines);
    map.on('moveend', () => { isFlying = false; });
    map.on('touchmove', () => { if (!isRiding) showCoordinates(map.getCenter()); });
}

const layerId = (index) => `route-${index}`;

function addRouteLayers() {
    map.addSource('route', { type: 'geojson', lineMetrics: true, data: toGeoJson([]) });
    for (let i = 0; i < MAX_PARTS; i++) {
        map.addLayer({
            id: layerId(i),
            type: 'line',
            source: 'route',
            filter: ['==', ['get', 'part'], i],
            layout: { 'line-join': 'round', 'line-cap': 'round', visibility: 'none' },
            paint: { 'line-color': COLOR, 'line-width': 10 },
        });
    }
}

function toGeoJson(parts) {
    return {
        type: 'FeatureCollection',
        features: parts.map(({ coordinates }, part) => ({
            type: 'Feature',
            properties: { part },
            geometry: { type: 'LineString', coordinates },
        })),
    };
}

// show a part up to progress (0–1); trimming happens on the GPU, the geometry stays untouched
function setPartProgress(index, progress) {
    map.setLayoutProperty(layerId(index), 'visibility', progress > 0 ? 'visible' : 'none');
    map.setPaintProperty(layerId(index), 'line-trim-offset', progress < 1 ? [progress, 1] : [0, 0]);
}

async function showOnMap(letter) {
    if (!map) return;
    const id = ++run;
    const parts = letters.get(letter);
    const [metrics] = await Promise.all([loadMetrics(), mapReady]);
    if (id !== run) return;

    stopRide();
    for (let i = 0; i < MAX_PARTS; i++) setPartProgress(i, 0);
    map.getSource('route').setData(toGeoJson(parts));

    const flight = isIntro ? 6000 : 1600;
    const rideStart = isIntro ? 4200 : 400; // the line starts while the map is still moving
    isIntro = false;

    setTimeout(() => {
        if (id !== run) return;
        fontLines.classList.add('visible');
        ride(parts, id);
    }, reducedMotion.matches ? 0 : rideStart);
    flyToLetter(parts, metrics[letter], flight);
}

/* Every letter is shown in the size and height it has in the font: the lines of the font stay
   in place on the screen and the map moves below them, so a ° sits at the top and a . at the bottom. */

const FONT_MIDDLE = 800; // between ascender and descender
const FONT_HEIGHT = 2300; // from ascender to descender, fills the space between the bars
const FONT_WIDTH = 2150; // the widest letter is the A
const fontLines = $('#fontLines');
let lineLatitudes = []; // where the font lines are on the map
let isFlying = false;

function buildFontLines() {
    for (const [name, value] of FONT_LINES) {
        const line = document.createElement('div');
        line.innerHTML = `<span>${name}</span><span>${value}</span>`;
        fontLines.append(line);
    }
}

function flyToLetter(parts, [low, high], duration) {
    const [[west, south], [east, north]] = getBounds(parts);
    const top = $('.header').offsetHeight;
    const height = innerHeight - top - $('.letterControl').offsetHeight;
    const pixels = Math.min(height / FONT_HEIGHT, innerWidth / FONT_WIDTH); // per font unit
    const middle = top + height / 2;

    const degrees = (north - south) / (high - low); // latitude per font unit
    const latitude = (value) => south + (value - low) * degrees;
    const center = [(west + east) / 2, latitude(FONT_MIDDLE)];
    // the whole world is 512 px wide at zoom 0, a degree of latitude is longer than one of longitude
    const zoom = Math.log2(pixels / degrees * Math.cos(center[1] * Math.PI / 180) * 360 / 512);

    for (let i = 0; i < MAX_PARTS; i++) {
        map.setPaintProperty(layerId(i), 'line-width', Math.max(5, Math.min(10, pixels * 32)));
    }
    lineLatitudes = FONT_LINES.map(([, value]) => latitude(value));
    placeFontLines(FONT_LINES.map(([, value]) => middle - (value - FONT_MIDDLE) * pixels));

    map.stop();
    isFlying = true; // before the start, without animation the map arrives immediately
    map.flyTo({ center, zoom, bearing: 0, pitch: 0, offset: [0, middle - innerHeight / 2], duration });
}

function placeFontLines(positions) {
    const metrics = $('#toggleMetrics'), about = $('#openAbout');
    const buttonTop = Math.min(metrics.getBoundingClientRect().top, about.getBoundingClientRect().top);
    positions.forEach((y, index) => {
        const line = fontLines.children[index];
        line.style.transform = `translateY(${y}px)`;
        // the labels move aside where the buttons are
        const isBeside = y > buttonTop;
        line.style.paddingLeft = isBeside ? `${metrics.offsetWidth}px` : '';
        line.style.paddingRight = isBeside ? `${about.offsetWidth}px` : '';
    });
}

// when somebody moves the map, the lines stay with the letter
function moveFontLines() {
    if (isFlying || !lineLatitudes.length) return;
    fontLines.classList.toggle('turned', Math.abs(map.getBearing()) > 0.5 || map.getPitch() > 0.5);
    const { lng } = map.getCenter();
    placeFontLines(lineLatitudes.map((lat) => map.project([lng, lat]).y));
}

function ride(parts, id) {
    if (reducedMotion.matches) {
        parts.forEach((_, index) => setPartProgress(index, 1));
        return;
    }

    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const duration = 4000;
    let start, position;
    isRiding = true;
    rider.setLngLat(parts[0].coordinates[0]).addTo(map);

    requestAnimationFrame(function frame(now) {
        if (id !== run) return;
        start ??= now;
        // the map paints one frame later, so the rider waits for the line
        if (position) rider.setLngLat(position);
        const time = Math.min(1, (now - start) / duration);
        let distance = total * (0.5 - Math.cos(time * Math.PI) / 2);

        for (const [index, part] of parts.entries()) {
            if (distance <= 0) break;
            setPartProgress(index, Math.min(1, distance / part.length));
            if (distance <= part.length || index === parts.length - 1) {
                position = pointAt(part, Math.min(distance, part.length));
                const [lng, lat] = position;
                showCoordinates({ lng, lat });
            }
            distance -= part.length;
        }

        if (time < 1) {
            requestAnimationFrame(frame);
        } else {
            parts.forEach((_, index) => setPartProgress(index, 1));
            stopRide();
        }
    });
}

function stopRide() {
    isRiding = false;
    rider.remove();
}

/* ---------- start ---------- */

buildLetterOverview();
buildMarquees();
buildFontLines();

$('#letterOverview').addEventListener('click', (event) => {
    const button = event.target.closest('.letterButton');
    if (button) selectBox(button);
});
$('#logo').addEventListener('click', (event) => {
    const char = event.target.closest('.char');
    if (char) selectLetter(char.dataset.label.toLowerCase());
});
for (const [button, direction] of arrows) {
    button.addEventListener('click', () => selectLetter(neighbour(direction)));
}
document.addEventListener('keydown', onKeyDown);
hintTimer = setTimeout(showKeyboardHint, 1500);
$('#toggleMetrics').addEventListener('click', ({ currentTarget }) => {
    const isHidden = fontLines.classList.toggle('hidden');
    currentTarget.setAttribute('aria-pressed', !isHidden);
    currentTarget.title = isHidden ? 'Show vertical metrics' : 'Hide vertical metrics';
});
$('#openAbout').addEventListener('click', openAbout);
document.querySelectorAll('[data-open]').forEach((button) => {
    button.addEventListener('click', () => openLegal(button.dataset.open));
});
document.querySelectorAll('.closePopup').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog').close());
});

try {
    createMap();
} catch (error) {
    console.error('Map could not be started', error); // e.g. no WebGL, the rest keeps working
    map = undefined;
}
selectLetter(getLetterFromUrl());
if (['#info', '#about'].includes(location.hash)) openAbout();
if (['#imprint', '#privacy'].includes(location.hash)) openLegal(location.hash.slice(1));
