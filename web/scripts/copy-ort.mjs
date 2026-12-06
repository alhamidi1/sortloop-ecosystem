import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist');
const outDir = path.join(rootDir, 'public', 'ort');

fs.mkdirSync(outDir, { recursive: true });

if (fs.existsSync(srcDir)) {
  const files = fs.readdirSync(srcDir).filter((f) =>
    /^ort-wasm.*\.(wasm|mjs)$/.test(f)
  );
  for (const file of files) {
    fs.copyFileSync(path.join(srcDir, file), path.join(outDir, file));
  }
  console.log(`Copied ${files.length} ONNX Runtime Web assets to public/ort/`);
} else {
  console.warn('onnxruntime-web/dist not found; run npm install first.');
}
