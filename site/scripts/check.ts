/** Validates the repository's Markdown and prints what the site would read from it. */
import path from 'node:path';
import { loadCorpus } from '../src/lib/corpus.ts';
import { FIELDS } from '../src/lib/effects.ts';
import { buildMesh, formatProblem } from '../src/lib/mesh.ts';
import type { Mesh, Problem } from '../src/lib/model.ts';

const escape = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** A GitHub Actions workflow command that marks the line in a pull request. */
export function annotation({ severity, code, message, ref }: Problem): string {
  return `::${severity} file=${escape(ref.file)},line=${ref.startLine},title=${escape(code)}::${escape(message)}`;
}

function fieldTable(mesh: Mesh): string {
  const rows = [
    ['flow', ...FIELDS.map((field) => field.id)],
    ...mesh.hops.map((hop) => [
      hop.slug,
      ...FIELDS.map(({ id }) => {
        const { primary, also } = hop.fields[id];
        if (!primary) return '-';
        return also.length ? `${primary} + ${also.join(', ')}` : primary;
      }),
    ]),
  ];
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join('  ').trimEnd()).join('\n');
}

export async function runCheck(
  root: string,
  env: Record<string, string | undefined> = process.env,
  write: (line: string) => void = console.log,
): Promise<number> {
  let result;
  try {
    result = await buildMesh(loadCorpus(root));
  } catch (error) {
    write(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const { mesh, problems } = result;
  for (const problem of problems) {
    write(formatProblem(problem));
    if (env.GITHUB_ACTIONS) write(annotation(problem));
  }
  const errors = problems.filter((problem) => problem.severity === 'error').length;
  write('');
  write(fieldTable(mesh));
  write('');
  write(`${mesh.databases.length} databases, ${mesh.hops.length} flows, ${errors} errors, ${problems.length - errors} warnings`);
  return errors ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const root = path.resolve(process.env.MESH_ROOT ?? path.join(import.meta.dirname, '..', '..'));
  process.exitCode = await runCheck(root);
}
