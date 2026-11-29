
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDB } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { countBookingsByStatus } from '../lib/stats.js';
import { serverError } from '../lib/http.js';

const router = express.Router();

/**
 * Vendor dashboard stats — শুধুমাত্র signed-in vendor।
 *
 * সব count session-এর vendor নিজের উপরই হয়; query/body থেকে vendorId
 * কখনো নেওয়া হয় না, তাই অন্যের dashboard data পাওয়া যায় না।
 *
 * service limit rule এখানে নয় — সেটা `middleware/auth.js`-এর
 * `premiumActive` / `countManagedServices` / `countActiveServices`-এ,
 * যেটা create ও approve দুটোই ব্যবহার করে।
 */
router.get('/stats', requireAuth, requireRole('vendor'), async (req, res) => {
  try {
    const db = getDB();
    const vendorId = new ObjectId(String(req.user._id));

    const services = db.collection('services');

    const [
      totalServices,
      activeServices,
      approvedServices,
      pendingServices,
      bookingCounts,
    ] = await Promise.all([
      services.countDocuments({ vendorId }),
      services.countDocuments({ vendorId, status: 'approved', isActive: true }),
      services.countDocuments({ vendorId, status: 'approved' }),
      services.countDocuments({ vendorId, status: 'pending' }),
      countBookingsByStatus({ vendorId }),
    ]);

    res.status(200).send({
      totalServices,
      activeServices,
      approvedServices,
      pendingServices,
      pendingBookings: bookingCounts.pending,
      acceptedBookings: bookingCounts.accepted,
      subscriptionPlan: req.user.subscriptionPlan || 'free',
    });
  } catch (error) {
    serverError(res, error);
  }
});

export default router;
