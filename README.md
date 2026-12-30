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
```

### Install as an app

The built site is a Progressive Web App: a manifest (`apps/explorer/public/manifest.webmanifest`, icons in
`public/icons/`) and a service worker (`apps/explorer/serviceWorker.js`, written into `dist/sw.js` by `pwa.ts` with
the build's file list). The first visit stores what the site needs to open (about 3 MB to download), then, once the
page has been open for a while, the truck and the sounds (about 2 MB more). The test drive's island, about 50 MB in
all and up to 30 MB of it before the first drive, is stored as it is used. What is stored works offline, and an
update downloads only the files that changed; the build prints the sizes. An **Install app** button appears in the
header where the browser offers installing (Chrome, Edge, Android). On iPhone and iPad it shows how to do it from
Safari's Share menu (Add to Home Screen). When a version newer than the page has downloaded, an **Update** button
reloads into it.

Browsers only allow this over HTTPS (or on `localhost`): try it with `npm run build` then `npm run preview`. The dev
server does not register the worker.

### Search engines and link previews

`apps/explorer/index.html` holds the page title, description, canonical address, link-preview tags (Open Graph and
X) and structured data (schema.org `WebApplication`). Inside `#root` it also holds a plain-text description of the
site. Search engines and readers without JavaScript see that text, and React replaces it when the app starts. The
preview image is `public/og-image.jpg` (1200×630, made from `blender/previews/car_exploded.png`).
`public/robots.txt` and `public/sitemap.xml` point crawlers at the site. If the site moves to another address,
update the address in all of these files.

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

A model pack is a folder with an `index.ts` that exports a `ModelPack`:

```ts
export const myRadio: ModelPack = {
  id: 'my-radio', name: 'Valve radio', kind: 'electronics', summary: '…',
  dataUrl,          // import dataUrl from './data.json?url'
  modelUrl,         // import modelUrl from './model.glb?url'
  views: [],        // working views: optional, a model works without any
}
```

With just `data.json` and `model.glb` a model already gets the parts list, specifications, picking, exploding and the
drawing style. Working views are where it comes alive; each one is a store, a rig that moves the model, controls and
a side panel. See **[docs/ADDING_A_MODEL.md](docs/ADDING_A_MODEL.md)**.

## Status

A working proof of concept. Tested in desktop Edge, and in its phone and touch emulation; not yet on a real phone. The car's figures are
illustrative, not for repair use.

## Licence

Code: [MIT](LICENSE). Models, data and documentation in `models/`: [CC BY 4.0](models/LICENSE).
