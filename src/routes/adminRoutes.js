
import express from 'express';
import { ObjectId } from 'mongodb';
import { getDB } from '../config/db.js';

const router = express.Router();

// Get all pending services
router.get('/services/pending', async (req, res) => {
  try {
    const db = getDB();

    const servicesCollection = db.collection('services');

    const services = await servicesCollection
      .find({ status: 'pending' })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send(services);
  } catch (error) {
    res.status(500).send({
      message: 'Failed to get pending services',
      error: error.message,
    });
  }
});

// Approve or reject a service
router.patch('/services/:id/status', async (req, res) => {
  try {
    const db = getDB();

    const servicesCollection = db.collection('services');

    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: 'Invalid service ID',
      });
    }

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).send({
        message: 'Status must be approved or rejected',
      });
    }

    const result = await servicesCollection.updateOne(
      {
        _id: new ObjectId(id),
        status: 'pending',
      },
      {
        $set: {
          status,
          reviewedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({
        message: 'Pending service not found',
      });
    }

    res.status(200).send({
      success: true,
      message: `Service ${status} successfully!`,
    });
  } catch (error) {
    res.status(500).send({
      message: 'Failed to update service status',
      error: error.message,
    });
  }
});

export default router;
