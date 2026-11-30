
import express from 'express';
import { getDB } from '../config/db.js';
import { ObjectId } from 'mongodb';
import {
  requireAuth,
  requireRole,
  premiumActive,
  countManagedServices,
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

// ইউজারের টাইপ করা text সরাসরি regex হিসেবে ব্যবহার না করার জন্য।
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * ?sort=price_asc | price_desc | newest
 * অচেনা বা খালি মান হলে নতুন আগে দেখানো হয় (default)।
 * Client `price-asc` আর Express `price_asc` — দুটো spelling দুই জায়গায়
 * চলে, তাই এখানেই একসাথে normalize করা হয় (একই rule, দুই রকম নাম)।
 */
function getSort(sortParam) {
  const value =
    typeof sortParam === 'string'
      ? sortParam.trim().replace(/-/g, '_')
      : '';

  if (value === 'price_asc') {
    return { price: 1 };
  }

  if (value === 'price_desc') {
    return { price: -1 };
  }

  return { createdAt: -1 };
}

/**
 * ?limit= — শুধু public list-এ (homepage "latest 6" এর জন্য)।
 * Valid positive integer না হলে limit প্রযোজ্য নয়।
 */
function getLimit(limitParam) {
  const value = Number(limitParam);

  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  return Math.floor(value);
}

/**
 * Service list-এর জন্য vendor-এর public তথ্য — attachPublicVendors ব্যবহার হয়
 * (একটাই implementation, admin route-ও এটাই ব্যবহার করে)।
 */
function joinVendors(services) {
  return attachPublicVendors(getDB(), services);
}

function sanitizeImages(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item) => typeof item === 'string' && !!item)
    .slice(0, 8);
}

/**
 * Vendor-এর নিজের service list — শুধু signed-in vendor।
 * identity session থেকে আসে, তাই query param দিয়ে অন্যের service দেখা যাবে না।
 */
router.get('/mine', requireAuth, requireRole('vendor'), async (req, res) => {
  try {
    const services = await getDB()
      .collection('services')
      .find({ vendorId: new ObjectId(String(req.user._id)) })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send(await joinVendors(services));
  } catch (error) {
    serverError(res, error);
  }
});


/**
 * Vendor-এর নিজের একটি service (edit page-র জন্য) — যেকোনো status চলবে,
 * কিন্তু শুধু নিজের। Session থেকে vendorId আসে, query/body থেকে নয়।
 */
router.get(
  '/mine/:id',
  requireAuth,
  requireRole('vendor'),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return badRequest(res, 'Invalid service ID');
      }

      const service = await getDB()
        .collection('services')
        .findOne({
          _id: new ObjectId(id),
          vendorId: new ObjectId(String(req.user._id)),
        });

      if (!service) {
        return notFound(res, 'Service not found.');
      }

      res.status(200).send((await joinVendors([service]))[0]);
    } catch (error) {
      serverError(res, error);
    }
  },
);


/**
 * Public listing-এর category dropdown — DB-তে বিদ্যমান approved+active
 * category গুলোই ফেরত হয়, নতুন কোনো category তৈরি হয় না।
 */
router.get('/categories', async (req, res) => {
  try {
    const categories = await getDB()
      .collection('services')
      .distinct('category', { status: 'approved', isActive: true });

    const values = Array.isArray(categories) ? categories : [];

    res.status(200).send(
      values
        .filter((value) => typeof value === 'string' && value.trim())
        .map((value) => value.trim())
        .filter((value, index, list) => list.indexOf(value) === index)
        .sort((a, b) => a.localeCompare(b)),
    );
  } catch (error) {
    serverError(res, error);
  }
});


// Get all public services
// শুধুমাত্র approved ও active service পাবলিক লিস্টিং-এ দেখানো হয়।
router.get('/', async (req, res) => {
  try {
    const db = getDB();

    const servicesCollection = db.collection('services');

    const query = { status: 'approved', isActive: true };

    // ?search= — service name অনুযায়ী খোঁজে (case insensitive)।
    const search =
      typeof req.query.search === 'string' ? req.query.search.trim() : '';

    if (search) {
      query.serviceName = {
        $regex: escapeRegExp(search),
        $options: 'i',
      };
    }

    // ?category= — DB-তে বিদ্যমান category value দিয়ে exact match filter।
    const category =
      typeof req.query.category === 'string' ? req.query.category.trim() : '';

    if (category) {
      query.category = category;
    }

    // ?location= — location-এর মধ্যে substring match (case insensitive)।
    const location =
      typeof req.query.location === 'string'
        ? req.query.location.trim()
        : '';

    if (location) {
      query.location = {
        $regex: escapeRegExp(location),
        $options: 'i',
      };
    }

    let cursor = servicesCollection.find(query).sort(getSort(req.query.sort));

    const limit = getLimit(req.query.limit);

    if (limit !== null) {
      cursor = cursor.limit(limit);
    }

    const services = await cursor.toArray();

    res.status(200).send(await joinVendors(services));
  } catch (error) {
    serverError(res, error);
  }
});


