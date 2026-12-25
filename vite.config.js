import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { aiPlugin } from './server/vite-ai.js';

function detectorFiles() {
  const dir = new URL('./public/mediapipe/', import.meta.url);
  const names = ['wasm/vision_wasm_module_internal.wasm', 'wasm/vision_wasm_internal.wasm', 'face_landmarker.task', 'pose_landmarker_lite.task'];
  return Object.fromEntries(
    names.map((name) => {
      const bytes = readFileSync(new URL(name, dir));
      const gz = new URL(`${name}.gz.bin`, dir);
      return [
        name,
        {
          v: createHash('sha256').update(bytes).digest('hex').slice(0, 12),
          size: bytes.length,
          gz: existsSync(gz) ? statSync(gz).size : 0,
        },
      ];
    }),
  );
}

export default defineConfig({
  plugins: [react(), aiPlugin(), ...(process.env.HTTPS ? [basicSsl()] : [])],
  define: { __DETECTOR_FILES__: JSON.stringify(detectorFiles()) },
  worker: { format: 'es' },
  server: { allowedHosts: ['.trycloudflare.com'] },
});
