
import express from 'express';
import { getDB } from '../config/db.js';
import { ObjectId } from 'mongodb';
const router = express.Router();

// Get all public services
// শুধুমাত্র approved ও active service পাবলিক লিস্টিং-এ দেখানো হয়।
router.get('/', async (req, res) => {
  try {
    const db = getDB();

    const servicesCollection = db.collection('services');

    const query = { status: 'approved', isActive: true };

    const services = await servicesCollection.find(query).toArray();

    res.status(200).send(services);
  } catch (error) {
    res.status(500).send({
      message: 'Failed to get services',
      error: error.message,
    });
  }
});


// Add a new service
router.post('/', async (req, res) => {
  try {
    const db = getDB();

    const servicesCollection = db.collection('services');

    const serviceData = req.body;

    const result = await servicesCollection.insertOne(serviceData);

    res.status(201).send({
      success: true,
      message: 'Service added successfully!',
      insertedId: result.insertedId,
    });
  } catch (error) {
    res.status(500).send({
      message: 'Failed to add service',
      error: error.message,
    });
  }
});


// Update a service
router.patch('/:id', async (req, res) => {
  try {
    const db = getDB();
    const servicesCollection = db.collection('services');

    const id = req.params.id;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: 'Invalid service ID',
      });
    }

    const updatedData = req.body;

    delete updatedData._id;

    const result = await servicesCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updatedData }
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({
        message: 'Service not found',
      });
    }

    res.status(200).send({
      success: true,
      message: 'Service updated successfully!',
    });
  } catch (error) {
    res.status(500).send({
      message: 'Failed to update service',
      error: error.message,
    });
  }
});


router.delete('/:id', async (req, res) => {
  try {
    const db = getDB();
    const servicesCollection = db.collection('services');

    const id = req.params.id;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: 'Invalid service ID',
      });
    }

    const result = await servicesCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).send({
        message: 'Service not found',
      });
    }

    res.status(200).send({
      success: true,
      message: 'Service deleted successfully!',
    });
  } catch (error) {
    res.status(500).send({
      message: 'Failed to delete service',
      error: error.message,
    });
  }
});


export default router;
