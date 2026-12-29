// About dialog: glyph overview and the graphic that belongs to it.
// At the top the graphic shows the ride with its satellites. As soon as the overview is reached
// (or a glyph is selected) it turns into the selected glyph, and back again at the top.
import { startRide } from './ride.js';
import { loadStreets, toCapital } from './tracks.js';

const wide = matchMedia('(min-width: 1100px)'); // graphic next to the overview, otherwise above it

function buildGlyphs(container, groups, onSelect) {
    const cells = new Map();
    for (const [title, characters] of groups) {
        const heading = document.createElement('h3');
        heading.textContent = title;
        const grid = document.createElement('div');
        grid.className = 'glyphGrid';
        for (const letter of characters) {
            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'glyph';
            cell.textContent = toCapital(letter);
            cell.addEventListener('click', () => onSelect(letter));
            cells.set(letter, cell);
            grid.append(cell);
        }
        container.append(heading, grid);
    }
    return cells;
}

let cells;
let select; // the cells are only built once, but always call the current function

export function startAbout(dialog, { letters, metrics, groups, letter, next, onSelect, isStatic }) {
    const $ = (selector) => dialog.querySelector(selector);
    const scroller = $('.popupWrapper');
    const figure = $('#figure');
    const overview = $('#glyphs');
    const buttons = figure.querySelectorAll('[data-view]');
    cells ??= buildGlyphs($('.glyphGroups'), groups, (character) => select(character));

    let selected = letter; // the same letter as on the map
    let isOverview = false; // false: introduction, the ride goes through all letters
    let isScrolled = false;

    const graphic = startRide($('#figure canvas'), {
        letters, metrics, letter, next, isStatic,
        onLegend(values) {
            for (const [name, value] of Object.entries(values)) $(`[data-legend="${name}"]`).textContent = value;
        },
        onLetter: () => queueMicrotask(markCell),
    });

    // only a selected glyph is marked, not the letters that pass by in the introduction
    function markCell() {
        for (const [character, cell] of cells) {
            cell.setAttribute('aria-pressed', isOverview && character === graphic.letter);
        }
    }

    function choose(character) {
        selected = character;
        graphic.show(character);
        onSelect(character);
    }

    // mode: 'satellites', 'glyph' or 'map'
    function setMode(mode) {
        graphic.setView(mode, !isOverview);
        figure.dataset.mode = mode;
        for (const button of buttons) button.setAttribute('aria-pressed', button.dataset.view === mode);
        if (mode === 'map') loadStreets().then(graphic.setStreets);
        markCell();
    }

    function setOverview(value) {
        if (value === isOverview) return;
        isOverview = value;
        setMode(value ? 'glyph' : 'satellites');
        graphic.show(selected); // the ride has moved on to other letters, it starts again at the top
    }

    // reacts only when the border is crossed, so a glyph can also be selected at the top
    function onScroll() {
        const border = wide.matches ? 60 : figure.parentElement.offsetTop - 160;
        const value = scroller.scrollTop > border;
        if (value === isScrolled) return;
        isScrolled = value;
        setOverview(value);
    }

    select = (character) => {
        setOverview(true);
        if (figure.dataset.mode === 'satellites') setMode('glyph');
        choose(character);
    };
    for (const button of buttons) {
        button.onclick = () => {
            if (!isOverview) choose(graphic.letter); // keep the letter that is just passing by
            isOverview = true;
            setMode(button.dataset.view);
        };
    }

    // after a key: the selected glyph stays visible and takes over the focus from the last one
    function showByKey(character) {
        choose(character);
        const cell = cells.get(character);
        const focused = document.activeElement;
        if (focused.matches('.glyph')) cell.focus({ preventScroll: true });
        else if (focused.matches('.button, .hit')) focused.blur(); // no focus ring on the last clicked button
        if (!isOverview) return;
        cell.scrollIntoView({ block: 'nearest' });
        overview.classList.add('byKey'); // the cell below the resting cursor should not look selected
    }
    overview.onpointermove = () => overview.classList.remove('byKey');

    // selects the glyph above (-1) or below (1), also across the groups; false if there is none
    function moveRow(direction) {
        if (!isOverview) return false;
        const place = (cell) => {
            const { left, top } = cell.getBoundingClientRect();
            return { left, top };
        };
        const from = place(cells.get(graphic.letter));
        const candidates = [...cells].map(([character, cell]) => {
            const { left, top } = place(cell);
            return { character, x: Math.abs(left - from.left), y: (top - from.top) * direction };
        }).filter(({ y }) => y > 1);
        if (!candidates.length) return false;
        candidates.sort((a, b) => (Math.abs(a.y - b.y) > 1 ? a.y - b.y : a.x - b.x));
        showByKey(candidates[0].character);
        return true;
    }

    scroller.addEventListener('scroll', onScroll, { passive: true });
    setMode('satellites');

    return {
        get letter() { return graphic.letter; },
        show: showByKey,
        moveRow,
        stop() {
            scroller.removeEventListener('scroll', onScroll);
            graphic.stop();
        },
    };
}
