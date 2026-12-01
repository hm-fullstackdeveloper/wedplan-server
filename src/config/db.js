
import { MongoClient } from 'mongodb';
import 'dotenv/config';

let client;
let db;
let connectionPromise;

async function connectDB() {
  if (db) {
    return db;
  }

  if (!process.env.MONGO_DB_URI) {
    throw new Error('MONGO_DB_URI is missing!');
  }

  if (!connectionPromise) {
    client = new MongoClient(process.env.MONGO_DB_URI);

    connectionPromise = client
      .connect()
      .then(() => {
        db = client.db(
          process.env.MONGO_DB_NAME || 'wedplan_project'
        );

        console.log('Successfully connected to MongoDB!');

        return db;
      })
      .catch((error) => {
        connectionPromise = null;
        client = null;

        console.error('MongoDB connection failed:', error);
        throw error;
      });
  }

  return connectionPromise;
}

function getDB() {
  if (!db) {
    throw new Error('Database is not connected!');
  }

  return db;
}

export { connectDB, getDB };
