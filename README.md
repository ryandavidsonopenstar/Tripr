# Tripr

Plan hiking, biking and rafting trips on a 3D map of New Zealand. A static site with no build step: `index.html` plus plain scripts.

## Put it online

1. In Vercel, import this repo. Framework preset "Other", no build command, output directory left as the root.
2. Add a free LINZ Basemaps developer key (request one at https://basemaps.linz.govt.nz) as `linzKey` in `config.js`. Without it the app uses its own terrain map, or each person can paste a key in Settings.
3. For sync between devices, run `supabase/schema.sql` in a Supabase project, then put the project URL and publishable key in `config.js`. In Supabase, set the Site URL under Authentication to the live address.

Everything in `config.js` is public. Never put a secret or service_role key there.

## Files

- `app.js` trip list, editor, drawing, GPX, settings
- `map.js` the map, tile loading, offline saving, fly-through
- `store.js` trips on the device, and sync to Supabase
- `ideas.js` trip ideas; tramping lines come from LINZ Topo50 tracks, rides follow mapped tracks and roads, rivers are traced from the terrain
- `dem/` elevation tiles (Terrarium encoding; blue 128 marks lakes), zoom 4 to 11, from an 80 m grid
- `rivers.json` rivers traced from the elevation model
- `sw.js` keeps the app available offline. Change `V` when vendor files change.

Run locally: `python3 -m http.server`, then open http://localhost:8000.

## Data

Elevation derived from LINZ Topo50 contours via github.com/JohnLeber/NZDEM-HGT-30, CC BY 4.0. Topo50 and aerial tiles, and the track lines in `ideas.js`, from LINZ Basemaps, CC BY 4.0. Lakes from OpenStreetMap contributors (ODbL). Map engine: MapLibre GL JS (BSD-3-Clause).

Not for navigation.
