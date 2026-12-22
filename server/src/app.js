import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/error.middleware.js';
import apiRouter from './routes/index.js';

const app = express();

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin === env.CLIENT_URL) return true;
  if (env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):(517\d|417\d)$/.test(origin)) {
    return true;
  }
  return false;
}

app.disable('x-powered-by');
app.disable('etag');
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      callback(null, isAllowedOrigin(origin));
    },
    credentials: true,
    maxAge: 600,
  }),
);
app.use(express.json({ limit: '6mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.use('/api', apiRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
