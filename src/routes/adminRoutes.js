
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDB } from '../config/db.js';
import {
  requireAuth,
  requireRole,
  premiumActive,
  countActiveServices,
} from '../middleware/auth.js';
import {
  attachPublicVendors,
  badRequest,
  forbidden,
  notFound,
  ok,
  serverError,
} from '../lib/http.js';

const router = express.Router();

// Get ALL services (any status) — শুধুমাত্র admin।
// Client-এর admin dashboard এই endpoint ব্যবহার করে; vendor public data
// attachPublicVendors দিয়ে যোগ হয় (projection থাকায় credential যাবে না)।
router.get('/services', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const db = getDB();

    const services = await db
      .collection('services')
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send(await attachPublicVendors(db, services));
  } catch (error) {
    serverError(res, error);
  }
});

// Get all pending services — শুধুমাত্র admin।
router.get(
  '/services/pending',
  requireAuth,
  requireRole('admin'),
  async (req, res) => {
    try {
      const db = getDB();

      const servicesCollection = db.collection('services');

      const services = await servicesCollection
        .find({ status: 'pending' })
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).send(services);
    } catch (error) {
      serverError(res, error);
    }
  },
);

// Approve or reject a service — শুধুমাত্র admin।
router.patch(
  '/services/:id/status',
  requireAuth,
  requireRole('admin'),
  async (req, res) => {
    try {
      const db = getDB();

      const servicesCollection = db.collection('services');

      const { id } = req.params;
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? req.body
          : {};
      const status = body.status;

      if (!ObjectId.isValid(id)) {
        return badRequest(res, 'Invalid service ID');
      }

      if (!['approved', 'rejected'].includes(status)) {
        return badRequest(res, 'Status must be approved or rejected');
      }

      const serviceId = new ObjectId(id);
      const service = await servicesCollection.findOne({ _id: serviceId });

      if (!service || service.status !== 'pending') {
        return notFound(res, 'Pending service not found');
      }

      // Free plan limit — approve করার আগেও ৩টি active service পেরোনো যাবে না।
      if (status === 'approved') {
        const vendorValue = String(service.vendorId ?? '');

        if (ObjectId.isValid(vendorValue)) {
          const vendorOid = new ObjectId(vendorValue);
          const vendor = await db.collection('user').findOne({ _id: vendorOid });

          if (!premiumActive(vendor)) {
            const activeCount = await countActiveServices(vendorOid, serviceId);

            if (activeCount >= 3) {
              return forbidden(
                res,
                'This vendor is on the Free plan and already has 3 active services.',
              );
            }
          }
        }
      }

      const now = new Date();

      const result = await servicesCollection.updateOne(
        {
          _id: serviceId,
          status: 'pending',
        },
        {
          $set: {
            status,
            reviewedAt: now,
            reviewedBy: new ObjectId(String(req.user._id)),
          },
        }
      );

      if (result.matchedCount === 0) {
        return notFound(res, 'Pending service not found');
      }

      return ok(res, { message: `Service ${status} successfully!` });
    } catch (error) {
      serverError(res, error);
    }
  },
);

/**
 * Admin dashboard stats — শুধুমাত্র admin।
 * Client-এর admin dashboard আগে সরাসরি DB থেকে গুনত; এখন একটাই source: Express।
 */
router.get('/stats', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const db = getDB();

    const [
      totalUsers,
      totalVendors,
      totalCustomers,
      totalServices,
      pendingServices,
      totalTransactions,
    ] = await Promise.all([
      db.collection('user').countDocuments({}),
      db.collection('user').countDocuments({ role: 'vendor' }),
      db.collection('user').countDocuments({ role: 'customer' }),
      db.collection('services').countDocuments({}),
      db.collection('services').countDocuments({ status: 'pending' }),
      db.collection('transactions').countDocuments({}),
    ]);

    res.status(200).send({
      totalUsers,
      totalVendors,
      totalCustomers,
      totalServices,
      pendingServices,
      totalTransactions,
    });
  } catch (error) {
    serverError(res, error);
  }
});

/**
 * User list — শুধুমাত্র admin।
 *
 * Projection ইচ্ছাকৃত: password/token/credential field কখনো
 * response-এ যাবে না (একটাই জায়গায় safe field তালিকা)।
 */
router.get('/users', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const users = await getDB()
      .collection('user')
      .find({})
      .project({
        name: 1,
        email: 1,
        role: 1,
        isBlocked: 1,
        businessName: 1,
        subscriptionPlan: 1,
        image: 1,
        createdAt: 1,
        _id: 1,
      })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send(users);
  } catch (error) {
    serverError(res, error);
  }
});

/**
 * Block / unblock a user — শুধুমাত্র admin।
 *
 * - নিজের account block করা যাবে না (admin lockout ঠেকায়)
 * - role পরিবর্তনের কোনো endpoint নেই — role session/DB থেকে আসে
 * - isBlocked boolean ছাড়া অন্য কিছু গ্রহণ করা হয় না
 */
router.patch(
  '/users/:id',
  requireAuth,
  requireRole('admin'),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return badRequest(res, 'Invalid user ID');
      }

      if (id === String(req.user._id)) {
        return badRequest(res, 'You cannot block your own admin account.');
      }

      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? req.body
          : {};

      if (typeof body.isBlocked !== 'boolean') {
        return badRequest(res, 'isBlocked must be true or false.');
      }

      const result = await getDB()
        .collection('user')
        .updateOne(
          { _id: new ObjectId(id) },
          { $set: { isBlocked: body.isBlocked, updatedAt: new Date() } },
        );

      if (result.matchedCount === 0) {
        return notFound(res, 'User not found');
      }

      return ok(res, {
        message: body.isBlocked ? 'User blocked.' : 'User unblocked.',
      });
    } catch (error) {
      serverError(res, error);
    }
  },
);

/**
 * Subscription transactions — শুধুমাত্র admin, read-only।
 * Status শুধু verified Stripe webhook বদলায় — কোনো admin/manual পথ নেই।
 * Vendor public data attachPublicVendors দিয়ে যোগ হয় (projection থাকায়
 * credential যাবে না)।
 */
router.get('/transactions', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const db = getDB();

    const transactions = await db
      .collection('transactions')
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send(await attachPublicVendors(db, transactions));
  } catch (error) {
    serverError(res, error);
  }
});

export default router;
