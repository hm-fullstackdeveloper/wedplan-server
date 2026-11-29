
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDB } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { countBookingsByStatus } from '../lib/stats.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  ok,
  serverError,
} from '../lib/http.js';

const router = express.Router();

/**
 * Booking list-এ সম্পর্কিত service/vendor/customer-এর নিরাপদ তথ্য জোড়া লাগানো।
 *
 * Client table-এ প্রতিটি booking-এর সঙ্গে service-এর নাম/ছবি/দাম ও
 * উভয় পক্ষের নাম দেখায় — join এখানে হয় (এক query), projection থাকায়
 * password/token কখনো response-এ যায় না।
 */
async function attachBookingRefs(db, bookings) {
  if (!Array.isArray(bookings) || bookings.length === 0) {
    return [];
  }

  const serviceIds = [];
  const userIds = [];
  const seenServices = new Set();
  const seenUsers = new Set();

  for (const booking of bookings) {
    const serviceId = String(booking?.serviceId ?? '');

    if (ObjectId.isValid(serviceId) && !seenServices.has(serviceId)) {
      seenServices.add(serviceId);
      serviceIds.push(new ObjectId(serviceId));
    }

    for (const raw of [booking?.vendorId, booking?.customerId]) {
      const id = String(raw ?? '');

      if (ObjectId.isValid(id) && !seenUsers.has(id)) {
        seenUsers.add(id);
        userIds.push(new ObjectId(id));
      }
    }
  }

  const [services, users] = await Promise.all([
    serviceIds.length
      ? db
          .collection('services')
          .find({ _id: { $in: serviceIds } })
          .project({
            serviceName: 1,
            images: 1,
            price: 1,
            category: 1,
            _id: 1,
          })
          .toArray()
      : Promise.resolve([]),
    userIds.length
      ? db
          .collection('user')
          .find({ _id: { $in: userIds } })
          .project({ name: 1, businessName: 1, email: 1, _id: 1 })
          .toArray()
      : Promise.resolve([]),
  ]);

  const serviceMap = new Map(
    services.map((service) => [String(service._id), service]),
  );
  const userMap = new Map(users.map((user) => [String(user._id), user]));

  return bookings.map((booking) => ({
    ...booking,
    service: serviceMap.get(String(booking?.serviceId ?? '')) ?? null,
    vendor: userMap.get(String(booking?.vendorId ?? '')) ?? null,
    customer: userMap.get(String(booking?.customerId ?? '')) ?? null,
  }));
}

/**
 * Create a new booking — শুধুমাত্র signed-in customer।
 *
 * customerId কখনো body থেকে নেওয়া হয় না, এসেছে verified session থেকে —
 * তাই কেউ অন্যের নামে booking বানাতে পারবে না।
 */
router.post('/', requireAuth, requireRole('customer'), async (req, res) => {
  try {
    const db = getDB();

    const bookingsCollection = db.collection('bookings');
    const servicesCollection = db.collection('services');

    const customerId = new ObjectId(String(req.user._id));
    const body = req.body;

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return badRequest(res, 'Invalid request body.');
    }

    const { serviceId, eventDate, eventLocation, message } = body;

    // Check required fields
    if (!serviceId || !eventDate || !eventLocation) {
      return badRequest(res, 'Please provide all required fields');
    }

    // Validate IDs
    if (!ObjectId.isValid(String(serviceId))) {
      return badRequest(res, 'Invalid service ID');
    }

    // Find the service
    const service = await servicesCollection.findOne({
      _id: new ObjectId(String(serviceId)),
      status: 'approved',
      isActive: true,
    });

    if (!service) {
      return notFound(res, 'Service not found or not available');
    }

    // Prevent vendor from booking own service
    if (String(service.vendorId) === String(customerId)) {
      return forbidden(res, 'You cannot book your own service.');
    }

    // Duplicate booking prevention
    const existingBooking = await bookingsCollection.findOne({
      serviceId: new ObjectId(String(serviceId)),
      customerId,
      eventDate: typeof eventDate === 'string' ? eventDate : String(eventDate),
      status: { $in: ['pending', 'accepted'] },
    });

    if (existingBooking) {
      return conflict(
        res,
        'You already have an active booking for this service on this date.',
      );
    }

    const now = new Date();

    const bookingData = {
      serviceId: new ObjectId(String(serviceId)),
      vendorId: service.vendorId,
      customerId,
      eventDate: typeof eventDate === 'string' ? eventDate : String(eventDate),
      eventLocation:
        typeof eventLocation === 'string' ? eventLocation : String(eventLocation),
      message: message ? String(message).slice(0, 1000) : '',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    const result = await bookingsCollection.insertOne(bookingData);

    return ok(
      res,
      {
        id: String(result.insertedId),
        message: 'Booking request sent to the vendor.',
      },
      201,
    );
  } catch (error) {
    serverError(res, error);
  }
});


/**
 * Get bookings — identity সবসময় session থেকে আসে।
 * - Customer → শুধু নিজের bookings
 * - Vendor   → শুধু নিজের services-এর bookings
 * - Admin    → সব (ঐচ্ছিক filter চালানো যায়)
 *
 * অন্য কেউ অন্যের id দিলে 403 — query কখনো trusted হয় না।
 */
