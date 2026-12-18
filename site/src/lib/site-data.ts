/** The one load of the Markdown that all pages share. */
import { loadCorpus, type Corpus } from './corpus.ts';
import { buildMesh, formatProblem } from './mesh.ts';
import type { Mesh, Problem } from './model.ts';
import { meshRoot } from './urls.ts';

export interface SiteData {
  corpus: Corpus;
  mesh: Mesh;
  problems: Problem[];
}

let memo: Promise<SiteData> | undefined;

async function load(): Promise<SiteData> {
  const corpus = loadCorpus(meshRoot());
  const { mesh, problems } = await buildMesh(corpus);
  const errors = problems.filter((problem) => problem.severity === 'error');
  if (errors.length) {
    throw new Error(`The Markdown has ${errors.length} error(s):\n${errors.map(formatProblem).join('\n')}`);
  }
  return { corpus, mesh, problems };
}

export function getSiteData(): Promise<SiteData> {
  memo ??= load();
  return memo;
}

export async function getSite(): Promise<Mesh> {
  return (await getSiteData()).mesh;
}

export function resetSite(): void {
  memo = undefined;
}
