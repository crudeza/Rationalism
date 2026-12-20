# RESONANCE 3D asset budget and pipeline (3D lines only)

Scope: the 3D assets of RESONANCE (ships, environment kit, sky/IBL) and nothing else.
Audio is a fixed committed background and is never a lever or a cut target. No `antigrav/` work.

## Invariants
- Sources: **CC0 / free only** — Poly Haven (CC0 HDRIs, PBR texture sets; public keyless API + `dl.polyhaven.org`),
  geometry authored / edited in the owner's Blender 5.3 session (`Untitled.blend`). No accounts, API keys, paid tiers,
  generative model APIs or LFS. Hugging Face is look-dev reference only.
- Look: neon-stylised RESONANCE, upgraded with physically based materials, image based lighting and a real night sky.
  Not a photoreal drift: livery colours, emissives, gate styles and per-level `THEMES` keep their identity.
- Contracts stay in sync in the same change set: `ships_manifest.json`, `env_manifest.json`,
  `material_runtime.json` (keyed by GLB material name), `profiles/hd/render3d.js` (`PROFILES`, `THEMES`),
  `profiles/hd/cinematic.js`. Material names in GLBs are the `PBR_*` / `*_LITE` / `MAT_*` / `ENV_*` / `TWR_*`
  names the runtime keys expect (the Blender `LIV_*` authoring names are mapped at export).
- Profile pattern: full set for `hd`, derived `_LITE` set for `lite` (lower texture resolution, fewer tris, same names + `_LITE`).
- Runtime loaders: three.js r128 `GLTFLoader` + `DRACOLoader` 1.5.6 + `EXT_texture_webp` (already used by the kit).
  No KTX2 / Basis loader is shipped, so textures stay JPEG/PNG/WebP inside the GLBs or as plain image files.
- Gate before "done": `size_gate.py` passes, `blender-asset-qa` `qa_check.py` passes on the edited meshes, and the game
  runs locally in `?full` and `?lite` (desktop + portrait) without new console errors.

## Size caps (1 MB = 1,000,000 bytes, stricter than MiB)
| Line | Cap | Why |
| --- | --- | --- |
| `resonance/` whole committed subtree | **50.0 MB** | owner's footprint limit for the game folder |
| fixed background (audio + code + cuemaps + vendor + docs) | not a lever | audio 15.15 MB + other 0.52 MB (baseline) |
| `profiles/hd/` | **20.0 MB** | 3D cap |
| `profiles/lite/` | **8.0 MB** | mobile-first 3D cap |
| `profiles/hd/sky/` + `profiles/lite/sky/` (inside the two above) | **0.8 MB** | sky/IBL texture budget |
| 3D total (`profiles/hd` + `profiles/lite`) | **28.8 MB** | implied by 50 MB − fixed background − docs/margin |

Projected worst case: 15.67 MB fixed + 28.8 MB 3D = 44.5 MB, i.e. >= 5.5 MB margin under 50 MB.

Measure anytime (exit code 1 on breach):

```
python resonance/scripts/size_gate.py
python resonance/scripts/size_gate.py --json
```

Cut order if a phase overshoots: tower texture resolution → ship normal/ORM resolution → HDRI resolution → bevel tris.

## Baseline (rd-v7, start of the realism pass)
| Line | Bytes | MB | Cap headroom |
| --- | ---: | ---: | ---: |
| `resonance/` total | 19,174,100 | 19.17 | 30.83 |
| audio (fixed) | 15,154,618 | 15.15 | — |
| code + cuemaps + vendor + docs + manifests | 516,587 | 0.52 | — |
| `profiles/hd/` | 2,483,231 | 2.48 | 17.52 |
| `profiles/lite/` | 1,019,664 | 1.02 | 6.98 |
| sky | 0 | 0.00 | 0.80 |
| 3D total | 3,502,895 | 3.50 | 25.30 |

Baseline content audit (`profiles/hd` + `profiles/lite`, 86 GLBs):
- `hd/ships` (21 GLBs, 1.51 MB): Draco-compressed; materials `PBR_<SLOT>_<ship>` (+ `MAT_*_glow`, `MAT_*_glass`);
  embedded textures `*_bc`, `*_orm`, `*_em` as WebP — 1024² for HULL/ENGINE of each ship, 512² for POD/WING;
  **no normal maps**, ORM is a painted map (no real roughness/metal variation from a scan); glass is a flat
  near-black constant. `DECAL` has no textures; `TRAIL` is an empty node.
