
import { MongoClient } from 'mongodb';
import 'dotenv/config';

const client = new MongoClient(process.env.MONGO_DB_URI);

let db;

async function connectDB() {
  try {
    await client.connect();

    // Client ও server এখন একই database ব্যবহার করে।
    db = client.db(process.env.MONGO_DB_NAME || 'wedplan_project');

    console.log('Successfully connected to MongoDB!');

    return db;
  } catch (error) {
    console.error('MongoDB connection failed:', error);
    throw error;
  }
}

function getDB() {
  if (!db) {
    throw new Error('Database is not connected!');
  }

  return db;
}

export { connectDB, getDB };
