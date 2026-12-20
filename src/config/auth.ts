import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { MongoClient } from "mongodb";
import { env } from "./env.js";

const client = new MongoClient(env.mongoUri);
export const auth = betterAuth({
  baseURL: env.betterAuthUrl,
  secret: env.betterAuthSecret,
  database: mongodbAdapter(client.db(env.mongoDbName)),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
  },

  user: {
    additionalFields: {
      role: { type: "string", defaultValue: "user" },
      sellerStatus: { type: "string", required: false },
      phone: { type: "string", required: false },
      address: { type: "string", required: false },
      businessName: { type: "string", required: false },
      businessDescription: { type: "string", required: false },
      isBanned: { type: "boolean", defaultValue: false },
    },
  },
});
