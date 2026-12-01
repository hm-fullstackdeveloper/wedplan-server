
import express from 'express';
import 'dotenv/config';

import serviceRoutes from './routes/serviceRoutes.js';
import { connectDB } from './config/db.js';
import bookingRoutes from './routes/bookingRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import vendorRoutes from './routes/vendorRoutes.js';

const app = express();

const port = process.env.PORT || 5000;

const allowedOrigins = (
  process.env.CLIENT_ORIGIN || 'http://localhost:3000'
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

// CORS
app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With'
  );

  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PATCH, DELETE, OPTIONS'
  );

  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  next();
});

app.use(express.json());

// MongoDB connection before API requests
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// API Routes
app.use('/services', serviceRoutes);
app.use('/bookings', bookingRoutes);
app.use('/admin', adminRoutes);
app.use('/vendor', vendorRoutes);

// Home route
app.get('/', (req, res) => {
  res.send('WedPlan Server is Running!');
});

// 404
app.use((req, res) => {
  res.status(404).send({ error: 'Not found' });
});

// Error handler
app.use((error, req, res, next) => {
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).send({
      error: 'Invalid JSON body.',
    });
  }

  console.error('[wedplan-server]', error);

  return res.status(500).send({
    error: 'Something went wrong',
  });
});

// Local development only
if (!process.env.VERCEL) {
  connectDB()
    .then(() => {
      app.listen(port, () => {
        console.log(`WedPlan Server running on port ${port}`);
        console.log(
          `CORS allowed origins: ${allowedOrigins.join(', ')}`
        );
      });
    })
    .catch((error) => {
      console.error('Server failed to start:', error);
      process.exitCode = 1;
    });
}

export default app;
