# The mesh website

A static site generated from the Markdown in this repository.
The Markdown is the only source:
there is no data file to maintain here.
How pages and wording turn into the site is described in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Commands

Run them in `site/`, after `npm ci`.

| Command | Does |
|---|---|
| `npm run dev` | Preview, reloading when the Markdown changes |
| `npm run build` | Write the site to `dist/` |
| `npm run preview` | Serve `dist/` |
| `npm test` | Run the tests |
| `npm run typecheck` | Type-check the code and pages |
| `npm run check` | Validate the Markdown and print the flow-by-field table |
| `npm run check:dist` | Check the built links and pages (after `build`) |
| `npm run test:ui` | Test the built pages in Chromium (after `build`) |

`BASE_PATH` builds the site under a sub-path,
and `SITE_URL` sets its address.
`MESH_ROOT` reads the Markdown from another directory.

`npm run test:ui` needs Chromium once: `npx playwright install chromium`.
It serves `dist/` on port 4317, or on `UI_PORT`,
so set the same `BASE_PATH` as for the build.
Screenshots go to `test-results/screenshots/`;
there are no reference images, so look at them after changing a layout.

## Architecture

`src/lib` turns the Markdown into one model:
`corpus.ts` reads the files,
`mermaid.ts` parses the diagrams with Mermaid's own parser,
`names.ts` decides which database a box or link means,
`effects.ts` reads what happens to each field,
`story.ts` reads the story a case study tells,
and `mesh.ts` puts the flows together and reports problems.
[Astro](https://astro.build) then writes every page at build time,
with the diagrams laid out by ELK and written as SVG,
so the site works without JavaScript.
The scripts in `src/client` only add selection, the field lens, the stream explorer, the case stepper,
and the sideways movement of the home page's journey.
The tests use a frozen copy of the Markdown in `tests/fixtures/corpus`.

## The home page's text

Everything it says about a record comes from one case study:
the first one listed in `case-studies/README.md` that has a story.
Its headline, lead, facts, steps, record states and opposite mistakes come from "The story",
the August rows from "State per database" and the journey diagram,
and the source links from the Timeline.
The closing band shows the steps under "Adding a database page" in `CONTRIBUTING.md`.
The code holds only section titles and labels.
Without any story, the page starts at the mesh.

## Changing the rules

- **A cue word:** add it to `CUES` in `src/lib/effects.ts`,
  with the direction it reads in,
  and a sentence to `tests/effects.test.ts`.
  The Contribute page lists it by itself.
- **A plain word:** a field without a cue counts as carried only between the words in `NEUTRAL_WORDS`.
  Add a word there only if it can never say that a field is lost or changed.
- **A field:** add it to `FieldId` in `src/lib/model.ts` and to `FIELDS` in `src/lib/effects.ts`.
  Every table and the field lens follow.
  Add it to `STATUS_FIELDS` if "only" or "ignored" means that records are filtered.

## One-time setting

A repository administrator has to enable GitHub Pages once:
**Settings → Pages → Build and deployment → Source: GitHub Actions**.
Until then the deployment from `main` fails.
