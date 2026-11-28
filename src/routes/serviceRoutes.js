
import express from 'express';
import { getDB } from '../config/db.js';
import { ObjectId } from 'mongodb';
const router = express.Router();

// ইউজারের টাইপ করা text সরাসরি regex হিসেবে ব্যবহার না করার জন্য।
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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

    const services = await servicesCollection
      .find(query)
      .sort(getSort(req.query.sort))
      .toArray();

    res.status(200).send(services);
  } catch (error) {
    res.status(500).send({
      message: 'Failed to get services',
      error: error.message,
    });
  }
});

/**
 * ?sort=price_asc | price_desc | newest
 * অচেনা বা খালি মান হলে নতুন আগে দেখানো হয় (default)।
 */
function getSort(sortParam) {
  const value = typeof sortParam === 'string' ? sortParam.trim() : '';

  if (value === 'price_asc') {
    return { price: 1 };
  }

  if (value === 'price_desc') {
    return { price: -1 };
  }

  return { createdAt: -1 };
}


// Get a single public service by its database id
router.get('/:id', async (req, res) => {
  try {
    const db = getDB();

    const servicesCollection = db.collection('services');
    const usersCollection = db.collection('user');

    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: 'Invalid service ID',
      });
    }

    // শুধু approved ও active service বিস্তারিত দেখা যায়।
    const service = await servicesCollection.findOne({
      _id: new ObjectId(id),
      status: 'approved',
      isActive: true,
    });

    if (!service) {
      return res.status(404).send({
        message: 'Service not found',
      });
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
    res.status(500).send({
      message: 'Failed to get service',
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