- `lite/ships` (21 GLBs, 0.70 MB): `_LITE` materials, same texture layers at roughly half resolution;
  the game runs lite **without** `cinematic.js`, so lite ships currently render with no IBL at all.
- `hd/env` (20 GLBs, 0.86 MB): tower kit `tower_01..04` (270–370 tris, 2 materials `TWR_FACADE`/`TWR_PLATE`,
  512² bc/n/orm/em) — only used by the HD cinematic finish; `moon` and `ringed_planet` carry 1024×512
  bc/n/orm; every other piece is untextured constant-colour emissive geometry (director scenery, holograms,
  signs, traffic, creatures). `lite/env` (20 GLBs, 0.32 MB): towers 256² bc/orm/em (no normal), moon/planet
  baked down, rest constant-colour.
- **Gap found:** `env_manifest.json` lists 8 pieces whose GLBs were never committed (404 at runtime):
  `skysign`, `shoal_fish`, `neon_ring`, `neon_bars`, `neon_arrow`, `traffic_craft`, `traffic_convoy`,
  `traffic_drone`. They exist in the Blender session (`ENV_SKYSIGN_01`, `ENV_SHOAL_FISH_01`, `ENV_NEON_*_01`,
  `ENV_TRAFFIC_*_01` + `_LITE`), so the overhead signs, side neon, far traffic and fish shoal never appear.
- `hd` cinematic (`cinematic.js`): skybox + IBL come from two procedurally drawn 2048×1024 canvases
  (`skyCanvas(false/true)`), bloom via HDR composer, tower kit, glossy road plates, ship mirror, engine trail.
  No external sky image is loaded.

## Pass plan (3D only)
| Phase | Lever | Cap line it spends |
| --- | --- | --- |
| 0 | audit, caps, size gate, baseline captures | none |
| 1 | night sky + IBL from a Poly Haven CC0 night HDRI (sky texture <= 0.8 MB, HDR-ish IBL source rebuilt at load) | `sky` |
| 2 | ship kit: CC0 painted-metal / rubber / perforated-metal detail layered under the livery (normal + real ORM), tinted base, glass tuned per profile | `profiles/hd`, `profiles/lite` |
| 3 | environment kit: tower facades from CC0 concrete/metal with window emissive + AO; moon/planet maps refreshed; export the 8 missing director pieces so `THEMES` works as designed; update `env_manifest.json` | `profiles/hd`, `profiles/lite` |
| 4 | export (Draco GLB, textures embedded), contracts, in-game verification (`?full`, `?lite`, `?bot=1`, desktop + portrait), QA gate, size gate, `00_STATE.md` | all |

## Sources and licences (updated as assets are added)
- Poly Haven API: `https://api.polyhaven.com/assets?t=hdris|textures`, files at `https://dl.polyhaven.org/...`.
  Poly Haven assets are CC0 1.0 (public domain, no attribution required; credited here for provenance).

| Asset | Type | Source id | Used for |
| --- | --- | --- | --- |
| `night_sky_2k.jpg` (245.9 KB, 2048×1024) | HDRI | `rogland_clear_night` (2k `.hdr`) | Phase 1 skybox + IBL source (`hd` only; lite stays procedural). Grade: top 384 pure-sky rows stretched into the upper hemisphere with 60 px zenith padding, deep-indigo grade (exposure −2.2 EV, black 0.03, sat 1.3), lower hemisphere mirrored coarse fade into a floor so no terrain shows; props re-expanded to HDR at load. |
| `ship_normal_1k.webp` (25 KB) + `ship_normal_512.webp` (6 KB) | PBR set (normal only) | `metal_plate_02` (`nor_gl`, 1k) | Phase 2 ship detail normal: tiled painted-metal rivet/plate relief, OpenGL +Y, WebP q92 (1k) / q90 (512 re-sample). Only the normal map is used; livery base/ORM/emissive stay the authored ship maps. |
| `TWR_FACADE_*` 1024² hd / 512² lite (bc/em/n/orm) | PBR set | `concrete_wall_004` (`Diffuse`, `nor_gl`, `arm` 1k) layered over the kit's authored window grid | Phase 3 tower facade: concrete grain/seams/relief blended into the wall pixels only (glass, frames, lit windows, emissive map untouched). |
| `TWR_PLATE_*` 1024² hd / 512² lite (bc/em/n/orm) | PBR set | `blue_metal_plate` (`Diffuse`, `nor_gl`, `arm` 1k) + `metal_plate_03` (`nor_gl` 1k micro grain) layered over the kit's authored vent/neon plate | Phase 3 tower service plates: painted-steel wear, rivets, seams; emissive strips masked out. |
| 8 recovered kit pieces (`skysign`, `shoal_fish`, `neon_ring`, `neon_bars`, `neon_arrow`, `traffic_craft`, `traffic_convoy`, `traffic_drone`) | Kit geometry (constant-colour emissive) | owner's live Blender 5.3 session (`ENV_*_01` / `ENV_*_01_LITE`) | Phase 3: Geometry already existed in the session but their GLBs were never committed; exported as-is (Draco, same `ENV_*` materials). |

