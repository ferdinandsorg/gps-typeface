"""Builds the downloadable font from map-geojson/data/letters.json.

    node tools/build-letters.mjs      (first, if the GPX files changed)
    python3 tools/build-font.py       (needs: pip install fonttools brotli)

Result: map-geojson/download/GPS-T.zip with GPS-T.ttf, OFL.txt and README.txt,
        map-geojson/fonts/gps-t.woff2 for the website

The routes are closed outlines, so every route is one contour of a glyph. All
letters are scaled to the same cap height, lower case shows the capitals.
"""
import io
import json
import math
import zipfile
from pathlib import Path

from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "map-geojson/data/letters.json"
LICENSE = ROOT / "OFL.txt"
TARGET = ROOT / "map-geojson/download/GPS-T.zip"
WEB_FONT = ROOT / "map-geojson/fonts/gps-t.woff2"  # for the glyph overview
METRICS = ROOT / "map-geojson/data/metrics.json"  # lowest and highest point of every character

VERSION = "1.001"
UNITS = 2000
CAP_HEIGHT = 1400
ASCENDER, DESCENDER = 1950, -350  # leaves room for the dots of Ä Ö Ü
SIDE_BEARING = 70
SPACE = 520
FIGURES = "zero one two three four five six seven eight nine".split()
LATITUDE = math.radians(51.33)  # Leipzig: a degree of longitude is shorter here

DASHES = "-–—‐‑‒−_"  # one dash for everything
UMLAUTS = "äöü"  # the letter keeps its size, the dots are placed above

# glyph name, characters, height, distance from the baseline (default: capital and small letter)
SPECIAL = {
    ".": ("period", ".", 270, 0),
    ",": ("comma", ",", 400, -150),
    "–": ("endash", DASHES, 230, 560),
    "!": ("exclam", "!", CAP_HEIGHT, 0),
    "?": ("question", "?", CAP_HEIGHT, 0),
    "q": ("Q", "qQ", 1556, -156),  # the round part stands on the baseline, only the tail goes below
    "ß": ("germandbls", "ßẞ", CAP_HEIGHT, 0),
    "ä": ("Adieresis", "äÄ", CAP_HEIGHT, 0),
    "ö": ("Odieresis", "öÖ", CAP_HEIGHT, 0),
    "ü": ("Udieresis", "üÜ", CAP_HEIGHT, 0),
    **{digit: (name, digit, CAP_HEIGHT, 0) for digit, name in zip(
        "0123456789", FIGURES)},
    ":": ("colon", ":", 970, 0),
    ";": ("semicolon", ";", 1130, -160),
    "…": ("ellipsis", "…", 270, 0),  # three routes of its own
    "'": ("quotesingle", "'", 500, 900),
    '"': ("quotedbl", '"', 500, 900),
    "(": ("parenleft", "(", 1700, -150),
    ")": ("parenright", ")", 1700, -150),
    "[": ("bracketleft", "[", 1700, -150),
    "]": ("bracketright", "]", 1700, -150),
    "/": ("slash", "/", 1700, -150),
    "&": ("ampersand", "&", CAP_HEIGHT, 0),
    "+": ("plus", "+", 800, 300),
    "=": ("equal", "=", 540, 430),
    "*": ("asterisk", "*", 700, 750),
    "#": ("numbersign", "#", CAP_HEIGHT, 0),
    "%": ("percent", "%", CAP_HEIGHT, 0),
    "€": ("Euro", "€", CAP_HEIGHT, 0),
    "$": ("dollar", "$", 1700, -150),
    "£": ("sterling", "£", CAP_HEIGHT, 0),
    "@": ("at", "@", 1700, -150),
    "°": ("degree", "°", 620, 780),
}

# characters made of one or more commas, so they match in a text:
# name, character, repeated glyph, amount, distance from the baseline, turned by 180 degrees
COMPOSED = [
    ("quotesinglbase", "‚", "comma", 1, -150, False),
    ("quotedblbase", "„", "comma", 2, -150, False),
    ("quoteleft", "‘", "comma", 1, 1000, True),
    ("quoteright", "’", "comma", 1, 1000, False),
    ("quotedblleft", "“", "comma", 2, 1000, True),
    ("quotedblright", "”", "comma", 2, 1000, False),
]

# kerning: moves pairs closer until they look as wide as the others
KERNING_SHARE = 0.8    # how much of the difference is corrected
KERNING_LIMIT = 380    # never closer than this
KERNING_MINIMUM = 25   # smaller corrections are left out
BAND = 50              # height of the slices in which distances are measured

