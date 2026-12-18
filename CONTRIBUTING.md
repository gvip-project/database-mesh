# Contributing

This is a documentation repository:
Markdown files with Mermaid diagrams, rendered directly by GitHub.
The Markdown is the only thing you edit.
A [website](https://boschglobal.github.io/gvip-database-mesh/) is generated from it,
so there is no second data file to keep in step
(see [How your change reaches the site](#how-your-change-reaches-the-site)).

## Adding a database page

1. Copy [databases/TEMPLATE.md](databases/TEMPLATE.md) to `databases/<kebab-case-name>.md`.
2. Fill in every section.
   If a section genuinely does not apply,
   say so explicitly rather than deleting it,
   so pages stay comparable.
3. Add the database to the index table in [databases/README.md](databases/README.md)
   and to the master graph in the top-level [README.md](README.md).
4. Update the "Ingests from" / "Feeds into" sections of the neighboring database pages,
   and their local mesh diagrams.

## Adding a case study

1. Copy [case-studies/TEMPLATE.md](case-studies/TEMPLATE.md) to
   `case-studies/<identifier-short-slug>.md`
   (for example `cve-2026-50628-cxf.md`).
2. Cite primary sources:
   permalinks to specific commits in record mirrors
   (for example `CVEProject/cvelistV5`, `fkie-cad/nvd-json-data-feeds`,
   `github/advisory-database`)
   are strongly preferred over live URLs,
   because live records change.
3. Fill in "The story":
   a headline in bold, a lead, one to four facts,
   at least two numbered steps of about 60 words each,
   the record at each step, and optionally the two opposite mistakes.
   - In the table of the record at each step,
     each cell is `Present`, `Empty`, `Wrong`, `Sidelined` or `Not documented`,
     optionally followed by `: <value>`.
   - Bold the state word when that step changed the field, as in `**Wrong**: <value>`.
     A `Not documented` cell is never bold.
   - Fill a cell only from what the page states and cites;
     everything else reads `Not documented`.
   - Every step needs a Timeline row with the same date and database.
     Where several rows share a date and database,
     give each one its own step, in the same order, or merge the rows.
   - The figure of the "Misses" row has at most 8 characters.
   - Write the headline, fact names, headings, column names, state words,
     step numbers, dates and figures as plain text, bold or italics:
     no strike-through, links or footnotes.
     The same holds for the database names and the date
     in "State per database", where a link to the database page is fine.
   - Use links instead of footnotes in the story, and Markdown instead of HTML.
     Comments are fine.
   - A record that is not told step by step says just that:
     "Not told step by step."
4. Add the case study to the index in [case-studies/README.md](case-studies/README.md)
   and link it from the "Known data-quality issues" section
   of each database page it involves.
   The first study listed there that has a story is told on the site's home page.

## Conventions

- Diagrams are Mermaid, kept inline in the Markdown.
  In flow diagrams, an arrow `A --> B` always means *data flows from A into B*;
  label edges with what is transferred, added, or lost.
  Use a dashed arrow (`A -.-> B`) for flows that are partial or unreliable in practice.
- Use [semantic line breaks](https://sembr.org) in Markdown prose:
  one sentence per line,
  with additional breaks at clause boundaries in long sentences.
- Use permalinked sources (commit-pinned URLs)
  for any claim about the historical state of a record.
- Dates are written in ISO format (`2026-06-15`) or spelled out (`June 15, 2026`),
  never ambiguous numeric forms.

## How your change reaches the site

The site is rebuilt from the Markdown whenever `main` changes.

| You edit | The site shows |
|---|---|
| Master graph in `README.md` | The databases and zones of the mesh map, and flows. A new `subgraph` adds a zone. |
| Database tables in `README.md` and `databases/README.md` | The names of a database, and the comparison table |
| "Ingests from" and "Feeds into" | Flows and their field effects; indirect influence |
| "Local mesh" | Flows, field effects, and the diagram on the database page |
| "Enrichment performed" | Shown as written, on the flows that arrive at that database |
| The other sections of a database page | Shown as written on its page |
| A case study | Its own page; the journey diagram marks the flows it went through. The first listed study with a story is told on the home page: headline, facts, steps, the record at each step, the states per database and the opposite mistakes |
| The first numbered list under "Adding a database page" | The closing band of the home page |

### Wording a flow so that it is recognised

The site follows seven fields through each flow:
title, package coordinates, CPE, CVSS, version ranges, exploitation status, and review.
It reads them only from edge labels and from the bullets of "Ingests from" and "Feeds into",
and it never guesses.

- Name the database **before the colon** of a bullet, as a link to its page.
  Links after the colon are only mentions.
- A bullet whose text starts with "indirectly" is shown as indirect influence, not as a flow.
- Name the field and say what happens to it:
  `title dropped`, `without package coordinates`, `CPEs are mirrored`,
  `CVSS added`, `title corrupted`, `reviewed only`.
- A field with no such word counts as carried
  in an edge label or in the opening words of a bullet,
  and is otherwise only "mentioned".
- It only counts as carried if the words around it are plain list wording,
  such as `and`, `aggregated`, `records` or the name of a database.
  Any other word might say what happens to the field,
  so `title mangled` or `partial CPEs` reads as "mentioned".
  This also covers words later in the same sentence or label (`CPE: none`).
- A negation the rules cannot read (`CPEs are not carried`, `all fields except CPEs`)
  also reads as "mentioned".
  Say what happens with a cue word instead: `CPEs dropped`.
- A line without an arrow head (`---`) is not a flow, and an edge has to join two boxes, not a `subgraph`.
- In a journey diagram, name each box after its database, as in `"NVD: <state>"`.
  `OK`, `DEGRADED`, `DILUTED` or `MISSING`, at the start of a line or after the name, colours the box,
  and is the database's status on the home page when its boxes give exactly one.

The full list of field words and cue words is on the site's Contribute page,
generated from [the rules themselves](site/src/lib/effects.ts).

### A worked example

Say you add a database called "Example DB" that receives records from the NVD.

1. Create `databases/example.md` from the template.
2. Add a row for it, linking to the page, to the tables in `README.md` and `databases/README.md`.
3. Add it to the master graph in `README.md`,
   inside the `subgraph` it belongs to, under the same name as in the tables:

   ```text
   EXAMPLE["Example DB"]
   NVD -- "CPEs;<br/>title dropped" --> EXAMPLE
   ```

4. Add a bullet to "Feeds into" in `databases/nvd.md`:

   ```text
   - [Example DB](example.md): CPEs are mirrored, and the title is dropped.
   ```

5. Add the matching bullet to "Ingests from" in the new page,
   and draw the edge in the "Local mesh" of both pages.

The new database appears on the map,
and the flow from the NVD reads "CPE: Carried" and "Title: Dropped".

### Preview and check

You need Node.js 22.23.4 or newer.

```sh
cd site
npm ci
npm run dev     # preview at the address it prints; reloads when the Markdown changes
npm run check   # validate the Markdown
```

`npm run check` prints problems and then a table of flows by field,
which shows what your wording produced.

- An `error` stops the site from being built:
  a missing section or diagram, a story that cannot be read,
  a broken link or heading anchor, or a page that is not listed.
- A `warning` is a disagreement between pages,
  for example a flow that only one end describes.
  It does not stop the build, but please fix the ones your change introduces.

A pull request runs the same check and marks the lines concerned.

