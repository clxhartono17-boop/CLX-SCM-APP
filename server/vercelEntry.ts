import express, { type NextFunction, type Request, type Response } from 'express';
import { apiRouter } from './apiRouter';
import { securityHeaders } from './security';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeaders);

app.use('/api', apiRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Vercel serverless error:', err);
  if (res.headersSent) return;
  const message = err instanceof Error ? err.message : 'Terjadi kesalahan internal server.';
  res.status(500).json({ error: message });
});

export default app;
