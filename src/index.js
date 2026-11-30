
import express from 'express';
import 'dotenv/config';
import serviceRoutes from './routes/serviceRoutes.js';
import { connectDB } from './config/db.js';
import bookingRoutes from './routes/bookingRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import vendorRoutes from './routes/vendorRoutes.js';

const app = express();
const port = process.env.PORT || 5000;

/**
 * CORS — browser-কে শুধুমাত্র configured client origin থেকেই
 * এই API ব্যবহার করতে দেওয়া হয়। অন্য origin credential পাঠাতে পারবে না।
 *
 * Server-to-server (Next.js Route Handler → Express) fetch-এ CORS
 * প্রযোজ্য নয়, তাই production proxy কাজ করবেই।
 *
 * `CLIENT_ORIGIN` একাধিক হলে comma দিয়ে আলাদা করুন, যেমন:
 *   CLIENT_ORIGIN=http://localhost:3000,https://wedplan.vercel.app
 */
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    // Session cookie পাঠাতে হলে credentials allow করতে হবে।
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With',
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  next();
});

app.use(express.json());

app.use('/services', serviceRoutes);
app.use('/bookings', bookingRoutes);
app.use('/admin', adminRoutes);
app.use('/vendor', vendorRoutes);



// Home route
app.get('/', (req, res) => {
  res.send('WedPlan Server is Running!');
});

// অজানা route → JSON 404 (HTML নয়, কারণ এটা API)
app.use((req, res) => {
  res.status(404).send({ error: 'Not found' });
});

/**
 * Express-এর default error handler HTML দেয় এবং কখনো কখনো
 * raw error message leak করে। এখানে সব unexpected error → generic 500।
 */
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).send({ error: 'Invalid JSON body.' });
  }

  console.error('[wedplan-server]', error);
  return res.status(500).send({ error: 'Something went wrong' });
});

async function startServer() {
  try {
    await connectDB();

    app.listen(port, () => {
      console.log(`WedPlan Server running on port ${port}`);
      console.log(`CORS allowed origins: ${allowedOrigins.join(', ')}`);
    });
  } catch (error) {
    console.error('Server failed to start:', error);
    process.exit(1);
  }
}

startServer();
export default app;