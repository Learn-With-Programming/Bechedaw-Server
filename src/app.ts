import express from "express";
import cors from "cors";
import { createRequire } from "node:module";
import type { RequestHandler } from "express";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/error.js";
import authRoutes from "./modules/auth/auth.routes.js";
import betterAuthRoutes from "./modules/auth/betterauth.routes.js";
import userRoutes from "./modules/users/user.routes.js";
import categoryRoutes from "./modules/categories/category.routes.js";
import listingRoutes from "./modules/listings/listing.routes.js";
import orderRoutes from "./modules/orders/order.routes.js";
import paymentRoutes from "./modules/payments/payment.routes.js";
import reviewRoutes from "./modules/reviews/review.routes.js";
import applicationRoutes from "./modules/applications/application.routes.js";
import adminRoutes from "./modules/admin/admin.routes.js";
import aiRoutes from "./modules/ai/ai.routes.js";

// Helmet publishes separate ESM/CJS entry points. Vercel's build resolves the
// CommonJS side, where a default import is typed as a namespace instead of the
// callable factory. Loading it explicitly through CommonJS avoids that mismatch.
const require = createRequire(import.meta.url);
const helmet = require("helmet") as () => RequestHandler;

export const createApp = () => {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.clientUrl, credentials: true }));
  app.use((req, res, next) => {
    if (req.originalUrl === "/api/payments/webhook") return next();
    express.json({ limit: "2mb" })(req, res, next);
  });
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use(morgan("dev"));

  app.get("/", (_req, res) => {
    res.json({
      success: true,
      name: "Bechedaw API",
      message: "Bechedaw marketplace backend is running.",
      health: "/api/health",
    });
  });

  // On serverless platforms the app is imported as the handler, not started via
  // server.ts. Ensure the database is connected before the first request.
  app.use(async (_req, _res, next) => {
    try {
      await connectDB();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({ success: true, message: "Bechedaw API is running" });
  });

  app.use("/api/auth/better", betterAuthRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/categories", categoryRoutes);
  app.use("/api/listings", listingRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/payments", paymentRoutes);
  app.use("/api/reviews", reviewRoutes);
  app.use("/api/applications", applicationRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/ai", aiRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
};

// Vercel's Express framework detection uses this file as the entry point and
// requires a default export that is a callable Express app.
const app = createApp();
export default app;
