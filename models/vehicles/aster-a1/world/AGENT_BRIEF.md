# Brief for world agents (OpenTeardown task 4, world steps 4-8)

Repo: C:\Users\AFIF\Downloads\openteardown\mod 2\OpenTeardown
World: models/vehicles/aster-a1/world/  (WORLD below)
Read first: WORLD/README.md, models/vehicles/aster-a1/docs/TEST_DRIVE.md sections 3 (all), 4.2, 4.7, 8.4, and
WORLD/wb/zones/__init__.py (the zone hook: shape_ground / build / checks, ctx contents). Also skim wb/layout.py,
wb/roads.py, wb/materials.py (flat, paint, pbr, texture_group), wb/scene.py, wb/surfaces.py, wb/terrain.py.

## Rules (several agents work in this folder at the same time)
- Edit ONLY the files your task names as yours. Never edit build.py, check.py, layout.py, export.py,
  wb/zones/__init__.py, README.md, TEST_DRIVE.md, TRACKER.md, CREDITS.md. If you truly need a change there,
  do not make it: describe it exactly in your final report.
- Do NOT use the Blender MCP (live Blender): it is one shared window. Work headless only:
    B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"; export PYTHONUTF8=1
    "$B" --background --factory-startup --python models/vehicles/aster-a1/world/build.py -- --no-car --zones <yours> --out <YOUR_SCRATCH>/export --blend <YOUR_SCRATCH>/w.blend
    "$B" --background --factory-startup --python models/vehicles/aster-a1/world/check.py -- <yours>
  (run from the repo root; a build takes ~20 s). Never write to WORLD/export or WORLD/world.blend.
  --zones limits which zone modules run; everything else on the island is always built.
- Your scratch dir: C:/Users/AFIF/AppData/Local/Temp/claude/s/385179129965/scratchpad/<your-name>/
- Review your work visually: write a small render script that opens your saved w.blend, adds cameras (one at the
  chase camera's height, ~1.6 m up 6 m behind a car position; plus an overview), renders with EEVEE at ~960x540 to
  PNGs in your scratch dir, and look at them with the Read tool. Iterate until it looks right and believable at
  car scale. Car: 0.31 m wheel radius, 1.53 m track, 2.55 m wheelbase, ~0.15 m ground clearance.
- Files UTF-8. Code style as in wb/ (numpy, make_mesh for speed, short docstrings explaining why). Keep object
  counts sane: build repeated things (cones, posts, signs) as one joined mesh per kind, or instanced, not
  thousands of separate objects.
- Textures: Poly Haven CC0 only, through materials.fetch/pbr (generic user agent already set). Never send personal
  details anywhere. 1k/2k only.
- Physics features: every tyre-scale shape the car must feel (pothole, rock, bump, ramp, cone, wall/box,
  gate...) is returned from build() as a dict: {"kind", "zone", ...geometry in build axes X east Y north Z up}.
  Make each kind's fields enough for a physics engine (e.g. pothole: centre, outline or radii, depth, edge
  steepness; rock: centre, radii, height, rotation; bump: polyline/centre, length, width, height, profile;
  solid: box centre, size, yaw). Design numbers from TEST_DRIVE.md 3.2 must hold; add checks() for them.
- Ground edits (shape_ground) change ctx.ground.grid.height only near your zone, and must not break the existing
  checks (ground 0.25 m under roads, flats level).
- Done = check.py passes for your zones, renders look right, and your final report lists: files you made,
  feature kinds and their fields, anything you need changed in shared files, surface ids you'd like added,
  and the paths of your 2-4 best render PNGs.

## Step 8: joining the world to the game (2026-12-15)

Step 8 builds the game side of the test drive (TEST_DRIVE.md 3.6 step 8 and section 10 phases 1-3) on the real
island, plus the challenges. Read also TEST_DRIVE.md sections 1, 2, 4 (all), 6.4, 8 and 9, and
WORLD/export/world.json (the export's own manifest: axes, files, terrain levels, shading, budget).

Rules on top of those above:
- **Axes.** Simulation and `src/world/*` use the export's build axes: X east, Y north, Z up, metres, sea level Z = 0.
  Drawing converts to glTF as (x, y, z) -> (x, z, -y). The car's own frame is glTF (X left, Y up, Z forward).
- **The shared contract** is `src/world/ground.ts` (`Ground`, `Solid`, `SurfaceGrip`, `flatGround`). Do not change
  it; if it lacks something, say so in your report and work round it locally.
- **Game-side files you may edit** are only the ones your task names. Never edit `src/views.ts`, `index.ts`,
  the existing rigs, stores or UI, `data.json`, `model.glb`, other agents' files, or the docs. `drivetrain.ts`
  only if your task says so, and then only behind a flag that leaves the Drive view and its tests unchanged.
- **Checks.** `npm test` (node --test) and `npm run typecheck` from the repo root. The baseline is 74 tests passing.
  Typecheck errors in another agent's half-written files are not yours: report them, do not fix them.
  Tests that read `world/export/` must skip (not fail) when it is missing, since `export/` is not in git.
- No 3D code in `src/sim/` or `src/world/terrain.ts`: they run under node. Hot paths (height lookups, the physics
  step) must not allocate per call; the physics budget is under 3 ms per 60 Hz frame (TEST_DRIVE 8.4).
- Report: files made, the API you exported (signatures), test names and results, deviations from TEST_DRIVE with
  the reason, and anything you need from shared files.