README = """GPS–T – Global Positioning System Typeface
A typeface made of the streets of Leipzig, by Ferdinand Sorg.
https://gps-t.ferdinands.org/

Install
  macOS    Open GPS-T.ttf and click "Install".
  Windows  Right-click GPS-T.ttf and choose "Install".

Characters
  A–Z, Ä Ö Ü ß, 0–9
  . , : ; … ! ? – ' " ‚ ‘ ’ „ “ ” ( ) [ ] / & + = * # % ° € $ £ @
  Lower case shows the same letters, all dashes look the same.

License
  Free to use, also commercially, under the SIL Open Font License 1.1.
  See OFL.txt.

Some routes are planned with map data from OpenStreetMap,
© OpenStreetMap contributors, https://www.openstreetmap.org/copyright
"""


def outline(part):
    """[lng, lat, dLng, dLat, …] -> list of points, without the closing point"""
    x = y = 0
    points = []
    for dx, dy in zip(part[::2], part[1::2]):
        x, y = x + dx, y + dy
        points.append((x * math.cos(LATITUDE), y))
    return points[:-1] if points[0] == points[-1] else points


def area(points):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1])) / 2


def clean(points):
    """Removes points that are duplicates or lie on a straight line."""
    result = list(points)
    index = 0
    while index < len(result) and len(result) > 3:
        a, b, c = result[index - 1], result[index], result[(index + 1) % len(result)]
        if (b[0] - a[0]) * (c[1] - b[1]) == (b[1] - a[1]) * (c[0] - b[0]):
            del result[index]
            index = max(index - 1, 0)
        else:
            index += 1
    return result


