const https = require('https');
const fs = require('fs');
const path = require('path');

const VENDOR_DIR = path.join(__dirname, '..', 'vendor');
// Only libraries actually loaded by index.html. (JSZip reserved for future XMind import.)
const URLS = {
  'MindElixir.css': 'https://cdn.jsdelivr.net/npm/mind-elixir@5.11.2/dist/MindElixir.css',
  'MindElixir.iife.js': 'https://cdn.jsdelivr.net/npm/mind-elixir@5.11.2/dist/MindElixir.iife.js',
  'html2canvas.min.js': 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
  'lz-string.min.js': 'https://cdn.jsdelivr.net/npm/lz-string@1.5.0/libs/lz-string.min.js',
};

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (response) => {
      if (response.statusCode === 302 || response.statusCode === 301) {
        file.close();
        fs.unlinkSync(dest);
        return download(response.headers.location, dest).then(resolve).catch(reject);
      }
      response.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
    }).on('error', (err) => {
      file.close();
      fs.unlinkSync(dest, () => {});
      reject(err);
    });
  });
}

async function main() {
  if (!fs.existsSync(VENDOR_DIR)) fs.mkdirSync(VENDOR_DIR, { recursive: true });
  for (const [name, url] of Object.entries(URLS)) {
    const dest = path.join(VENDOR_DIR, name);
    if (fs.existsSync(dest)) {
      console.log(`[vendor] Already exists: ${name}`);
      continue;
    }
    console.log(`[vendor] Downloading ${name}...`);
    await download(url, dest);
    console.log(`[vendor] Saved ${name}`);
  }
  console.log('[vendor] Done.');
}

main().catch(console.error);
