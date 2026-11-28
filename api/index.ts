import express from 'express';
import { apiRouter } from '../server/apiRouter';

const app = express();
app.set('trust proxy', 1);
app.use('/api', apiRouter);

export default app;
