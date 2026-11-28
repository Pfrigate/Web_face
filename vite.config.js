import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

// HTTPS con certificado autofirmado y expuesto en la red local, para poder
// usar getUserMedia desde el celular (requiere HTTPS salvo en localhost).
// Dos páginas: index.html (manual, sin detección) y auto.html (con detección).
export default defineConfig({
  plugins: [basicSsl()],
  build: {
    rolldownOptions: {
      input: { index: 'index.html', auto: 'auto.html' },
    },
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
