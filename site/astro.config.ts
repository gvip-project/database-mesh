import path from 'node:path';
import { defineConfig } from 'astro/config';

const meshRoot = path.resolve(process.env.MESH_ROOT ?? path.join(process.cwd(), '..'));

/** In `astro dev`, rebuilds the model when the repository's Markdown changes. */
function watchMarkdown() {
  return {
    name: 'watch-mesh-markdown',
    apply: 'serve' as const,
    configureServer(server: import('vite').ViteDevServer) {
      const watched = ['README.md', 'CONTRIBUTING.md', 'databases', 'case-studies'].map((entry) =>
        path.join(meshRoot, entry),
      );
      server.watcher.add(watched);
      server.watcher.on('all', (_event, file) => {
        const inside = watched.some((entry) => file === entry || file.startsWith(entry + path.sep));
        if (!inside || !file.endsWith('.md')) return;
        // Invalidating every module also drops the memoised model in site-data.ts.
        for (const environment of Object.values(server.environments)) environment.moduleGraph.invalidateAll();
        server.environments.client.hot.send({ type: 'full-reload', path: '*' });
      });
    },
  };
}

export default defineConfig({
  site: process.env.SITE_URL || undefined,
  base: process.env.BASE_PATH || '/',
  output: 'static',
  // The default ("jsx") deletes the line breaks between inline elements in templates.
  compressHTML: true,
  devToolbar: { enabled: false },
  vite: { plugins: [watchMarkdown()] },
});
