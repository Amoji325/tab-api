import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = 'http://localhost:8000';

export default defineConfig({
  plugins: [react()],
  // FastAPI serves the built files from here (see add_home_page in app/main.py).
  build: { outDir: '../app/web', emptyOutDir: true },
  // While developing, Vite serves the page and passes API calls to FastAPI.
  server: { proxy: { '/users': api, '/docs': api, '/openapi.json': api, '/groups': { target: api, ws: true } } },
});
