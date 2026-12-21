import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.resolve(rootDir, 'dist');
const outDir = path.resolve(rootDir, 'hosting-public');

if (!fs.existsSync(distDir)) {
  console.error('Erro: diretório dist/ não encontrado. Execute "npm run build" antes.');
  process.exit(1);
}

// Recreate static-only directory for Firebase Hosting (NEVER include index.html or server.mjs)
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const staticEntries = ['assets', 'images'];
for (const entry of staticEntries) {
  const srcPath = path.resolve(distDir, entry);
  const destPath = path.resolve(outDir, entry);
  if (fs.existsSync(srcPath)) {
    fs.cpSync(srcPath, destPath, { recursive: true, force: true });
  }
}

// Hard safety guard: static index.html MUST NOT exist so "/" and dynamic routes hit Cloud Run SSR
const forbiddenFiles = ['index.html', 'server.mjs', 'server.js'];
for (const name of forbiddenFiles) {
  const forbiddenPath = path.resolve(outDir, name);
  if (fs.existsSync(forbiddenPath)) {
    console.error(`Erro de segurança SSR: ${name} não deve estar em hosting-public/.`);
    process.exit(1);
  }
}

console.log('hosting-public/ preparado com assets estáticos (SSR preservado no Cloud Run).');
