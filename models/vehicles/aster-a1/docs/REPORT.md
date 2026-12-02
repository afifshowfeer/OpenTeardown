# Interactive 3D Automotive Technical Explorer: Research Report and Blueprint

Prepared 1 December 2026. Scope agreed: portfolio/learning project, fictional vehicle first, zero budget, Blender driven by scripts.

## How to read the evidence labels

| Label | Meaning |
|---|---|
| **[Opened]** | The page or document itself was read |
| **[Search]** | Seen only in a search summary. Open the link before relying on it |
| **[General]** | Established engineering or web-development knowledge, not re-checked for this report |
| **[Estimate]** | My judgement. Not a measured or published figure |

Nothing here is legal advice.

---

## 1. Feasibility assessment

**Yes, a solo developer can build this, with a narrow first scope.**

| Part of the idea | Feasibility | Limiting factor |
|---|---|---|
| Rotate, zoom, hover, select, explode in a browser | High | Standard web 3D |
| Data-driven spec panels with sources | High | Discipline, not technology |
| Detailed wheel and brake assembly | High | A few days of modelling [Estimate] |
| Engine bay with identifiable parts | Medium | Modelling time |
| Every system of a whole car | Low to medium | Months of modelling and research [Estimate] |
| Dimensionally accurate real production car with internals | Very low | No legal source of geometry found |
| Complete verified specs for a real car | Low | Paid service documentation; some values never published |

The hard parts are **content** (correctly separated geometry and trustworthy data), not rendering. Plan the project as a content pipeline with a viewer attached.

---

## 2. Real versus fictional vehicle

### Approach A: real production vehicle

| # | Resource | What was found |
|---|---|---|
| 1 | Owner manuals | Freely available from several makers (section 4) |
| 2 | Technical specifications | Manuals, brochures and maker websites give headline figures |
| 3 | Parts catalogues | Maruti Suzuki's is publicly browsable with part numbers and MRP [Search]. Others vary |
| 4 | Exploded diagrams | Mostly inside parts catalogues and service manuals; copyrighted |
| 5 | Service manuals | Subscription based (Toyota TIS, VW erWin and similar) [Search] |
| 6 | Detailed 3D models | Third-party marketplace models exist; mostly exterior; accuracy unverified |
| 7 | Public CAD assemblies | Community uploads (GrabCAD) are non-commercial by default [Search] |
| 8 | OEM engineering drawings | Not public. Commercial-vehicle body-builder portals give restricted envelope data (Daimler Truck, Scania) [Search] |
| 9 | Component datasheets | Tyre makers publish size, load and speed data. Battery data is patchier |
| 10 | Licensing | Manuals are all-rights-reserved; car names and badges are trademarks |

