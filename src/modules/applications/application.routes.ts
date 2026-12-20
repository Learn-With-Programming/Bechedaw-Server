import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok, created } from "../../utils/response.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/rbac.js";
import { validate } from "../../middleware/validate.js";
import { z } from "zod";
import { SellerApplication } from "./application.model.js";
import { User } from "../users/user.model.js";
import { ApiError } from "../../utils/ApiError.js";

const router = Router();

const applySchema = z.object({
  body: z.object({
    businessName: z.string().min(2),
    businessDescription: z.string().min(10),
    nidOrDocument: z.string().min(3, "NID/Document reference is required"),
  }),
});

const reviewSchema = z.object({
  body: z.object({
    status: z.enum(["approved", "rejected"]),
  }),
});

// User: submit seller application (become a seller)
router.post("/", requireAuth, validate(applySchema), asyncHandler(async (req, res) => {
  const user = await User.findById(req.user!.id);
  if (!user) throw new ApiError(404, "User not found");
  if (user.role === "seller" && user.sellerStatus === "approved") {
    throw new ApiError(400, "You are already an approved seller");
  }
  const existingPending = await SellerApplication.findOne({ userId: user._id, status: "pending" });
  if (existingPending) throw new ApiError(400, "You already have a pending application");

  const app = await SellerApplication.create({
    userId: user._id,
    businessName: req.body.businessName,
    businessDescription: req.body.businessDescription,
    nidOrDocument: req.body.nidOrDocument,
    status: "pending",
  });

  // mark user as seller pending (so role reflects intent) while keeping approval gate
  if (user.role === "user") {
    user.role = "seller";
    user.sellerStatus = "pending";
    user.businessName = req.body.businessName;
    user.businessDescription = req.body.businessDescription;
    await user.save();
  }

  return created(res, app, "Seller application submitted");
}));

// User: my application(s)
router.get("/mine", requireAuth, asyncHandler(async (req, res) => {
  const apps = await SellerApplication.find({ userId: req.user!.id }).sort({ createdAt: -1 });
  return ok(res, apps);
}));

// Admin: list applications
router.get("/", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const { status } = req.query as { status?: string };
  const filter: any = {};
  if (status) filter.status = status;
  const apps = await SellerApplication.find(filter)
    .populate("userId", "name email profileImage role sellerStatus")
    .sort({ createdAt: -1 });
  return ok(res, apps);
}));

// Admin: approve/reject
router.patch("/:id/review", requireAuth, requireRole("admin"), validate(reviewSchema), asyncHandler(async (req, res) => {
  const app = await SellerApplication.findById(req.params.id);
  if (!app) throw new ApiError(404, "Application not found");
  if (app.status !== "pending") throw new ApiError(400, "Application already reviewed");

  app.status = req.body.status;
  app.reviewedBy = req.user!._id;
  app.reviewedAt = new Date();
  await app.save();

  const user = await User.findById(app.userId);
  if (user) {
    if (app.status === "approved") {
      user.role = "seller";
      user.sellerStatus = "approved";
      user.businessName = app.businessName;
      user.businessDescription = app.businessDescription;
    } else {
      // rejection: keep as user (or seller rejected) per spec "On rejection, the user stays as a user..."
      user.role = "user";
      user.sellerStatus = "rejected";
    }
    await user.save();
  }

  return ok(res, app, `Application ${app.status}`);
}));

export default router;
