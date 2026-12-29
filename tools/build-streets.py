"""Builds map-geojson/data/streets.json, the thin street lines behind the letters.

    python3 tools/build-streets.py leipzig.json

leipzig.json is the answer of https://overpass-api.de to this query:

    [out:json][timeout:170];
    way["highway"]["access"!~"^(private|no)$"]["area"!="yes"](51.285,12.29,51.375,12.46);
    out body qt; >; out skel qt;

Format: { "major": [line, …], "minor": [line, …] }, each line is a flat list
[lng, lat, dLng, dLat, …] in 1/100000 degrees like in letters.json.
Map data © OpenStreetMap contributors (ODbL).
"""
import json
import math
import sys
from pathlib import Path

TARGET = Path(__file__).resolve().parent.parent / "map-geojson/data/streets.json"
CLASSES = {
    "major": {"primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link"},
    "minor": {"residential", "unclassified", "living_street", "pedestrian", "cycleway", "track", "path"},
}
TOLERANCE = 5  # metres a simplified line may be away from the street
SHORTEST = 40  # metres, shorter pieces are left out
M_LAT = 1.1132
M_LNG = M_LAT * math.cos(math.radians(51.33))


def distance(point, a, b):
    (x, y), (x1, y1), (x2, y2) = point, a, b
    dx, dy = x2 - x1, y2 - y1
    t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot((x - x1 - t * dx), (y - y1 - t * dy))


def simplify(points):
    """Douglas-Peucker"""
    if len(points) < 3:
        return points
    index, far = max(((i, distance(p, points[0], points[-1])) for i, p in enumerate(points[1:-1], 1)),
                     key=lambda item: item[1])
    if far <= TOLERANCE:
        return [points[0], points[-1]]
    return simplify(points[:index + 1])[:-1] + simplify(points[index:])


def join(ways):
    """Connects ways that continue at a shared end, so there are fewer, longer lines."""
    ends = {}
    lines = [list(way) for way in ways if len(way) > 1]
    result = []
    for line in lines:
        while True:
            other = ends.get(line[0]) or ends.get(line[-1])
            if not other or line[0] == line[-1]:
                break
            for node in (other[0], other[-1]):
                ends.pop(node, None)
            result.remove(other)
            if other[0] == line[0]:
                line = other[::-1] + line[1:]
            elif other[-1] == line[0]:
                line = other + line[1:]
            elif other[0] == line[-1]:
                line = line + other[1:]
            else:
                line = line + other[::-1][1:]
        for node in (line[0], line[-1]):
            ends[node] = line
        result.append(line)
    return result


elements = json.loads(Path(sys.argv[1]).read_text("utf8"))["elements"]
nodes = {e["id"]: (e["lon"] * 1e5 * M_LNG, e["lat"] * 1e5 * M_LAT) for e in elements if e["type"] == "node"}
streets = {}
for name, classes in CLASSES.items():
    ways = [e["nodes"] for e in elements if e["type"] == "way" and e["tags"]["highway"] in classes
            and e["tags"].get("footway") != "sidewalk"]
    lines = streets[name] = []
    for way in join(ways):
        points = [nodes[n] for n in way if n in nodes]
        if sum(math.dist(a, b) for a, b in zip(points, points[1:])) < SHORTEST:
            continue
        flat, x, y = [], 0, 0
        for px, py in simplify(points):
            lng, lat = round(px / M_LNG), round(py / M_LAT)
            flat += [lng - x, lat - y]
            x, y = lng, lat
        lines.append(flat)

TARGET.write_text(json.dumps(streets, separators=(",", ":")))
print({name: (len(lines), sum(len(l) // 2 for l in lines)) for name, lines in streets.items()},
      f"{TARGET.stat().st_size / 1024:.0f} KB")
