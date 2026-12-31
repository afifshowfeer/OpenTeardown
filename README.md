# OpenTeardown

Interactive 3D teardowns: take machines apart and watch them work.

Open a model, click any part to see what it is and what it does, pull the whole thing apart, then switch to a
**working view** and run it: drive the car through its gears, push a wheel up into its arch, press the brake and
watch the fluid move. Cars come first; bikes, electronics and other machines are meant to follow, and anyone can add one.

The first model is the **Aster A1**, a fictional compact crossover with nine working views: drive and gearbox, steering,
suspension, brakes, wipers, lights, AC and heater, engine cooling, and a test drive. See [its README](models/vehicles/aster-a1/README.md).

## Run it

Needs Node.js 22 or later.

```
npm install
npm run dev        # http://localhost:5173
npm test           # every package's and model's tests
npm run build      # the static website, in apps/explorer/dist
npm run check      # opens the built website in Chrome or Edge and tries it: the pages, both drives, a lost connection
```

`npm run check -- explorer` leaves out the test drives, which need a graphics chip. The checks are in
`apps/explorer/checks`; how to run one of them is at the top of `run.mjs`.

### Install as an app

The built site is a Progressive Web App: a manifest (`apps/explorer/public/manifest.webmanifest`, icons in
`public/icons/`) and a service worker (`apps/explorer/serviceWorker.js`, written into `dist/sw.js` by `pwa.ts` with
the build's file list). The first visit stores what the site needs to open (about 3 MB to download), then, once the
page has been open for a while, the truck and the sounds (about 2 MB more). The test drive's island is stored as it is
used: it is about 50 MB in all, a first drive waits for 18 MB, and the full-size textures follow while you drive. What is
stored works offline, and an update downloads only the files that changed; the build prints the sizes. An **Install app** button appears in the
header where the browser offers installing (Chrome, Edge, Android). On iPhone and iPad it shows how to do it from
Safari's Share menu (Add to Home Screen). When a version newer than the page has downloaded, an **Update** button
reloads into it.

Browsers only allow this over HTTPS (or on `localhost`): try it with `npm run build` then `npm run preview`. The dev
server does not register the worker.

### Addresses, search engines and link previews

Every model has an address of its own, and so has each of its working views:

| Address | What it opens |
|---|---|
| `/titan/` | The Titan |
| `/titan/driveline/` | Its Driveline view |
| `/titan/?part=gearbox` | Its gearbox, picked, with its description and figures |
| `/titan/test-drive/?place=yard` | The test drive, at the yard |

The address follows what is open, and **Share** in a part's information sends a link to that part. Addresses from before
(`/?model=titan`, `/?testdrive=yard`) go on working.

For each of these pages the build (`apps/explorer/pages.ts`) writes an HTML file with its own title, description,
canonical address, link-preview tags, structured data (schema.org) and a few hundred words from the model's parts data,
and lists it in `sitemap.xml`. Search engines and readers without JavaScript see those words, and React replaces them when
the app starts; **About** in the header shows them again (`apps/explorer/src/About.tsx`). The start page's own are in `apps/explorer/index.html`. What a model brings for its pages, share pictures
included, is in [docs/ADDING_A_MODEL.md](docs/ADDING_A_MODEL.md); the start page's picture is `public/og-image.jpg`
(1200×630, made from `blender/previews/car_exploded.png`).

After a release `.github/workflows/indexnow.yml` tells Bing and others which pages changed (`scripts/indexnow.mjs`); the key is the
`.txt` file in `apps/explorer/public`. Google does not take part: it reads the sitemap.

If the site moves to another address, update it in `apps/explorer/src/address.ts` (`SITE`), `apps/explorer/index.html` and
`apps/explorer/public/robots.txt`.

## How it is organised

One repository, in three parts: the explorer everything shares, the models, and the website.

```
packages/core/        @openteardown/core: the explorer (3D view, picking, explode, parts list, specifications,
                      drawing style) and the plugin interface for working views. Knows nothing about cars.
models/<kind>/<id>/   One model pack each: its parts data, its glTF model, the script that builds the model,
                      and its working views. models/vehicles/aster-a1 is the first.
apps/explorer/        The website: the explorer, with an arrow from model to model, for every pack in src/models.ts.
docs/                 How to add a model, and how the pieces fit.
```

A model pack is a folder with a `card.json` (its name, summary and addresses, which every visit loads) and an `index.ts` that
exports a `ModelPack`, loaded when somebody wants the model:

```ts
export const myRadio: ModelPack = {
  id: card.id, name: card.name, kind: card.kind, summary: card.summary,   // import card from './card.json'
  noun: 'radio',    // what the page calls it: "any part of the radio"
  dataUrl,          // import dataUrl from './data.json?url'
  modelUrl,         // import modelUrl from './model.glb?url'
  views: [],        // working views: optional, a model works without any
}
```

With just those, `data.json` and `model.glb` a model already gets the parts list, specifications, picking, exploding, the
drawing style and a page of its own. Working views are where it comes alive; each one is a store, a rig that moves the
model, controls and a side panel. See **[docs/ADDING_A_MODEL.md](docs/ADDING_A_MODEL.md)**.

## Status

A working proof of concept. Tested in desktop Edge, and in its phone and touch emulation; not yet on a real phone. The car's figures are
illustrative, not for repair use.

## Licence

Code: [MIT](LICENSE). Models, data and documentation in `models/`: [CC BY 4.0](models/LICENSE).
