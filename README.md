# gps-typeface
 
 A Typeface generated via GPS tracking.
 Try demo here → https://gps-t.ferdinands.org/


## Structure

- `gpx/` – recorded and planned routes, the source of every letter
- `map-geojson/` – the website, uploaded to the server by `.github/workflows/deploy.yml` after every push
- `tools/build-letters.mjs` – turns all GPX files into `map-geojson/data/letters.json`
- `tools/build-font.py` – builds the font and `map-geojson/download/GPS-T.zip` from `letters.json` (needs `pip install fonttools brotli`)
- `tools/build-streets.py` – turns OpenStreetMap data into `map-geojson/data/streets.json`, the thin lines behind the letters on the info page
- `fonts-src/` – original Archivo font files, the website uses a smaller WOFF2 version:

  ```
  python3 -m fontTools.subset fonts-src/Archivo-variable.ttf --unicodes='U+20-7E,U+A0-17F,U+1E9E,U+2010-2026,U+2030,U+2039,U+203A,U+20AC,U+2190-2193' --layout-features='*' --flavor=woff2 --output-file=map-geojson/fonts/archivo.woff2
  ```

## Add a letter

1. Save the route as `gpx/typeface-X.gpx`. Letters with inner shapes get one file per line, e.g. `typeface-Q_outline.gpx` and `typeface-Q_punze.gpx`.
   Special characters have names, e.g. `typeface-question_dot.gpx` (list in `tools/build-letters.mjs`). Umlauts only need files for their dots.
2. Run `node tools/build-letters.mjs`, then `python3 tools/build-font.py`.

## License

The font is licensed under the [SIL Open Font License 1.1](OFL.txt).
Routes with the note "Planned route, not ridden" are based on map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).
