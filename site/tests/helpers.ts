import path from 'node:path';
import { loadCorpus, parseDoc, type Corpus, type Doc } from '../src/lib/corpus.ts';

export const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'corpus');

export function fixture(): Corpus {
  return loadCorpus(FIXTURE);
}

/** Returns the document with `from` replaced by `to`; fails when `from` is not there. */
export function edit(doc: Doc, from: string, to: string): Doc {
  if (!doc.text.includes(from)) throw new Error(`${doc.file} does not contain: ${from}`);
  return parseDoc(doc.file, doc.text.replace(from, () => to));
}

/** Edits one file of the loaded corpus in memory. */
export function patch(corpus: Corpus, file: string, from: string, to: string): Corpus {
  const swap = (doc: Doc): Doc => (doc.file === file ? edit(doc, from, to) : doc);
  return {
    ...corpus,
    readme: swap(corpus.readme),
    contributing: swap(corpus.contributing),
    databaseIndex: swap(corpus.databaseIndex),
    caseStudyIndex: swap(corpus.caseStudyIndex),
    databases: corpus.databases.map(swap),
    caseStudies: corpus.caseStudies.map(swap),
  };
}
