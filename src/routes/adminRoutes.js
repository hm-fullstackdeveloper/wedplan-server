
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

export default router;