// Get a single public service by its database id
router.get('/:id', async (req, res) => {
  try {
    const db = getDB();

    const servicesCollection = db.collection('services');
    const usersCollection = db.collection('user');

    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return badRequest(res, 'Invalid service ID');
    }

    // শুধু approved ও active service বিস্তারিত দেখা যায়।
    const service = await servicesCollection.findOne({
      _id: new ObjectId(id),
      status: 'approved',
      isActive: true,
    });

    if (!service) {
      return notFound(res, 'Service not found');
    }

    // Vendor-এর শুধু public তথ্যই পাঠানো হয়। Projection-এর কারণে
    // password, token বা অন্য কোনো credential কখনো যাবে না।
    const vendorId = service.vendorId;
    let vendor = null;

    if (vendorId && ObjectId.isValid(String(vendorId))) {
      vendor = await usersCollection.findOne(
        { _id: new ObjectId(String(vendorId)) },
        {
          projection: {
            name: 1,
            businessName: 1,
            email: 1,
            image: 1,
            _id: 0,
          },
        }
      );
    }

    res.status(200).send({
      ...service,
      vendor,
    });
  } catch (error) {
    serverError(res, error);
  }
});


/**
 * Add a new service — শুধুমাত্র signed-in vendor।
 *
 * vendorId / status / isActive কখনো body থেকে নেওয়া হয় না:
 * vendorId আসে verified session থেকে, status সবসময় 'pending'
 * (admin approval ছাড়া কেউ public দেখতে পারবে না)।
 */
