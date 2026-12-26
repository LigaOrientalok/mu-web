import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
for (const name of ['config', 'classes', 'items', 'monsters', 'maps']) {
  cpSync(`src/${name}.json`, `dist/${name}.json`);
}
