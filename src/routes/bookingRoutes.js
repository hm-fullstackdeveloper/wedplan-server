
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDB } from '../config/db.js';

const router = express.Router();

// Create a new booking
router.post('/', async (req, res) => {
  try {
    const db = getDB();

    const bookingsCollection = db.collection('bookings');
    const servicesCollection = db.collection('services');

    const { serviceId, customerId, eventDate, eventLocation, message } = req.body;

    // Check required fields
    if (!serviceId || !customerId || !eventDate || !eventLocation) {
      return res.status(400).send({
        message: 'Please provide all required fields',
      });
    }

    // Validate IDs
    if (!ObjectId.isValid(serviceId) || !ObjectId.isValid(customerId)) {
      return res.status(400).send({
        message: 'Invalid service or customer ID',
      });
    }

    // Find the service
    const service = await servicesCollection.findOne({
      _id: new ObjectId(serviceId),
      status: 'approved',
      isActive: true,
    });

    if (!service) {
      return res.status(404).send({
        message: 'Service not found or not available',
      });
    }

    // Prevent vendor from booking own service
    if (service.vendorId.toString() === customerId) {
      return res.status(403).send({
        message: 'Vendor cannot book own service',
      });
    }

    // Check existing booking
    const existingBooking = await bookingsCollection.findOne({
      serviceId: new ObjectId(serviceId),
      customerId: new ObjectId(customerId),
      eventDate,
      status: { $in: ['pending', 'accepted'] },
    });

    if (existingBooking) {
      return res.status(409).send({
        message: 'You already have an active booking for this date',
      });
    }

    const bookingData = {
      serviceId: new ObjectId(serviceId),
      vendorId: service.vendorId,
      customerId: new ObjectId(customerId),
      eventDate,
      eventLocation,
      message: message || '',
      status: 'pending',
      createdAt: new Date(),
    };

    const result = await bookingsCollection.insertOne(bookingData);

    res.status(201).send({
      success: true,
      message: 'Booking created successfully!',
      insertedId: result.insertedId,
    });

  } catch (error) {
    res.status(500).send({
      message: 'Failed to create booking',
      error: error.message,
    });
  }
});




// Get bookings by customer or vendor
router.get('/', async (req, res) => {
  try {
    const db = getDB();
    const bookingsCollection = db.collection('bookings');

    const { customerId, vendorId } = req.query;

    if (!customerId && !vendorId) {
      return res.status(400).send({
        message: 'Please provide customerId or vendorId',
      });
    }

    if (
      (customerId && !ObjectId.isValid(customerId)) ||
      (vendorId && !ObjectId.isValid(vendorId))
    ) {
      return res.status(400).send({
        message: 'Invalid user ID',
      });
    }

    const query = {};

    if (customerId) {
      query.customerId = new ObjectId(customerId);
    }

    if (vendorId) {
      query.vendorId = new ObjectId(vendorId);
    }

    const bookings = await bookingsCollection
      .find(query)
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send(bookings);
  } catch (error) {
    res.status(500).send({
      message: 'Failed to get bookings',
      error: error.message,
    });
  }
});




router.patch('/:id', async (req, res) => {
  try {
    const db = getDB();
    const bookingsCollection = db.collection('bookings');

    const { id } = req.params;
    const { status, actorId, actorRole } = req.body;

    // Validate booking ID
    if (!ObjectId.isValid(id) || !ObjectId.isValid(actorId)) {
      return res.status(400).send({
        message: 'Invalid booking or user ID',
      });
    }

    // Validate status
    const allowedStatuses = ['accepted', 'rejected', 'cancelled'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).send({
        message: 'Invalid booking status',
      });
    }

    // Find booking
    const booking = await bookingsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!booking) {
      return res.status(404).send({
        message: 'Booking not found',
      });
    }

    // Only pending bookings can be updated
    if (booking.status !== 'pending') {
      return res.status(400).send({
        message: 'Only pending bookings can be updated',
      });
    }

    // Check vendor permission
    if (actorRole === 'vendor') {
      if (booking.vendorId.toString() !== actorId) {
        return res.status(403).send({
          message: 'You cannot update this booking',
        });
      }

      if (!['accepted', 'rejected'].includes(status)) {
        return res.status(400).send({
          message: 'Vendor can only accept or reject bookings',
        });
      }
    }

    // Check customer permission
    else if (actorRole === 'customer') {
      if (booking.customerId.toString() !== actorId) {
        return res.status(403).send({
          message: 'You cannot update this booking',
        });
      }

      if (status !== 'cancelled') {
        return res.status(400).send({
          message: 'Customer can only cancel bookings',
        });
      }
    } else {
      return res.status(403).send({
        message: 'Invalid user role',
      });
    }

    const result = await bookingsCollection.updateOne(
      {
        _id: new ObjectId(id),
        status: 'pending',
      },
      {
        $set: {
          status,
          updatedAt: new Date(),
        },
      }
    );

    if (result.modifiedCount === 0) {
      return res.status(409).send({
        message: 'Booking status was already changed',
      });
    }

    res.status(200).send({
      success: true,
      message: `Booking ${status} successfully!`,
    });

  } catch (error) {
    res.status(500).send({
      message: 'Failed to update booking',
      error: error.message,
    });
  }
});



export default router;