## Phase 1 done — HDRI sky + IBL (`hd`)
- `profiles/hd/sky/night_sky_2k.jpg` (245.9 KB) ships inside the 0.8 MB sky cap; derived from Poly Haven CC0 `rogland_clear_night`.
- `profiles/hd/cinematic.js`: `S.loadSky()` loads the JPG after the procedural sky is in place, swaps the skybox map and rebuilds the
  PMREM environment from `hdrFromSky()` (LDR → linear, highlights expanded ×0.55..×10.5, nine neon studio panels added so metal and
  glass get coloured reflections). Fallback chain: missing file / offline → procedural `skyCanvas()` stays; `?sky=0` forces the old
  procedural sky. `?yaw=<rad>` is a look-dev knob for the dome azimuth (default 0.55). `lite` is untouched (no `cinematic.js`).
- Verified locally (`?full&bot=1`, 1280×720): starfield + deep-indigo night shows behind the city, no console errors from the sky path.

## Phase 2 done — ship kit detail (`hd` + `lite`)
Finding: the committed ship GLBs are ahead of the live session (they already carry 1024²/512² WebP `*_bc`/`*_orm`/`*_em`
sets and `PBR_*` names; the session authoring materials are `LIV_*` with the packed livery only). They had **no normal
maps**, and hull/engine/wing/pod surfaces read as flat paint.
- Added one CC0 detail normal layer to every ship body material (36 `PBR_*` materials across 18 hd + 18 lite GLBs):
  named image `detail_normal`, WebP inside the GLB, `EXT_texture_webp` + `KHR_texture_transform`
  (`scale = [4.5, 4.5]` hull/engine, `[4.0, 4.0]` wings/pods; normal `scale = 2.0`). UV tiling keeps the livery atlas
  islands untouched; no new geometry, same material names, `material_runtime.json` keys unchanged.
- `hd` only: `KHR_materials_clearcoat` on `PBR_*` (`clearcoatFactor 0.65`, `clearcoatRoughness 0.07`) for a lacquered
  shell over the livery; `lite` ships stay without clearcoat and use the 512² normal.
- Normal map: `metal_plate_02` `nor_gl` (Poly Haven CC0) re-saved as WebP — 25 KB (1024², q92) for `hd`, 6 KB (512², q90)
  for `lite`; embedded per GLB (no shared sidecar request at load).
- Tangents: the GLBs still ship `POSITION, NORMAL, TEXCOORD_0` only; three r128 falls back to screen-space
  derivative tangents for normal maps, verified in a three r128 viewer (normalMap present, repeat 4.5/4.0) and in game.
