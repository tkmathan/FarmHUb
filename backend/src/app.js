import express from 'express';
import { query } from './database.js';
import authRouter from './auth/routes.js';
import platformRouter from './platform/routes.js';
import tenantRouter from './tenant/routes.js';

const app = express();

app.disable('x-powered-by');
const previewHost = process.env.FARMDESK_PREVIEW_HOST;
if (previewHost) {
  app.use((request, response, next) => {
    if (request.headers.host === previewHost) return next();
    return response.set('Cache-Control', 'no-store').status(403).json({ error: 'Untrusted preview host' });
  });
}
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/platform', platformRouter);
app.use('/api/v1/organizations', tenantRouter);
app.use(express.json({ limit: '32kb' }));

app.get('/api/v1/health', (_request, response) => {
  response.set('Cache-Control', 'no-store').json({
    service: 'farmdesk-backend',
    status: 'ok',
  });
});

app.get('/api/v1/ready', async (_request, response) => {
  response.set('Cache-Control', 'no-store');
  try {
    await query('SELECT 1 AS ready');
    response.json({ service: 'farmdesk-backend', status: 'ready' });
  } catch {
    response.status(503).json({ service: 'farmdesk-backend', status: 'unavailable' });
  }
});

app.use((_request, response) => {
  response.status(404).json({ error: 'Not found' });
});

app.use((error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const status = error.status;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    const message = status === 413 ? 'Request body too large' : 'Invalid request';
    response.status(status).json({ error: message });
    return;
  }

  console.error('Unexpected request error');
  response.status(500).json({ error: 'Internal server error' });
});

export default app;
