import { describe, expect, it } from 'vitest';
import { CUES, extractEffects, FIELDS, foldField, NEUTRAL_WORDS } from '../src/lib/effects.ts';
import type { Effect, Evidence, FieldId, SourceKind, Statement } from '../src/lib/model.ts';

const ref = { file: 'x.md', startLine: 1, endLine: 1 };
const evidence = (kind: SourceKind, text: string): Evidence => ({ kind, text, ref });
const read = (kind: SourceKind, text: string) =>
  [...new Set(extractEffects(evidence(kind, text)).map((s) => `${s.field} ${s.effect}`))].sort();

describe('extractEffects', () => {
  it.each<[SourceKind, string, string[]]>([
    // absent
    ['master', 'CVE conversion: Git ranges only, no package coordinates', ['package absent', 'ranges altered']],
    [
      'ingests',
      "Because the NVD record already lost the CNA's package coordinates and title in the lossy MITRE-to-NVD conversion, the resulting unreviewed stubs start with no software identifiers, no matter how precise the original CVE record was.",
      ['package absent', 'review absent', 'title absent'],
    ],
    [
      'feeds',
      "the auto-import that creates unreviewed advisories pulls from NVD (typically within minutes of NVD publication), not from the CVE List, so the stubs inherit NVD's lack of package coordinates.",
      ['package absent', 'review absent'],
    ],
    // dropped
    [
      'feeds',
      "every CVE is converted to the NVD API format, lossily: the title and the CNA's software identifiers (collectionURL/packageName, packageURL, CNA-provided CPEs) are dropped at ingest.",
      ['cpe dropped', 'package dropped', 'title dropped'],
    ],
    // kept, preceding and following
    [
      'feeds',
      'CVE is converted. Later re-syncs restore the CNA affected data into a pass-through field, and NVD review re-adds product data, but only at CPE granularity.',
      ['cpe altered', 'package kept', 'review mentioned'],
    ],
    ['feeds', 'reviewed advisories are ingested wholesale (they are already in OSV format).', ['review kept']],
    ['ingests', 'The conversion consumes the full CVE record including ADP containers, which is how NVD CPE data enters OSV.', ['cpe kept']],
    ['ingests', 'The converted records contain Git commit ranges on the upstream repository but no package entries', ['package absent', 'ranges kept']],
    ['feeds', 'CPEs and aggregated scores are mirrored.', ['cpe kept', 'cvss kept']],
    // added
    ['ingests', 'CPE-based records, mapped to package coordinates by GitLab analysts.', ['cpe kept', 'package added']],
    ['master', 'CPE applicability (ADP backfill)', ['cpe added']],
    ['master', 'SSVC, KEV, CVSS unless already present (ADP container)', ['cvss added', 'exploitation added']],
    [
      'ingests',
      'but the configurations (CPE) data that scanners match on is authored separately by NVD analysts during review.',
      ['cpe added', 'review mentioned'],
    ],
    // only
    ['master', 'reviewed only', ['review filtered']],
    ['master', 'exploited-in-the-wild subset', ['exploitation filtered']],
    // skip
    ['local-to', 'reviewed only (unreviewed ignored)', ['review filtered']],
    ['ingests', 'reviewed advisories only; unreviewed advisories are deliberately skipped.', ['review filtered']],
    ['feeds', 'reviewed advisories only; GitLab deliberately ignores unreviewed ones.', ['review filtered']],
    // no cue: a label or a bullet's opening fragment states what is transferred
    ['master', 'exploitation status', ['exploitation kept']],
    ['ingests', 'package-level advisories.', ['package kept']],
    ['feeds', 'via importers, as exploitability evidence.', ['exploitation kept']],
    // the database name is not the KEV status
    ['feeds', 'KEV entries are keyed by CVE ID.', []],
    ['feeds', 'US agencies and CISA KEV, vendor advisories', []],
  ])('%s: %s', (kind, text, expected) => {
    expect(read(kind, text)).toEqual(expected);
  });

  // A negation or a loss must never read as the opposite of what the page says.
  it.each<[SourceKind, string, string[]]>([
    ['feeds', 'CPEs are not carried', ['cpe mentioned']],
    ['master', 'title removed', ['title dropped']],
    ['master', 'all fields except CPEs', ['cpe mentioned']],
    ['feeds', 'CVSS scores are not added', ['cvss mentioned']],
    ['feeds', 'It no longer drops CPEs', ['cpe mentioned']],
    ['master', 'CPEs are no longer carried', ['cpe mentioned']],
    ['master', 'without dropping the title', ['title mentioned']],
    ['master', 'no CPE is lost', ['cpe mentioned']],
    ['master', 'no CVSS or CPE is added', ['cpe mentioned', 'cvss mentioned']],
    ['master', 'CPEs kept, title dropped', ['cpe kept', 'title dropped']],
    ['master', "it doesn't keep the title", ['title mentioned']],
    ['master', 'fails to carry CPEs', ['cpe mentioned']],
    ['master', 'non-reviewed advisories', ['review mentioned']],
    ['master', 'removes the title', ['title dropped']],
    ['master', 'omits CPEs', ['cpe dropped']],
    ['master', 'excluding CPEs', ['cpe dropped']],
    ['master', 'loses version ranges', ['ranges dropped']],
    ['master', 'loss of the title', ['title dropped']],
    ['master', 'CPE missing', ['cpe absent']],
    ['master', 'retains the title', ['title kept']],
    ['master', 'dropping the title', ['title dropped']],
    // a cue that governs nothing the rules understand: no positive claim
    ['master', 'removed the title', ['title mentioned']],
    ['master', 'only reviewed advisories', ['review mentioned']],
    ['master', 'the title, and the CPEs are dropped', ['cpe dropped', 'title mentioned']],
    // the absence written into the field's own word
    ['master', 'package-less records', ['package absent']],
    ['master', 'CPE-free records', ['cpe absent']],
  ])('does not turn %s "%s" around', (kind, text, expected) => {
    expect(read(kind, text)).toEqual(expected);
  });

  it.each<[SourceKind, string, string[]]>([
    ['master', 'title altered', ['title altered']],
    ['master', 'title corrupted', ['title altered']],
    ['master', 'title truncated', ['title altered']],
    ['master', 'title overwritten', ['title altered']],
    ['master', 'version ranges changed', ['ranges altered']],
    ['master', 'CVSS scores replaced', ['cvss altered']],
    ['master', 'NVD rewrites the title', ['title altered']],
    ['feeds', 'titles are rewritten', ['title altered']],
    ['master', 'title corrupted, version ranges altered', ['ranges altered', 'title altered']],
    ['master', 'CPEs deleted', ['cpe dropped']],
    ['master', 'CPEs withheld', ['cpe dropped']],
    ['master', 'CPEs unavailable', ['cpe absent']],
    ['master', 'title absent', ['title absent']],
    ['master', 'empty title', ['title absent']],
    ['master', 'title unchanged', ['title kept']],
    // an "either" cue that has had its field does not also take the next one
    ['master', 'CVSS unavailable, CPEs', ['cpe kept', 'cvss absent']],
    ['master', 'CPE: none', ['cpe mentioned']],
  ])('reads the change or loss in %s "%s"', (kind, text, expected) => {
    expect(read(kind, text)).toEqual(expected);
  });

  // A word the rules do not know must never end up as a claim about what happens to a field.
  it.each<[SourceKind, string, string[]]>([
    ['master', 'title frobnicated', ['title mentioned']],
    ['master', 'the importer frobnicates titles', ['title mentioned']],
    ['master', 'frobnicated title', ['title mentioned']],
    ['master', 'title (frobnicated)', ['title mentioned']],
    ['feeds', 'titles get frobnicated', ['title mentioned']],
    // the word is said in another part of the sentence than the field
    ['master', 'title: frobnicated', ['title mentioned']],
    ['master', 'title: dropped', ['title mentioned']],
    ['master', 'Dropped: title', ['title mentioned']],
    ['feeds', 'title, which NVD frobnicates', ['title mentioned']],
    ['feeds', 'CPEs, which NVD drops', ['cpe mentioned']],
    ['master', 'title, not carried', ['title mentioned']],
    ['feeds', 'CPEs, but frobnicated', ['cpe mentioned']],
    ['master', 'title; frobnicated', ['title mentioned']],
    ['feeds', 'CPEs. They are then dropped.', ['cpe mentioned']],
    // the cue belongs to another item of the list
    ['master', 'title frobnicated, CPEs dropped', ['cpe dropped', 'title mentioned']],
    ['master', 'exploitation status frobnicated and CPEs mirrored', ['cpe kept', 'exploitation mentioned']],
    ['master', 'drops the title, frobnicates CPEs', ['cpe mentioned', 'title dropped']],
    ['master', 'CPEs replaced by package coordinates', ['cpe altered', 'package mentioned']],
    // plain lists still say what is transferred
    ['feeds', 'CPEs, which NVD keeps', ['cpe kept']],
    ['feeds', 'CPEs, so the results match nothing', ['cpe kept']],
    ['feeds', 'CPEs, so they get frobnicated', ['cpe mentioned']],
    ['master', 'CPEs and aggregated scores from the CISA ADP', ['cpe kept', 'cvss kept']],
    ['ingests', 'reviewed advisories; the importer frobnicates hourly.', ['review kept']],
  ])('makes no claim from unknown wording: %s "%s"', (kind, text, expected) => {
    expect(read(kind, text)).toEqual(expected);
  });

  it('a term without a cue in prose is only mentioned', () => {
    expect(read('feeds', 'records are converted. The CVSS is computed elsewhere.')).toEqual(['cvss mentioned']);
    expect(read('ingests', 'CPEs and aggregated scores (the CVSS itself originates from CNAs).')).toEqual([
      'cpe kept',
      'cvss kept',
      'cvss mentioned',
    ]);
  });

  it('quotes the clause that states the effect', () => {
    const statements = extractEffects(evidence('master', 'CVE conversion: Git ranges only, no package coordinates'));
    expect(statements).toContainEqual(
      expect.objectContaining({ field: 'ranges', quote: 'Git ranges only, no package coordinates' }),
    );
  });

  it('does not end a quote with the comma before "but"', () => {
    const [statement] = extractEffects(evidence('feeds', 'It preserves the CPE, but no more.'));
    expect(statement?.quote).toBe('It preserves the CPE');
  });

  it('matches the inflections of a cue', () => {
    expect(read('master', 'drop the title')).toEqual(['title dropped']);
    expect(read('master', 'the title is lost')).toEqual(['title dropped']);
    expect(read('master', 'it contain CPE')).toEqual(['cpe kept']);
    expect(read('master', 'strips the CVSS score')).toEqual(['cvss dropped']);
    expect(read('master', 'mapping product records to package coordinates')).toEqual(['package added']);
  });
});

