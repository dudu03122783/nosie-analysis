// Inline the Vite build output into a single standalone.html that can be
// opened directly from disk (file://) with no server and no Node.js.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
let html = readFileSync(join(dist, 'index.html'), 'utf8');

const assets = readdirSync(join(dist, 'assets'));
for (const name of assets) {
  const content = readFileSync(join(dist, 'assets', name), 'utf8');
  if (name.endsWith('.css')) {
    html = html.replace(
      new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`),
      () => `<style>\n${content}\n</style>`,
    );
  } else if (name.endsWith('.js')) {
    const safe = content.replace(/<\/script>/gi, '<\\/script>');
    html = html.replace(
      new RegExp(`<script[^>]*src="[^"]*${name}"[^>]*></script>`),
      () => `<script type="module">\n${safe}\n</script>`,
    );
  }
}

if (html.includes('/assets/')) {
  console.error('Warning: some asset references were not inlined.');
}
writeFileSync(join(root, 'standalone.html'), html);
console.log('standalone.html written:', (html.length / 1024).toFixed(0), 'KB');
