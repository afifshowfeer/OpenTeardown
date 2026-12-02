# Contributing

Thank you for helping. Three kinds of contribution are most useful:

- **A new model.** Follow [docs/ADDING_A_MODEL.md](docs/ADDING_A_MODEL.md). Start without working views; a model
  with good parts data and a clean glTF file is already worth having.
- **A working view** for an existing model (a bike's gears, a radio's tuning circuit).
- **The explorer** itself (`packages/core`): anything that helps every model.

Before opening a pull request, run `npm test` and `npm run build`. Keep each model's code inside its own folder, and
keep the core free of anything specific to one model. Specifications need a `status`; anything marked `verified`
needs a source. Do not copy real manufacturers' drawings, logos or data you do not have the right to share.
