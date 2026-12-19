import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/error.middleware.js';
import apiRouter from './routes/index.js';

const app = express();

app.disable('x-powered-by');
app.disable('etag');
app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL, credentials: true, maxAge: 600 }));
app.use(express.json({ limit: '6mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.use('/api', apiRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