**Is an owner's manual enough? No.** Test case, the [Tata Nexon 2026 owner's manual](https://cars.tatamotors.com/content/dam/tml/pv/general/service/owners-manual/nexon/nexon-owners-manual-2026.pdf) **[Opened]** (text extracted and searched):

| Item | Present? | Note (PDF page numbers) |
|---|---|---|
| Engine capacity, torque | Yes | 1199 cc petrol, 1497 cc diesel; 170 and 260 Nm (p294) |
| Power | Partly | Figures present but the extracted table is scrambled; check by eye |
| Tyre sizes, wheel size | Yes | 195/60 R16, 215/60 R16; 6J x16 steel, 6.5J x16 alloy (p295) |
| Recommended tyre pressure | Pointer only | Refers to the vehicle's tyre-pressure sticker (p308) |
| Fuse boxes | Yes | Three locations (p268); the manual says to rely on the box sticker (p270) |
| Brake and suspension type | Yes | Front disc, rear 200 mm drum; McPherson strut (p294) |
| Battery | Partly | System voltage and DIN rating; no CCA or dimensions found (p295) |
| Compression ratio, engine code, offset, PCD, centre bore | Not found | Text search only |
| Reproduction | Forbidden | Copyright notice requires written permission (p4) |

Two lessons: **(a)** values must be transcribed by hand, because automatic extraction mixed up columns; **(b)** a real car needs at least manual + parts catalogue + service documentation, and some fields will stay empty.

### Approach B: fictional vehicle

You author the geometry and the data, so every part is separable, correctly named and free to publish. The cost is that you must model it, and all specifications must be labelled illustrative. Engineering coherence matters: for example the wheel diameter must fit the tyre, the brake disc must fit inside the rim, and bolt count must match the PCD.

### Comparison

| Criterion | Real car | Fictional car |
|---|---|---|
| 3D assets | Exterior only, unverified accuracy | Whatever you build |
| Specifications | Partial, scattered | Complete, but invented |
| Accuracy | High for cited text, poor for geometry | Internally consistent, not real |
| Development time | Long (research dominates) | Shorter (modelling dominates) |
| Licensing | Trademarks, manual copyright | Clean if self-authored |
| Cost | Possible service-manual and model fees | Free |
| Technical complexity | Higher | Lower |
| Detailed exploded views | Hard to make truthful | Straightforward |
| Expansion | Each car is a new research project | Easy to extend; real data can be added later |

**Recommendation: fictional car for the MVP.** Build the data schema so a real vehicle is just another data file with `verification` set accordingly. A sensible second milestone is a "real data" page for one car (spec tables with citations) that does **not** pretend the generic geometry is that car.

---

## 3. Real vehicle candidates (for a later phase)

| Vehicle | Why | Evidence |
|---|---|---|
| **Tata Nexon** | Current official PDF with specs and fuse sections | Manual [Opened] |
| **Maruti Suzuki Swift** | Official manuals page plus a public [genuine parts catalogue](https://www.marutisuzuki.com/genuine-parts/faq) with part numbers | [Search] |
| **Hyundai Creta** | Official [manual PDF](https://www.hyundai.com/content/dam/hyundai/in/en/data/connect-to-service/owners-manual/creta-su2i.pdf) | [Search] |
| **Kia Seltos** | Official [manual page](https://www.kia.com/in/service/service-and-maintenance/owners-manual.html) and web manuals | [Search] |

Start with the Swift or the Nexon. Open the actual documents for the exact model year and variant before committing.

---

## 4. Official manuals and technical documentation

### By manufacturer

| Maker | Owner manuals | Parts / service access |
|---|---|---|
| Tata | [Nexon PDF](https://cars.tatamotors.com/content/dam/tml/pv/general/service/owners-manual/nexon/nexon-owners-manual-2026.pdf), [EV manuals](https://ev.tatamotors.com/support/owner-manual.html) | No public parts catalogue found |
| Maruti Suzuki | [Arena manuals](https://www.marutisuzuki.com/arena/car-manuals) | [Public parts catalogue](https://www.marutisuzuki.com/genuine-parts/faq) |
| Hyundai | [Hyundai India](https://www.hyundai.com/in/en/connect-to-service/hyundai-service/owners-manual) | Not researched |
| Kia | [Kia India](https://www.kia.com/in/service/customer-awareness/owners-manual.html) | Not researched |
| Mahindra | Hosted web manuals, e.g. [Scorpio](https://mvault-cloudfront.mahindra.com/2025/08/26/Owners-Manuals/SCORPIO-mHawk/owners-manual-SCORPIO-mHawk.html) (older models seen) | Not researched |
| Honda | [Honda Cars India brochures and manuals](https://www.hondacarindia.com/brochures) | Not researched |
| Toyota | No India manual page found | [TIS subscription](https://techinfo.snapon.com/TIS/Register.aspx) (North America) |
| Ford | [Online manuals by VIN or model](https://www.ford.com/support/how-tos/owner-resources/vehicle-documents/where-can-i-get-an-owners-manual/) | Not researched |
| Volkswagen | Not researched | erWin subscription, erwin.vw.com |
| BMW, Mercedes-Benz | Not researched | Subscription portals; prices not found. [Daimler Truck CAD guide](https://www.daimlertruck.com.au/siteassets/3d-cad-guide.pdf) (restricted) |

All [Search] except the Nexon PDF. "Not researched" means exactly that, not "unavailable".

### Government and regulatory data

| Source | Content | Limit |
|---|---|---|
| [NHTSA vPIC API](https://vpic.nhtsa.dot.gov/api/) | US VIN decoding, manufacturer-submitted attributes | US market |
| [EEA CO2 monitoring data](https://sdi.eea.europa.eu/catalogue/srv/api/records/b4044b06-2e6b-4f8e-a6e6-66e0e98bb0dd) | Type-approval number, engine capacity and power, mass, CO2 | EU registrations; few fields |
| [ARAI CMVR](https://www.araiindia.com/hi/cmvr/) | India type approval | No public per-vehicle lookup found |

### Which source gives which value

| Information | Primary source | Fallback |
|---|---|---|
| Displacement, power, torque | Maker spec sheet or manual | Type-approval data |
| Compression ratio, engine code | Service manual, maker press kit | Often unpublished |
| Tyre size, wheel size | Manual, vehicle sticker | Tyre maker |
| Tyre pressure | Vehicle sticker, manual | None; do not guess |
| Load and speed index | Tyre maker datasheet | Tyre sidewall |
| Offset, PCD, centre bore | Parts catalogue, service manual | Wheel maker (lower confidence) |
| Fuse ratings and circuits | Manual, fuse box sticker | Service manual |
| Battery Ah, CCA, size | Battery maker datasheet | Manual (often partial) |
| Brake, suspension parts | Parts catalogue, service manual | Manual (type only) |
| Wiring, ECU, sensors | Service manual, wiring diagrams | Usually paid |

### Every displayed value carries

`value`, `unit`, `source`, `reference` (document and page), `status`, and `checkedOn`.

| Status | Meaning |
|---|---|
| `verified` | Read in an official document for this exact variant |
| `secondary` | From a retailer, magazine or aggregator |
| `estimated` | Derived by engineering reasoning |
| `illustrative` | Invented for the fictional car |
| `unavailable` | Shown as **"Not publicly verified"** |

---

## 5. 3D model sources

| Source | Cost | Separated parts? | Publishing in a web viewer | Evidence |
|---|---|---|---|---|
| Self-made in Blender | Free | Exactly as you design | Yes | [General] |
| [Sketchfab](https://sketchfab.com) | Free and paid | Varies | CC0 and CC-BY allow it (credit for BY). Check each model | [Search] |
| [CGTrader](https://www.cgtrader.com/pages/terms-and-conditions) | Mostly paid | Varies | **Not clearly allowed**; terms favour non-extractable formats | Partly [Opened] |
| [TurboSquid](https://turbosquid.com/licensing) | Mostly paid | Varies | Standard licence requires non-extractable formats: **a plain GLB likely breaches it** | [Search]; page refused fetch |
| Free3D | Free and paid | Varies | Per model | Not researched |
| [Superhive](https://superhivemarket.com) (Blender market) | Paid | Some | Check licence; "Royalty Free" does not by itself permit redistribution | Listings [Opened] |
| [GrabCAD](https://help.grabcad.com/article/246-how-can-models-be-used-and-shared) | Free | Often true assemblies | Non-commercial; commercial needs creator's consent | [Search] |
| [OSVehicle Tabby](https://en.wikipedia.org/wiki/OSVehicle_Tabby) | Free | Open EV chassis | Reported CC BY-SA; current download unverified | [Search] |
| Manufacturer CAD | n/a | n/a | No passenger-car assemblies found | [Search] |

### Specific candidates

| Model | Detail | Verdict |
|---|---|---|
| [Generic Sedan Car, MMC Works](https://sketchfab.com/3d-models/generic-sedan-car-58c33766470d46e7b2aed542650494e5) [Opened] | CC BY 4.0, 113.2k triangles, "separated parts", rough interior, tagged NoAI | Best free exterior candidate; parts not named on the listing, so inspect it |
| [Generic Full Sports Car Pack](https://superhivemarket.com/products/generic-full-sports-car-pack) [Opened] | $18.85 on sale, 461k to 2.3M triangles, separate doors/hood, modelled engine | Needs heavy reduction |
| [Car Chassis and Engine, NoneCG](https://superhivemarket.com/products/car-chassis-engine) [Opened] | $64.35, about 340k polygons, engine, suspension, brakes, gearbox | Useful if a budget appears; confirm licence |

**NoAI note:** the sedan's tag bars using it as input to generative AI. If you use it, do the editing yourself; do not feed it to an AI tool.

### Visual model versus CAD assembly

| | Visual mesh (GLB, FBX, OBJ) | CAD assembly (STEP, IGES) |
|---|---|---|
| Geometry | Triangles/quads, surface only | Exact solids and surfaces |
| Internals | Usually absent | Present if modelled |
| Made for | Pictures | Manufacture |
| Web use | Direct | Needs tessellation and heavy cleanup |

A beautiful car model is usually a hollow shell: no hub behind the wheel, no engine under the hood, one mesh for rim and tyre.

### Formats by stage

| Format | Use it for | Notes [General] |
|---|---|---|
| STEP | Receiving CAD parts | Tessellate in FreeCAD (or similar) before Blender |
| IGES | Legacy surface exchange | Prefer STEP |
| `.blend` | Master working file | Keep as source of truth |
| FBX | Moving between DCC tools | Check scale and axes |
| OBJ | Simple static geometry | No hierarchy transforms or animation |
| **GLB / glTF 2.0** | **Delivery to the browser** | Compact, keeps node tree, names, PBR materials |

---

## 6. Model separation and component identification

### Inspect a downloaded model

1. Import it, open the **Outliner**: one object or many?
2. Turn on **Viewport Overlays > Statistics** for counts.
3. Select a part and press `/` (local view) to isolate it.
4. In Edit Mode, press `L` over geometry: this selects one connected island.
5. Check for interior geometry with X-ray (`Alt+Z`).
6. Check scale (`N` panel): the car should be about 4 m long.

### Separate and name

- `P > By Loose Parts` splits disconnected islands.
- `P > By Material` splits by material slot (often tyre versus rim).
- `P > Selection` splits a hand-picked region.
- Name with a stable pattern: `FL_Tyre`, `FL_Rim`, `FL_BrakeDisc`. Front-left is from the driver's seat facing forward.
- Set each part's origin to its natural axis (wheel parts: hub centre).
- Apply rotation and scale (`Ctrl+A`) before export.

### If the model is one giant mesh

| Option | When it works | Effort |
|---|---|---|
| Separate by loose parts or material | Islands or materials already differ | Minutes |
| Select faces by hand and split | Boundaries follow edge loops | Hours per assembly |
| Cut with Knife or Boolean, then cap | Fused surfaces | High; ugly seams |
| **Hide the original region and drop in your own detailed assembly** | Wheels, engine bay | Medium; usually the best result |
| Retopologise | You need clean geometry | Very high |
| Choose another model | Anything worse than the above | Search time |

Splitting never creates what is not there: no internal geometry appears by cutting a shell.

---

## 7. Blender to GLB pipeline

```mermaid
flowchart LR
  A[Script or model in Blender] --> B[Name, parent, set origins]
  B --> C[Optional metadata]
  C --> D[Export GLB]
  D --> E[Optional compression]
  E --> F[Validate names against vehicle.json]
  F --> G[Web app]
```

### Wheel assembly hierarchy

```text
Vehicle
└── FL_WheelAssembly            (empty at hub centre)
    ├── FL_Tyre
    ├── FL_Rim
    ├── FL_WheelBolts
    ├── FL_Hub
    ├── FL_BrakeDisc
    └── FL_BrakeCaliper
```

Rules:
- Parent parts to an **empty** placed at the hub centre, keeping transforms (`Ctrl+P > Object (Keep Transform)`).
- The assembled pose is the exported pose. Explosion offsets live in data, so assembled positions are never lost.
- Logical grouping (data) and physical parenting (Blender) should agree. The caliper is bolted to the knuckle, not the wheel; if you add a suspension assembly, move it there in the data.
- Add custom properties for extra metadata and export them as glTF `extras` [General].
- Blender is Z-up; the glTF exporter converts to Y-up [General]. Author offsets in the **exported** (Y-up) axes.

### Optimisation

| Item | Target for this project [Estimate] |
|---|---|
| Total triangles | Under 500k desktop, 200k mobile |
| Draw calls | Under 150 |
| Textures | 1k to 2k, shared materials |
| Download | Under 10 MB initial |

Use [glTF-Transform](https://github.com/donmccurdy/glTF-Transform) for Meshopt/Draco geometry compression and KTX2 textures. Its `optimize` command can alter the node hierarchy [Search], so after compression, re-run the name check and avoid joining or flattening.

Automation: `blender --background --python blender/build.py` makes the model reproducible. Reference: [Blender glTF exporter manual](https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html).

**Blender MCP:** an official Blender Lab server and the community [MCP for Blender](https://github.com/ahujasid/mcp-for-blender) let an AI drive a live Blender session [Search]. Both run AI-written Python with broad access, and security flaws have been reported in the community one. Headless scripts are preferred here; use MCP only for visual iteration on this project's files.

---

## 8. Exploded-view implementation

### Where to author the animation

| | Baked in Blender | Computed in the browser |
|---|---|---|
| Control | Artist-precise paths, rotations | Data-driven, adjustable |
| Changing it | Re-export | Edit JSON |
| Partial or interrupted playback | Awkward | Natural |
| New vehicle | Re-animate | Add offsets |
| Best for | Complex disassembly sequences | Most part explosions |

**Choose browser-side.** Use Blender animation only for sequences such as unscrewing bolts.

### Computing positions

For each part with assembled local position `p0`, unit direction `d` and distance `s`:

```text
p(t) = p0 + d * s * ease(t),   t in [0, 1]
```

- **Authored (recommended):** direction follows the assembly axis. For a wheel, tyre, rim and bolts move outward along the axle; disc and hub stay near the hub or move inward.
- **Automatic:** `d = normalise(partCentre - assemblyCentre)`. Quick, but parts that share an axis overlap and directions look random.
- Order distances so parts never pass through each other, and respect real removal order: bolts, wheel, caliper, disc, hub.

### Behaviour

```mermaid
stateDiagram-v2
  [*] --> Vehicle
  Vehicle --> Assembly: click wheel
  Assembly --> Exploded: explode
  Exploded --> Part: click part
  Part --> Exploded: back
  Exploded --> Assembly: assemble
  Assembly --> Vehicle: reset
```

Dim the rest by lowering opacity and disabling their picking. Ease with frame-rate-independent damping. Honour `prefers-reduced-motion` by jumping to the end state.

---

## 9. Component identification and interaction

**Raycasting:** a ray is cast from the camera through the pointer; the nearest intersected mesh is the hit. React Three Fiber exposes this as `onPointerOver`, `onPointerOut` and `onClick` ([events docs](https://r3f.docs.pmnd.rs/api/events)). For heavy meshes, drei's `Bvh` speeds up picking.

```text
pointer -> ray -> mesh "FL_Tyre" (or a child of it)
  -> walk up parents until a node name is in meshIndex
  -> componentId "fl_tyre"
  -> component record -> name, specs, sources, references
```

Walking up matters because one Blender object with several materials loads as a group of child meshes.

**Nested selection:** the clickable level depends on where you are.

```text
Nothing focused : click tyre -> selects Front Left Wheel (top assembly)
Wheel focused   : click tyre -> selects Tyre
Tyre selected   : panel shows specification
```

Implementation: take the hit component, then climb `parentId` until reaching a direct child of the currently focused node.

Semantic IDs (`fl_tyre`) are stable application keys. Mesh names (`FL_Tyre`) are asset details mapped in data, so the model can be replaced without touching code.

---

## 10. Data architecture

**JSON files are right for the MVP**: read-only, versioned in git, no server. Move to a database (for example Postgres) when you need editing by several people, search across many vehicles, or user accounts.

```ts
type Status = 'verified' | 'secondary' | 'estimated' | 'illustrative' | 'unavailable'

interface VehicleFile {
  schemaVersion: 1
  vehicle: { id: string; name: string; manufacturer: string; year: number
             modelFile: string; fictional: boolean; notice: string }
  sources: Record<string, { title: string; url?: string; type: string }>
  components: Component[]
}

interface Component {
  id: string                // stable application key
  parentId: string | null
  name: string
  category: string
  meshName?: string         // node name in the GLB
  description: string
  explode?: { direction: [number, number, number]; distance: number }
  specs: Spec[]
  related?: string[]
  documents?: { label: string; url: string; page?: string }[]
  images?: { src: string; alt: string; licence: string }[]
}

interface Spec {
  label: string
  value: string | number | null   // null => "Not publicly verified"
  unit?: string
  sourceId?: string
  reference?: string              // page or section
  status: Status
  checkedOn?: string
}
```

Children are derived from `parentId`, so the hierarchy is stored once. A system that spans assemblies (braking) also lists `includes`: references to parts owned elsewhere, shown in its view without being moved in the tree. A validator should reject duplicate IDs, missing parents, cycles, unknown sources, a `verified` value with no source, and mesh names absent from the GLB.

**Multiple vehicles:** `public/data/<vehicle>.json` + `public/models/<vehicle>.glb`, selected by URL (`?vehicle=...`). The interface reads only the schema. For a relational version: `vehicle`, `component` (self-referencing `parent_id`), `spec`, `source`, `document`.

---

## 11. Frontend and 3D stack

### Three.js or React Three Fiber

| | Three.js directly | React Three Fiber (R3F) |
|---|---|---|
| Scene description | Imperative | Declarative components |
| UI sync (tree, panel, search) | You wire it | Shared React state |
| Picking | Manual Raycaster | Built-in pointer events |
| Helpers | Examples folder | drei (controls, loaders, bounds) |
| Overhead | None | Small; avoid per-frame React state |

**Use R3F**, because most of this product is UI state that the 3D view must mirror.

| Concern | Choice | Version on 1 Dec 2026 (npm) |
|---|---|---|
| Build | [Vite](https://vite.dev) | 8.4.0 |
| UI | [React](https://react.dev) + TypeScript | React 19, TypeScript |
| 3D | [three.js](https://threejs.org/docs/) | 0.187.0 |
| React renderer | [R3F](https://r3f.docs.pmnd.rs) | 9.8.2 |
| Helpers | [drei](https://github.com/pmndrs/drei) | 10.7.9 |
| State | [zustand](https://github.com/pmndrs/zustand) | 5.x |
| Styling | Plain CSS now; Tailwind optional | |
| UI animation | CSS now; Framer Motion (Motion) only if needed | |

### Architecture

```mermaid
flowchart TB
  JSON[(vehicle.json)] --> V[Validator and indexes]
  GLB[(vehicle.glb)] --> Scene
  V --> Store[Selection store: focus, selected, hovered, exploded]
  Store --> Scene[3D viewport]
  Store --> UI[Tree, search, breadcrumb, spec panel]
  Scene -- pointer events --> Store
  UI -- clicks --> Store
```

The viewport and the information interface share only the store. Neither imports the other.

| Requirement | Approach |
|---|---|
| Rendering | One `Canvas`; load GLB with `useGLTF` |
| Camera | `OrbitControls`; animate target and distance to the focused part's bounding box |
| Hover and highlight | Emissive tint on a cloned material (outline postprocessing later) |
| Click | Resolve component, apply nested-selection rule; ignore drags |
| Explode | Damped interpolation in `useFrame` |
| Reset | Clear store; parts return to stored `p0` |
| Other vehicles | Swap data and model files |
| Touch | Tap selects; no hover dependency; pinch zoom; bottom-sheet panel |
| Responsive | Grid on desktop, stacked on narrow screens |
| Performance | `frameloop="demand"` once stable, cap pixel ratio at 2, instance bolts |
| Compression | Meshopt or Draco; KTX2 textures |
| Lazy loading, LOD | Load detailed assemblies on first focus; low-detail shell first |
| Loading | Progress indicator via Suspense |
| No WebGL | Show the component tree and specs without the viewport |

---

## 12. UX design

```text
┌──────────────────────────────────────────────────────────────┐
│ Vehicle name · fictional notice          [Search parts]      │
├────────────┬──────────────────────────────┬──────────────────┤
│ Component  │ Breadcrumb: Car > FL Wheel   │ Specification    │
│ tree       │                              │ panel            │
│            │        3D viewport           │ value · unit     │
│            │                              │ status · source  │
│            │  [Explode] [Reset view]      │ related parts    │
└────────────┴──────────────────────────────┴──────────────────┘
```

Flow: see whole car, hover to identify, click to focus an assembly, explode, hover and click parts, read specs, jump to related parts, breadcrumb or reset to return.

Principles: one primary action per state; labels on hover and selection only; status badges always visible; keyboard access through the tree; never rely on colour alone.

### References to study [Search]

| Example | Learn from it |
|---|---|
| [The Drive on a take-apart 3D Miata](https://www.thedrive.com/news/someone-spent-months-making-a-3d-miata-model-you-can-take-apart-for-free) | Closest in spirit to this project; note it took months |
| [Autoliv Explore 3D case study](https://unity.com/resources/autoliv) | Orbit plus exploded views for components |
| [PartsTech Diagrams](https://partstech.com/resource/blog/how-partstech-diagrams-works-leveraging-the-power-of-visual-aids-for-accurate-parts-ordering) | Numbered callouts tied to a parts list |
| [7zap catalogue](https://7zap.com/en/catalog/cars/) | Hierarchical assembly navigation (third party; do not copy diagrams) |
| [Vectary automotive](https://vectary.com/automotive) | Presentation style |
| [Interactive exploded views (SIGGRAPH 2008)](https://grail.cs.washington.edu/projects/exview3D/exview3D-SIG08.pdf) | How to order and direct explosions |

Configurators teach lighting and camera moves; parts catalogues teach information structure. Combine them.

---

## 13. Roadmap

Durations are for a part-time beginner using AI help [Estimate].

| Phase | Output | Needs | Difficulty | Time |
|---|---|---|---|---|
| 1. Proof of concept | Load, orbit, pick, highlight, basic panel | Node, a model | Low | 1 week |
| 2. Wheel assembly | Separated parts, explode, nested selection | Phase 1, Blender | Medium | 1 to 2 weeks |
| 3. Specifications | Schema, validator, sources, document links | Phase 2 | Medium (research) | 1 to 2 weeks |
| 4. Complete vehicle | Engine bay, suspension, brakes, electrical, interior | Phases 2 and 3 | High | 2 to 6 months |
| 5. Polish | Performance, mobile, accessibility, tests, deploy | Phase 4 subset | Medium | 2 to 4 weeks |

Do Phase 4 one assembly at a time and ship after each: engine bay, then suspension, then the rest.

### Automation

| AI can largely do | Needs your judgement or manual work |
|---|---|
| App scaffolding, interaction code | Judging whether geometry looks right |
| Schema, validators, tests | Verifying every real specification by eye |
| Scripted mechanical parts | Organic body surfaces, interior quality |
| Batch renaming, export scripts | Separating a fused third-party mesh |
| Drafting descriptions | Licence decisions |

---

## 14. Cost estimate

| Item | Free workflow | Paid workflow [Estimate unless noted] |
|---|---|---|
| 3D models | Self-made, CC0/CC-BY | $20 to $100 per listing seen; custom commission several hundred or more |
| Blender | Free (GPL) | Free |
| Documentation | Owner manuals, maker datasheets | Service-manual subscriptions; ALLDATA shop tier seen at $99/month [Search] |
| Asset processing | glTF-Transform, FreeCAD | Same |
| Code libraries | Open source | Same |
| Hosting | [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits) (25 MiB per file) or [Vercel Hobby](https://vercel.com/docs/limits/fair-use-guidelines) (non-commercial only) [Search] | Paid tiers; domain about $10 to $20 a year |
| **Total** | **0** | **Tens to hundreds of dollars** |

**Free to download is not the same as free to use.** Check: may you modify, may you redistribute inside a web app, is commercial use allowed, is credit required, are brands involved.

---

## 15. Risks, limitations and licensing

| Risk | Impact | Mitigation |
|---|---|---|
| Model licence forbids web delivery | Takedown | Only CC0, CC-BY or self-made; keep `ATTRIBUTION.md` |
| Copying manual text or diagrams | Infringement | Link and cite; write your own descriptions; draw your own diagrams |
| Brand names, logos, recognisable design | Trademark or design claims | Brandless fictional car; nominative references only |
| Wrong specification trusted for repair | Safety | Disclaimer; status badges; never fill gaps |
| Variant and market differences | Wrong data | Key data by model year, variant and market |
| Scope explosion | Never ships | One assembly at a time |
| Low visual quality of scripted body | Weak impression | Swap in a better CC-BY exterior; schema is unaffected |
| Slow on phones | Unusable | Budgets in section 7 |
| Sources change | Stale links | Record `checkedOn`; periodic link check |

Facts such as a displacement figure are generally not protected by copyright in the US, but compilations, wording and diagrams can be; India uses an enumerated fair-dealing list that is narrower [Search]. For anything commercial, get legal advice.

---

## 16. Recommended MVP

**In:** fictional car; orbit, hover, select; front-left wheel assembly with six parts; engine bay with a detailed engine, clutch and transmission, suspension and braking views, separate body panels with a whole-car exploded view, a basic interior and a line-drawing style (added after the first wheel build); exploded view; nested selection; breadcrumb, tree, search, reset; spec panel with status and source; no-WebGL fallback.

**Out (for now):** steering gear, wiring, other sensors, airbags and climate control, accounts, database, real-vehicle claims.

**Done when:** a visitor can reach any wheel part in three actions, every value shows its status, and swapping the data and model files changes the vehicle with no code edits.

**Answer to the core question:** you can build a genuinely useful explorer alone, as a well-made teaching tool about how assemblies fit together. A complete, accurate digital twin of a real production car is not a realistic solo goal with public resources.

### Next steps
1. Try the proof of concept in this folder.
2. Judge the wheel assembly's visual quality; decide whether to adopt a CC-BY exterior.
3. Compress the model (it is about 11 MB and 400k triangles uncompressed) and test on a real phone.
4. Transcribe one real car's specs with page references to test the data model against reality.

### Open items not researched
Free3D terms; Tata parts catalogue; Toyota India manuals; Volkswagen, BMW and Mercedes owner manuals; subscription prices for European makers; current Sketchfab terms after its 2026 change of owner.