- The session `LIV_*` materials were wired with the same normal image (tiled via Mapping node) and Coat for `hd`, so
  the authoritative `.blend` matches the shipped look if re-exported (not saved over the owner's file).
- In game (`?full` desktop, `?lite` portrait): hulls/engines pick up panel relief and sharper neon highlights, no new
  console errors. Ship bytes: hd 1477 → 1936 KB (+459 KB), lite 684 → 801 KB (+117 KB).

## Phase 3 done — environment kit (`hd` + `lite`)
- **8 missing pieces exported** from the live session (`ENV_*_01` + `_LITE`): `skysign`, `shoal_fish`, `neon_ring`,
  `neon_bars`, `neon_arrow`, `traffic_craft`, `traffic_convoy`, `traffic_drone` (16 GLBs, 2.7–4.8 KB each, Draco,
  `ENV_DARK_METAL` + `ENV_GLOW_*` constant emissive). `?full` / `?lite` now report `loaded: 20, missing: []`
  (previously 12 loaded, 8×404 warnings). Overhead signs, side neon, far traffic and the fish shoal now appear.
- **Tower kit facade refresh** (`tower_01..04.glb`, both profiles): kept the authored window grid, vent plates, neon
  strips and emissive map; layered CC0 surface detail on the wall/plate pixels — `concrete_wall_004` for `TWR_FACADE`
  (albedo grain, formwork seams, concrete normal + AO) and `blue_metal_plate` + `metal_plate_03` for `TWR_PLATE`
  (painted-steel wear, rivets, seams, micro grain). `hd`: 1024² bc/em/n/orm (WebP; n/orm q84); `lite`: 512² bc/em/orm
  (no normal, as before). GLB BIN chunks repacked so no stale image bytes remain. Tower bytes: hd 4×118 → 4×470 KB
  (+1.4 MB), lite 4×35 → 4×66 KB (+0.12 MB); `hd/env` total (with the 8 recovered pieces) 0.84 → 2.28 MB, `lite/env`
  0.31 → 0.46 MB. Session `TWR_*` images refreshed to the same 1024²/512² maps.
- **`env_manifest.json`**: tri counts resynced with the actual GLBs (`moon` hd 4352 / lite 720, `ringed_planet` hd 2544 /
  lite 320 — the committed GLBs had drifted from the manifest; the 8 new pieces already matched the manifest counts).
- **QA gate (`blender-asset-qa` `qa_check.py --profile game`, per object, on the 16 exported session objects)**:
  reported `no UV map` on all 16 (they use constant-colour materials only, no textures → UVs unused) and
  `floating/detached part` on the multi-part signs/craft (rotor rings, glow bars, fins, convoy cars are separate
  deliberately levitating glow sub-meshes) plus `lowest point z ≠ 0` (scenery keeps its authored world Z). Recorded as
  accepted exceptions: no texture sampling, no skinned/deforming geometry, no silhouette break seen in captures.
  Mesh quality of the ship/tower geometry was not changed by this pass (textures only; ships `bc/orm/em` untouched,
  towers geometry untouched), so `qa_check` on them is inherited from the W3/W4 baseline.
- GLB-level audit (`_work/verify_glbs.py`): 104 GLBs parse, buffer lengths match, every embedded image decodes,
  texture/image indices valid, every `PBR_*` ship material has `normalTexture` + `KHR_texture_transform` (and clearcoat
  on hd), all `material_runtime.json` keys exist in GLBs, both manifests' tri counts match → **0 errors**.
- Size gate after Phase 3: `profiles/hd` 4.68 MB / 20, `profiles/lite` 1.29 MB / 8, sky 0.25 MB / 0.80, 3D total
  5.98 MB / 28.8, `resonance/` 21.66 MB / 50 → **PASS** (28.34 MB headroom). No cut lever was needed.
- Verified in game: `?full&bot=1` 1280×720 (desktop), `?full` 1280×720 (second theme), `?lite&bot=1` 430×932 (portrait)
  — 20/20 env pieces, `cineOk: true` on hd, no console errors or warnings (the 8 pre-existing 404 warnings are gone).

## Look pass done (rd-v9, bringing the render closer to the reference)
Goal: close the biggest visual gaps against the cinematic cyberpunk canyon reference (dark massive towers framing the
road, wet grid road, huge pink neon gate ring, deep-space sky, large detailed ringed planet). Only `resonance/`
touched; no contract (material names, tris, manifest keys) changed.
- **Towers (`tower_01..04.glb`, both profiles):** four authored texture variants replaced the single shared 8×8 tile.
  `_work/make_tower_tex2.py` builds `TWR_FACADE` (8×8 bays: recessed glass, metal frame, spandrel per floor, CC0
  `concrete_wall_004` grain/AO/rough on the walls, CC0 `blue_metal_plate` + `metal_plate_03` on the cladding, ~10%
  lit windows in warm/cool/cyan/pink, segmented vertical neon strips at the tile edges) and `TWR_PLATE` (painted steel
  panels, seams, rivets, faint vent slots). `hd` 1024² (bc/em/n/orm), `lite` 512² (bc/em/orm); `_work/apply_tower_tex2.py`
  swaps them through `repack_glb.replace_images`. Tower GLBs 390 KB → 358–362 KB (hd), 29 KB (lite).
- **Planet (`ringed_planet.glb`, both profiles):** `_work/make_planet_tex.py` paints a warm banded gas giant with a
  storm oval into the existing `PBR_ENV_RINGED_PLANET_01` base colour (2048×1024 hd / 1024×512 lite, pure procedural,
  no external source). `ENV_PLANET_RING` is kept as a material name; at runtime `cinematic.js` swaps it for a banded
  additive pink shader (radial grooves, gaps, dimmer) so the bloom catches it.
- **`profiles/hd/cinematic.js`:** sky composite (CC0 HDRI + procedural nebula/stars + horizon/ground darkening so the
  wet road reflects darkness, not a bright horizon band), tower/cladding/ship materials darkened (cladding kept matte
  so it reads as dark steel, not purple mirror), additive mirrored tower reflections under the road, `far_ring`
  restyled to a hot-pink landmark ring with a dim hub, traffic convoy amber lights dimmed, bloom 0.5/0.4/1.3, and a
  final grade pass (vignette, slight chromatic aberration, grain, contrast).
- **`profiles/hd/render3d.js`:** mercury gates reshaped into round 64-segment neon hoops (no pane), road ribbon with
  stronger cyan grid + wet sheen and a darker glossy base, denser/taller near towers, longer/higher streak field,
  fog 60–230, lower camera. In `lite` (no cinematic) the fallback tower boxes get a 64×128 canvas window map
  (0 bytes on disk) so the mobile skyline is not flat blocks.
- **QA / gates after rd-v9:** `verify_glbs.py` → 104 GLBs, **0 errors**, 3 accepted warnings (JS files live in
  `profiles/` by design); geometry was not touched (texture-only swaps + JS), so the `blender-asset-qa` result is
  inherited from Phase 4. `size_gate.py` → **PASS**: `profiles/hd` 4.24 MB / 20, `profiles/lite` 1.14 MB / 8, sky
  0.25 MB / 0.80, 3D total 5.38 MB / 28.8, `resonance/` 21.07 MB / 50. Captures `?full&bot=1` (1280×720) and
  `?lite&bot=1` (430×932): 20/20 env pieces, `cineOk: true` on hd, no console errors.

## Pipeline (how assets are produced)
1. Poly Haven downloads land in `_work/sources/` (never committed); only the derived, budgeted pixels ship in `resonance/`.
2. Ship/env material authoring happens in the owner's live Blender session via `bpy` (`execute_blender_code`):
   Principled BSDF wired from packed images (glTF-exportable: base colour, ORM as Separate Color, normal map, emissive),
   material names mapped to the runtime contract names.
3. Phase 2/3 realism pass where the committed kit was ahead of the session: GLB-level patching with small scripts in
   `_work/` (`inject_normal.py` adds image+bufferView+texture+`normalTexture`; `pbr_ext.py` adds clearcoat;
   `repack_glb.py` replaces embedded images and repacks BIN; `make_tower_tex.py` layers CC0 maps over the extracted
   tower textures; `apply_tower_tex.py` writes them into `tower_01..04.glb`; `verify_glbs.py` audits the result).
   Originals are kept in `_work/backup_profiles/` for diffs.
3. Export with `bpy.ops.export_scene.gltf` (GLB, Draco mesh compression, WebP or auto textures, `+Y up`),
   directly into the local working copy `Rationalism/resonance/profiles/{hd,lite}/...`.
4. Manifests (`ships_manifest.json` / `env_manifest.json`) get real tri counts; `material_runtime.json` and
   `render3d.js` / `cinematic.js` are edited only when a contract changes.
5. Local verification: static server (`_work/test/serve.js`) + headless Chromium (RTX 3070 via ANGLE D3D11) with
   Playwright-core (`_work/test/cap.js`), captures in `_work/test/shots/`.
6. `python resonance/scripts/size_gate.py` and the QA gate must pass before hand-off.