router.post(
  '/',
  requireAuth,
  requireRole('vendor'),
  async (req, res) => {
    try {
      const db = getDB();
      const servicesCollection = db.collection('services');

      const vendorId = new ObjectId(String(req.user._id));

      const body = req.body;

      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return badRequest(res, 'Invalid request body.');
      }

      const serviceName = String(body.serviceName ?? '').trim();
      const category = String(body.category ?? '').trim();
      const description = String(body.description ?? '').trim();
      const location = String(body.location ?? '').trim();
      const price = Number(body.price);
      const images = sanitizeImages(body.images);

      if (serviceName.length < 3) {
        return badRequest(res, 'Service name must be at least 3 characters.');
      }

      if (!category) {
        return badRequest(res, 'Service category is required.');
      }

      if (description.length < 20) {
        return badRequest(res, 'Description must be at least 20 characters.');
      }

      if (!Number.isFinite(price) || price <= 0) {
        return badRequest(res, 'Price must be greater than 0.');
      }

      if (!location) {
        return badRequest(res, 'Location is required.');
      }

      const vendor = await db.collection('user').findOne({ _id: vendorId });

      if (!vendor) {
        return forbidden(res, 'Vendor account not found.');
      }

      // Free plan limit — Premium হলে unlimited।
      if (!premiumActive(vendor)) {
        const managed = await countManagedServices(vendorId);

        if (managed >= 3) {
          return forbidden(
            res,
            'Free plan allows a maximum of 3 services. Upgrade to Premium to add more.',
          );
        }
      }

      const now = new Date();

      const result = await servicesCollection.insertOne({
        vendorId,
        serviceName,
        category,
        description,
        price,
        location,
        images,
        // সার্ভার-নিয়ন্ত্রিত field — client এগুলো বদলাতে পারবে না।
        status: 'pending',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      return ok(
        res,
        {
          id: String(result.insertedId),
          message: 'Service submitted for admin approval. It is not public until approved.',
        },
        201,
      );
    } catch (error) {
      serverError(res, error);
    }
  },
);


/**
 * Update a service
 * - Vendor → শুধু নিজের service, শুধু content + availability
 * - Admin  → approval status + availability
 */
router.patch(
  '/:id',
  requireAuth,
  requireRole('vendor', 'admin'),
  async (req, res) => {
    try {
      const db = getDB();
      const servicesCollection = db.collection('services');

      const id = req.params.id;

      if (!ObjectId.isValid(id)) {
        return badRequest(res, 'Invalid service ID');
      }

      const serviceId = new ObjectId(id);
      const user = req.user;

      const body = req.body;

      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return badRequest(res, 'Invalid request body.');
      }

      const now = new Date();

      // ── Vendor path ──────────────────────────────────────────────
      if (user.role === 'vendor') {
        const vendorId = new ObjectId(String(user._id));

        // Ownership — অন্য vendor-এর service ছোঁয়া যাবে না।
        const service = await servicesCollection.findOne({
          _id: serviceId,
          vendorId,
        });

        if (!service) {
          return notFound(res, 'Service not found.');
        }

        if (body.status !== undefined) {
          return forbidden(res, 'Only an admin can change approval status.');
        }

        const update = { updatedAt: now };

        if (body.serviceName !== undefined) {
          const value = String(body.serviceName).trim();
          if (value.length < 3) {
            return badRequest(res, 'Service name must be at least 3 characters.');
          }
          update.serviceName = value;
        }

        if (body.category !== undefined) {
          const value = String(body.category).trim();
          if (!value) {
            return badRequest(res, 'Service category is required.');
          }
          update.category = value;
        }

        if (body.description !== undefined) {
          const value = String(body.description).trim();
          if (value.length < 20) {
            return badRequest(res, 'Description must be at least 20 characters.');
          }
          update.description = value;
        }

        if (body.price !== undefined) {
          const price = Number(body.price);
          if (!Number.isFinite(price) || price <= 0) {
            return badRequest(res, 'Price must be greater than 0.');
          }
          update.price = price;
        }

        if (body.location !== undefined) {
          const value = String(body.location).trim();
          if (!value) {
            return badRequest(res, 'Location is required.');
          }
          update.location = value;
        }

        if (body.images !== undefined) {
          if (!Array.isArray(body.images)) {
            return badRequest(res, 'Images must be an array.');
          }
          update.images = sanitizeImages(body.images);
        }

        if (body.isActive !== undefined) {
          const nextActive = Boolean(body.isActive);

          if (nextActive && !premiumActive(user)) {
            const activeCount = await countActiveServices(vendorId, serviceId);

            if (activeCount >= 3) {
              return forbidden(
                res,
                'Free plan allows a maximum of 3 active services. Upgrade to Premium.',
              );
            }
          }

          update.isActive = nextActive;
        }

        await servicesCollection.updateOne(
          { _id: serviceId, vendorId },
          { $set: update },
        );

        return ok(res, { message: 'Service updated successfully.' });
      }

      // ── Admin path ───────────────────────────────────────────────
      const service = await servicesCollection.findOne({ _id: serviceId });

      if (!service) {
        return notFound(res, 'Service not found.');
      }

      const update = { updatedAt: now };

      if (body.status !== undefined) {
        const nextStatus = String(body.status);

        if (!['approved', 'rejected', 'pending'].includes(nextStatus)) {
          return badRequest(res, 'Status must be approved, rejected or pending.');
        }

        if (nextStatus === 'approved') {
          const vendorOid = (() => {
            const value = String(service.vendorId ?? '');
            return ObjectId.isValid(value) ? new ObjectId(value) : null;
          })();

          if (vendorOid) {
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

        update.status = nextStatus;
        update.reviewedAt = now;
        update.reviewedBy = new ObjectId(String(user._id));
      }

      if (body.isActive !== undefined) {
        const nextActive = Boolean(body.isActive);

        // Free plan limit — approve পথের মতোই নিয়ম: admin-ও free vendor-এর
        // ৩টির বেশি active service করতে পারবে না (vendor নিজে তো পারেই না)।
        const effectiveStatus =
          update.status !== undefined ? update.status : service.status;

        if (nextActive && effectiveStatus === 'approved') {
          const vendorOid = (() => {
            const value = String(service.vendorId ?? '');
            return ObjectId.isValid(value) ? new ObjectId(value) : null;
          })();

          if (vendorOid) {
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

        update.isActive = nextActive;
      }

      await servicesCollection.updateOne(
        { _id: serviceId },
        { $set: update },
      );

      return ok(res, { message: 'Service updated successfully.' });
    } catch (error) {
      serverError(res, error);
    }
  },
);


/**
 * Delete a service
 * - Vendor → শুধু নিজের service
 * - Admin  → যেকোনো service
 */
router.delete(
  '/:id',
  requireAuth,
  requireRole('vendor', 'admin'),
  async (req, res) => {
    try {
      const db = getDB();
      const servicesCollection = db.collection('services');

      const id = req.params.id;

      if (!ObjectId.isValid(id)) {
        return badRequest(res, 'Invalid service ID');
      }

      const serviceId = new ObjectId(id);
      const user = req.user;

      const filter = { _id: serviceId };

      // Vendor নিজের service-র বাইরে কিছু মুছতে পারবে না।
      if (user.role === 'vendor') {
        filter.vendorId = new ObjectId(String(user._id));
      }

      const result = await servicesCollection.deleteOne(filter);

      if (result.deletedCount === 0) {
        return notFound(res, 'Service not found.');
      }

      return ok(res, { message: 'Service deleted successfully.' });
    } catch (error) {
      serverError(res, error);
    }
  },
);


export default router;
