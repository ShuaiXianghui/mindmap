#!/usr/bin/env node
/**
 * Prepare dist-frontend/ for Tauri desktop builds.
 * Copies all static web & PWA assets plus vendor/ into dist-frontend/.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist-frontend');

const FILES = [
  'index.html',
  'styles.css',
  'i18n.js',
  'app.js',
  'manifest.json',
  'sw.js',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
];

const DIRS = ['vendor'];

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  for (const file of FILES) {
    const src = path.join(ROOT, file);
    if (!fs.existsSync(src)) {
      throw new Error(`[prepare-frontend] Missing required file: ${file}`);
    }
    fs.copyFileSync(src, path.join(OUT, file));
  }

  for (const dir of DIRS) {
    const src = path.join(ROOT, dir);
    if (!fs.existsSync(src)) {
      throw new Error(`[prepare-frontend] Missing required directory: ${dir}`);
    }
    copyDir(src, path.join(OUT, dir));
  }

  console.log(`[prepare-frontend] Built dist-frontend/ (${FILES.length} files + ${DIRS.join(', ')})`);
}

main();
