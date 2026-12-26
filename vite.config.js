import { defineConfig } from 'vite';

// В режиме разработки онлайн-сервер работает внутри Vite (WebSocket на /ws).
const chessServer = {
  name: 'chess-online-server',
  configureServer(server) {
    import('./server/index.js').then((m) => m.attach(server.httpServer));
  },
  configurePreviewServer(server) {
    import('./server/index.js').then((m) => m.attach(server.httpServer));
  },
};

export default defineConfig({ base: './', server: { port: 5178 }, plugins: [chessServer] });
