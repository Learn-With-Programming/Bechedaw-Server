import mongoose from "mongoose";
import { env } from "./env.js";

let connectionPromise: Promise<void> | null = null;

// Reuse a single connection promise. This is important on serverless platforms,
// where the module may be evaluated once and then handle many requests.
export const connectDB = (): Promise<void> => {
  if (!connectionPromise) {
    mongoose.set("strictQuery", true);
    connectionPromise = mongoose
      .connect(env.mongoUri, { dbName: env.mongoDbName })
      .then(() => {
        console.log(`MongoDB connected (db: ${env.mongoDbName})`);
      })
      .catch((err) => {
        connectionPromise = null;
        throw err;
      });
  }
  return connectionPromise;
};
