import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

// HTTPS con certificado autofirmado y expuesto en la red local, para poder
// usar getUserMedia desde el celular (requiere HTTPS salvo en localhost).
export default defineConfig({
  plugins: [basicSsl()],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
