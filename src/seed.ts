import dotenv from "dotenv";
dotenv.config();
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { env } from "./config/env.js";
import { User } from "./modules/users/user.model.js";

const run = async () => {
  await mongoose.connect(env.mongoUri, { dbName: env.mongoDbName });
  console.log(`Connected for seeding (db: ${env.mongoDbName})`);

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const name = process.env.ADMIN_NAME?.trim();
  const plainPassword = process.env.ADMIN_PASSWORD;

  if (!email || !name || !plainPassword) {
    throw new Error(
      "Missing required admin credentials. Set ADMIN_EMAIL, ADMIN_NAME, and ADMIN_PASSWORD in server/.env before running seed."
    );
  }

  const existing = await User.findOne({ email });
  if (existing) {
   
    const updates: Record<string, unknown> = {};
    if (existing.role !== "admin") updates.role = "admin";
    if (existing.isBanned) updates.isBanned = false;
    if (!existing.name) updates.name = name;
    if (Object.keys(updates).length > 0) {
      await User.updateOne({ _id: existing._id }, { $set: updates });
      console.log("Updated existing admin:", email);
    } else {
      console.log("Admin already exists:", email);
    }
  } else {
    const password = await bcrypt.hash(plainPassword, 10);
    await User.create({
      name,
      email,
      password,
      role: "admin",
      isBanned: false,
    });
    console.log("Created admin:", email);
  }

  console.log("Seed complete (no static demo data).");
  console.log("Admin:", email);
  await mongoose.disconnect();
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