router.get('/', requireAuth, async (req, res) => {
  try {
    const db = getDB();
    const bookingsCollection = db.collection('bookings');

    const user = req.user;
    const query = {};

    const requestedCustomerId =
      typeof req.query.customerId === 'string' ? req.query.customerId.trim() : '';
    const requestedVendorId =
      typeof req.query.vendorId === 'string' ? req.query.vendorId.trim() : '';

    if (user.role === 'customer') {
      if (requestedCustomerId && requestedCustomerId !== String(user._id)) {
        return forbidden(res, 'You can only view your own bookings.');
      }

      query.customerId = new ObjectId(String(user._id));
    } else if (user.role === 'vendor') {
      if (requestedVendorId && requestedVendorId !== String(user._id)) {
        return forbidden(res, 'You can only view bookings for your own services.');
      }

      query.vendorId = new ObjectId(String(user._id));
    } else {
      // Admin — নিজের request-এ দেওয়া filter ব্যবহার করা হয়।
      if (requestedCustomerId) {
        if (!ObjectId.isValid(requestedCustomerId)) {
          return badRequest(res, 'Invalid customer ID');
        }
        query.customerId = new ObjectId(requestedCustomerId);
      }

      if (requestedVendorId) {
        if (!ObjectId.isValid(requestedVendorId)) {
          return badRequest(res, 'Invalid vendor ID');
        }
        query.vendorId = new ObjectId(requestedVendorId);
      }
    }

    const bookings = await bookingsCollection
      .find(query)
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send(await attachBookingRefs(db, bookings));
  } catch (error) {
    serverError(res, error);
  }
});


/**
 * Booking counts — identity আবারও session থেকে, ঠিক GET / এর মতোই scope।
 * Dashboard-এর pending/accepted/accepted stat card এটা ব্যবহার করে।
 */
router.get('/counts', requireAuth, async (req, res) => {
  try {
    const user = req.user;
    const match = {};

    if (user.role === 'customer') {
      match.customerId = new ObjectId(String(user._id));
    } else if (user.role === 'vendor') {
      match.vendorId = new ObjectId(String(user._id));
    }

    res.status(200).send(await countBookingsByStatus(match));
  } catch (error) {
    serverError(res, error);
  }
});


/**
 * Booking status update — actor কখনো body থেকে আসে না।
 * - Customer → শুধু নিজের pending booking cancel
 * - Vendor   → শুধু নিজের service-এর pending booking accept/reject
 * - Admin    → কোনো status change করতে পারবে না (assignment অনুযায়ী
 *              status পরিবর্তন কেবল দুই পক্ষের মধ্যে)
 */
router.patch(
  '/:id',
  requireAuth,
  requireRole('customer', 'vendor'),
  async (req, res) => {
    try {
      const db = getDB();
      const bookingsCollection = db.collection('bookings');

      const { id } = req.params;
      const user = req.user;

      if (!ObjectId.isValid(id)) {
        return badRequest(res, 'Invalid booking ID');
      }

      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? req.body
          : {};

      // Client `action` পাঠায়; পুরনো `status` payload-ও চলবে।
      let action = typeof body.action === 'string' ? body.action : '';

      if (!action && typeof body.status === 'string') {
        action =
          body.status === 'accepted'
            ? 'accept'
            : body.status === 'rejected'
              ? 'reject'
              : body.status === 'cancelled'
                ? 'cancel'
                : '';
      }

      const booking = await bookingsCollection.findOne({
        _id: new ObjectId(id),
      });

      if (!booking) {
        return notFound(res, 'Booking not found');
      }

      const now = new Date();

      // ── Customer: শুধু নিজের booking cancel ───────────────────────
      if (user.role === 'customer') {
        if (action !== 'cancel') {
          return forbidden(res, 'Customers can only cancel their own bookings.');
        }

        const customerId = new ObjectId(String(user._id));

        if (booking.customerId.toString() !== String(customerId)) {
          return notFound(res, 'Booking not found');
        }

        if (booking.status !== 'pending') {
          return conflict(res, 'Only pending bookings can be cancelled.');
        }

        const result = await bookingsCollection.updateOne(
          { _id: new ObjectId(id), customerId, status: 'pending' },
          { $set: { status: 'cancelled', updatedAt: now } },
        );

        if (result.modifiedCount === 0) {
          return conflict(res, 'Booking status was already changed.');
        }

        return ok(res, { message: 'Booking cancelled.' });
      }

      // ── Vendor: শুধু নিজের service-এর booking accept/reject ────────
      if (action !== 'accept' && action !== 'reject') {
        return forbidden(res, 'Vendors can only accept or reject bookings.');
      }

      const vendorId = new ObjectId(String(user._id));

      if (booking.vendorId.toString() !== String(vendorId)) {
        return notFound(res, 'Booking not found');
      }

      if (booking.status !== 'pending') {
        return conflict(res, 'Only pending bookings can be accepted or rejected.');
      }

      const nextStatus = action === 'accept' ? 'accepted' : 'rejected';

      const result = await bookingsCollection.updateOne(
        { _id: new ObjectId(id), vendorId, status: 'pending' },
        { $set: { status: nextStatus, updatedAt: now } },
      );

      if (result.modifiedCount === 0) {
        return conflict(res, 'Booking status was already changed.');
      }

      return ok(res, { message: `Booking ${nextStatus}.` });
    } catch (error) {
      serverError(res, error);
    }
  },
);


export default router;
