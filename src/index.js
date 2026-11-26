
import express from 'express';
import 'dotenv/config';
import serviceRoutes from './routes/serviceRoutes.js';
import { connectDB } from './config/db.js';
import bookingRoutes from './routes/bookingRoutes.js';
import adminRoutes from './routes/adminRoutes.js';

const app = express();
const port = process.env.PORT || 5000;

app.use(express.json());
app.use('/services', serviceRoutes);
app.use('/bookings', bookingRoutes);
app.use('/admin', adminRoutes);



// Home route
app.get('/', (req, res) => {
  res.send('WedPlan Server is Running!');
});

async function startServer() {
  try {
    await connectDB();

    app.listen(port, () => {
      console.log(`WedPlan Server running on port ${port}`);
    });
  } catch (error) {
    console.error('Server failed to start:', error);
    process.exit(1);
  }
}

startServer();