describe('the exported rule tables', () => {
  it('name all seven fields in order', () => {
    expect(FIELDS.map((field) => field.id)).toEqual(['title', 'package', 'cpe', 'cvss', 'ranges', 'exploitation', 'review']);
  });

  it('lists only wording the rules really recognise', () => {
    for (const cue of CUES) {
      for (const word of cue.words) {
        const phrase = word.replace('…', 'records');
        const text = cue.direction === 'follows' ? `${phrase} CPE` : `CPE ${phrase}`;
        const [statement] = extractEffects(evidence('feeds', `Prose. ${text}`));
        expect(statement?.effect, word).not.toBe('mentioned');
      }
    }
    for (const word of NEUTRAL_WORDS) {
      expect(read('master', `CPE ${word}`), word).toEqual(['cpe kept']);
    }
    for (const field of FIELDS) {
      for (const example of field.examples) {
        const fields = extractEffects(evidence('master', `SSVC, ${example}, x`)).map((s) => s.field);
        expect(fields, example).toContain(field.id);
      }
    }
  });
});

describe('foldField', () => {
  const statement = (effect: Effect, kind: SourceKind, field: FieldId = 'cpe'): Statement => ({
    field,
    effect,
    quote: effect,
    evidence: evidence(kind, effect),
  });

  it('takes the first effect in source order and lists the others', () => {
    const cell = foldField([
      statement('added', 'ingests'),
      statement('mentioned', 'master'),
      statement('dropped', 'feeds'),
      statement('altered', 'feeds'),
      statement('dropped', 'ingests'),
    ], 'cpe');
    expect(cell).toMatchObject({ primary: 'dropped', also: ['altered', 'added'] });
    expect(cell.statements).toHaveLength(5);
  });

  it('is mentioned when nothing states an effect, and null without statements', () => {
    expect(foldField([statement('mentioned', 'feeds')], 'cpe').primary).toBe('mentioned');
    expect(foldField([], 'cpe').primary).toBeNull();
  });
});
