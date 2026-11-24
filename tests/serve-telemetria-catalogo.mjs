// Solo sirve la fixture aislada; no carga .env ni monta App.vue.
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
const server = await createServer({
  configFile: false, envFile: false,
  root: fileURLToPath(new URL('../', import.meta.url)),
  plugins: [vue()],
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  define: { 'import.meta.env.VITE_SERVER_API': JSON.stringify('http://catalogo.invalid') },
  server: { host: '127.0.0.1', port: 4178, strictPort: true, open: false },
});
await server.listen();
console.log('Fixture aislada: http://127.0.0.1:4178/tests/telemetria-catalogo.html');
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await server.close(); process.exit(0); });