def contains(contour, point):
    x, y = point
    inside = False
    for (x1, y1), (x2, y2) in zip(contour, contour[1:] + contour[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def draw(parts, height, bottom, is_umlaut=False):
    """Returns the glyph and its advance width."""
    contours = [outline(part) for part in parts]
    # the height counts for the whole character, but without the dots of an umlaut
    measured = max(contours, key=lambda c: abs(area(c))) if is_umlaut else sum(contours, [])
    low = min(y for _, y in measured)
    scale = height / (max(y for _, y in measured) - low)
    left = min(x for contour in contours for x, _ in contour)

    pen = TTGlyphPen(None)
    right = 0
    for contour in contours:
        points = clean([
            (round((x - left) * scale) + SIDE_BEARING, round((y - low) * scale) + bottom)
            for x, y in contour
        ])
        # TrueType: outlines clockwise, counters counter-clockwise
        is_counter = any(contains(other, contour[0]) for other in contours if other is not contour)
        if (area(points) > 0) != is_counter:
            points.reverse()
        right = max(right, *(x for x, _ in points))
        pen.moveTo(points[0])
        for point in points[1:]:
            pen.lineTo(point)
        pen.closePath()
    return pen.glyph(), right + SIDE_BEARING


def repeat(glyph, amount, bottom, is_turned):
    """Returns a row of copies of a glyph and its advance width."""
    points = glyph.getCoordinates(None)[0]
    left, low = min(x for x, _ in points), min(y for _, y in points)
    points = [(x - left, y - low) for x, y in points]
    width, height = max(x for x, _ in points), max(y for _, y in points)
    if is_turned:
        points = [(width - x, height - y) for x, y in points]
    pen = TTGlyphPen(None)
    step = width + 70
    for number in range(amount):
        moved = [(x + SIDE_BEARING + number * step, y + bottom) for x, y in points]
        pen.moveTo(moved[0])
        for point in moved[1:]:
            pen.lineTo(point)
        pen.closePath()
    return pen.glyph(), 2 * SIDE_BEARING + width + (amount - 1) * step


def profile(glyph, advance):
    """Free space left and right of a glyph in every slice: {slice: (left, right)}"""
    coordinates, ends, _ = glyph.getCoordinates(None)
    slices = {}
    start = 0
    for end in ends:
        contour = [tuple(point) for point in coordinates[start:end + 1]]
        start = end + 1
        for (x1, y1), (x2, y2) in zip(contour, contour[1:] + contour[:1]):
            steps = max(1, math.ceil(abs(y2 - y1) / BAND * 2))
            for step in range(steps + 1):
                x, y = x1 + (x2 - x1) * step / steps, y1 + (y2 - y1) * step / steps
                band = math.floor(y / BAND)
                left, right = slices.get(band, (math.inf, math.inf))
                slices[band] = (min(left, x), min(right, advance - x))
    return slices


def kerning(glyphs):
    """Returns {(left glyph, right glyph): correction} for all pairs that look too wide."""
    cap = 450            # wider gaps do not look any wider
    regular, closest = 200, 125
    bands = range(CAP_HEIGHT // BAND)
    profiles = {name: profile(glyph, width) for name, (glyph, width) in glyphs.items()
                if glyph.numberOfContours and name != ".notdef"}
    pairs = {}
    for first, left in profiles.items():
        for second, right in profiles.items():
            if first in FIGURES and second in FIGURES:
                continue
            gaps = [min(cap, left[b][1] + right[b][0]) if b in left and b in right else cap for b in bands]
            space = sum(gaps) / len(gaps) - regular
            # distance that is left where the glyphs come close, also diagonally
            nearest = min((left[a][1] + right[b][0] for a in left for b in range(a - 2, a + 3) if b in right),
                          default=cap)
            value = -round(min(space * KERNING_SHARE, nearest - closest, KERNING_LIMIT))
            if value <= -KERNING_MINIMUM:
                pairs[first, second] = value
    return pairs


def notdef():
    pen = TTGlyphPen(None)
    for box in ([(70, 0), (70, 1400), (770, 1400), (770, 0)],
                [(170, 100), (670, 100), (670, 1300), (170, 1300)]):
        pen.moveTo(box[0])
        for point in box[1:]:
            pen.lineTo(point)
        pen.closePath()
    return pen.glyph(), 840


def build_font():
    glyphs = {".notdef": notdef(), "space": (TTGlyphPen(None).glyph(), SPACE)}
    characters = {ord(" "): "space", 0xA0: "space"}

    composed = [char for _, char, *_ in COMPOSED]
    for letter, parts in sorted(json.loads(SOURCE.read_text("utf8")).items()):
        if letter in composed:
            continue
        if letter in SPECIAL:
            name, used_for, height, bottom = SPECIAL[letter]
        else:
            name, used_for, height, bottom = letter.upper(), letter + letter.upper(), CAP_HEIGHT, 0
        glyphs[name] = draw(parts, height, bottom, letter in UMLAUTS)
        characters.update({ord(char): name for char in used_for})

    for name, char, base, amount, bottom, is_turned in COMPOSED:
        glyphs[name] = repeat(glyphs[base][0], amount, bottom, is_turned)
        characters[ord(char)] = name

    font = FontBuilder(UNITS, isTTF=True)
    font.updateHead(fontRevision=float(VERSION))
    font.setupGlyphOrder(list(glyphs))
    font.setupCharacterMap(characters)
    font.setupGlyf({name: glyph for name, (glyph, _) in glyphs.items()})
    table = font.font["glyf"]
    font.setupHorizontalMetrics({
        name: (width, getattr(table[name], "xMin", 0)) for name, (_, width) in glyphs.items()
    })
    font.setupHorizontalHeader(ascent=ASCENDER, descent=DESCENDER)
    font.setupNameTable({
        "copyright": "Copyright 2021–2026 Ferdinand Sorg (https://gps-t.ferdinands.org/)",
        "familyName": "GPS-T",
        "styleName": "Regular",
        "uniqueFontIdentifier": f"{VERSION};GPST-Regular",
        "fullName": "GPS-T Regular",
        "psName": "GPST-Regular",
        "version": f"Version {VERSION}",
        "designer": "Ferdinand Sorg",
        "description": "A typeface made of the streets of Leipzig",
        "vendorURL": "https://gps-t.ferdinands.org/",
        "licenseDescription": "This Font Software is licensed under the SIL Open Font License, Version 1.1. "
                              "This license is available with a FAQ at: https://openfontlicense.org",
        "licenseInfoURL": "https://openfontlicense.org",
    })
    font.setupOS2(
        version=4,
        sTypoAscender=ASCENDER, sTypoDescender=DESCENDER, sTypoLineGap=0,
        usWinAscent=ASCENDER, usWinDescent=-DESCENDER,
        sCapHeight=CAP_HEIGHT, sxHeight=CAP_HEIGHT,
        fsSelection=0x40 | 0x80,  # regular, use typo metrics
        fsType=0, achVendID="GPST",
    )
    pairs = kerning(glyphs)
    rules = "\n".join(f"    pos {first} {second} {value};" for (first, second), value in pairs.items())
    addOpenTypeFeaturesFromString(
        font.font,
        f"languagesystem DFLT dflt;\nlanguagesystem latn dflt;\nfeature kern {{\n{rules}\n}} kern;",
    )
    font.setupPost(underlinePosition=-200, underlineThickness=100)

    metrics = {}
    for letter in json.loads(SOURCE.read_text("utf8")):
        glyph = table[characters[ord(letter)]]
        metrics[letter] = [glyph.yMin, glyph.yMax]
    METRICS.write_text(json.dumps(metrics, ensure_ascii=False, separators=(",", ":")) + "\n", "utf8")

    file = io.BytesIO()
    font.save(file)
    font.font.flavor = "woff2"
    font.save(WEB_FONT)
    return file.getvalue(), len(characters), len(pairs)


data, count, pairs = build_font()
TARGET.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(TARGET, "w", zipfile.ZIP_DEFLATED) as archive:
    archive.writestr("GPS-T/GPS-T.ttf", data)
    archive.writestr("GPS-T/OFL.txt", LICENSE.read_text("utf8"))
    archive.writestr("GPS-T/README.txt", README)
print(f"{TARGET.relative_to(ROOT)}: {count} characters, {pairs} kerning pairs, {TARGET.stat().st_size / 1024:.0f} KB")
