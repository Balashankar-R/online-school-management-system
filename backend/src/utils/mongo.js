import { MongoClient } from "mongodb";

let client;
let db;

function getMongoUri() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("Missing MONGODB_URI");
  }
  return uri;
}

export async function getDb() {
  if (db) return db;

  client = new MongoClient(getMongoUri(), {
    maxPoolSize: 20,
    minPoolSize: 0,
    // Avoid IPv4/IPv6 happy-eyeballs issues that break TLS to Atlas on some Node versions.
    autoSelectFamily: false,
    serverSelectionTimeoutMS: 10_000,
    connectTimeoutMS: 10_000,
  });
  await client.connect();

  // If URI includes db name, driver will pick it; otherwise fall back.
  db = client.db() || client.db("school_sis");
  return db;
}

export async function closeMongo() {
  if (client) {
    await client.close();
    client = undefined;
    db = undefined;
  }
}

