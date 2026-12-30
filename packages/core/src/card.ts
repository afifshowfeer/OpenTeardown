/** A working view as the site offers it at an address of its own, `<model>/<path>/`. */
export interface ViewPage {
  /** The view it opens (WorkingView.id). */
  view: string
  /** The end of its address: small letters, figures and hyphens. */
  path: string
  /** Its name in a list or a link. */
  name: string
  /** The page's title: what somebody who does not know the site would look for. */
  title: string
}

/**
 * What the site knows of a model before it loads the pack: enough for the arrow that leads to it, its address and its pages'
 * titles. Every visit loads the cards of all models, so a card is plain data (the pack's card.json) and stays small.
 */
export interface ModelCard {
  id: string
  /** Shown on the arrow that leads to it, and before the data has loaded. */
  name: string
  kind: string
  /** What it is in a few words, as they stand in a title: "a compact crossover". */
  what: string
  summary: string
  /** A page for each working view, in the toolbar's order. */
  pages: ViewPage[]
}
