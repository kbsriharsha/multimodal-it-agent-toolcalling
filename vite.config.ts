import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'GEMINI_TOKEN_PORT');
  const backend = 'http://127.0.0.1:' + (env.GEMINI_TOKEN_PORT || 3003);
  const proxy = { '/api/gemini': backend, '/api/support': backend };
  return { plugins: [react()], server: { proxy }, preview: { host: '127.0.0.1', proxy } };
});
