import app from './app.js';
import { closeDatabase } from './database.js';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 to 65535');
}

const server = app.listen(port, '127.0.0.1', () => {
  console.log('FarmHub API listening at http://127.0.0.1:' + port);
  if (process.connected) process.send('listening');
});

server.on('error', (error) => {
  console.error('Could not start FarmHub API:', error.code ?? 'unknown error');
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});

function shutdown() {
  if (!server.listening) {
    return;
  }

  const deadline = setTimeout(() => server.closeAllConnections(), 10_000);
  deadline.unref();
  server.close(async (error) => {
    clearTimeout(deadline);
    try {
      await closeDatabase();
    } catch {
      console.error('Could not shut down the database pool cleanly.');
      process.exitCode = 1;
    }
    if (error) {
      console.error('Could not shut down FarmHub API cleanly');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
if (process.connected) process.on('disconnect', shutdown);
