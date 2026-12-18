# <Identifier>: <short title>

<One-paragraph summary:
what the vulnerability is,
what went wrong in the mesh,
and the practical consequence for consumers.>

## The record

| | |
|---|---|
| **Identifiers** | <CVE, GHSA, other aliases> |
| **Affected** | <precise coordinates, e.g. a PURL> |
| **Severity** | <CVSS> |
| **Disclosed** | <date> |
| **Source issue / discussion** | <link> |

## Timeline

| Date | Database | Event |
|---|---|---|
| <date> | <db> | <what happened, with a permalink to the record state> |

## State per database

| Database | State | What is wrong |
|---|---|---|
| [<db>](../databases/<page>.md) | <what the record says> | <the defect, or "nothing"> |

## The record's journey

```mermaid
flowchart LR
    A["<db>: <state>"] -- "<hop>" --> B["<db>: <state>"]
```

<Annotate where degradation happened and why.>

## The story

<!--
The home page tells the first listed case study that has a story, step by step.
State only what this page already states and cites.
Bold marks a state that this step changed.
If the record is not told step by step,
replace everything in this section with the line "Not told step by step."
-->

**<headline: what a reader should remember>**

<One or two sentences, with the period covered.>

| | |
|---|---|
| **<fact>** | <value> |

### Step 1: <heading>

<What happened, in about 60 words.>

### Step 2: <heading>

<What happened, in about 60 words.>

### The record at each step

<!-- A state is Present, Empty, Wrong, Sidelined or Not documented, optionally followed by ": <value>". -->

| Step | Date | Database | Title | Package coordinates | CPE | CVSS | Version ranges |
|---|---|---|---|---|---|---|---|
| 1 | <date> | <db> | <state> | <state> | <state> | <state> | <state> |
| 2 | <date> | <db> | <state> | <state> | <state> | <state> | <state> |

### Opposite mistakes

| Mistake | Statement | Figure |
|---|---|---|
| Over-reports | <sentence> | <figure> |
| Misses | <sentence> | <figure, at most 8 characters> |

## Lessons

- <what this case demonstrates about the mesh>

## Sources

- <permalinked record states, issues, discussions>
