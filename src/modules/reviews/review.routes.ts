import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok, created } from "../../utils/response.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/rbac.js";
import { validate } from "../../middleware/validate.js";
import { z } from "zod";
import { Review } from "./review.model.js";
import { Order } from "../orders/order.model.js";
import { ApiError } from "../../utils/ApiError.js";

const router = Router();

const createReviewSchema = z.object({
  body: z.object({
    orderId: z.string().min(1),
    rating: z.number().int().min(1).max(5),
    comment: z.string().min(3).max(1000),
  }),
});

// Create review (buyer, delivered order only, one per order)
router.post("/", requireAuth, validate(createReviewSchema), asyncHandler(async (req, res) => {
  const order = await Order.findById(req.body.orderId);
  if (!order) throw new ApiError(404, "Order not found");
  if (String(order.buyerId) !== req.user!.id) throw new ApiError(403, "You can only review your own orders");
  if (order.status !== "delivered") throw new ApiError(400, "You can only review delivered orders");

  const exists = await Review.findOne({ orderId: order._id });
  if (exists) throw new ApiError(409, "You have already reviewed this order");

  const review = await Review.create({
    orderId: order._id,
    reviewerId: req.user!.id,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating: req.body.rating,
    comment: req.body.comment,
  });
  return created(res, review, "Review submitted");
}));

// Public: reviews for a seller
router.get("/seller/:sellerId", asyncHandler(async (req, res) => {
  const reviews = await Review.find({ sellerId: req.params.sellerId })
    .populate("reviewerId", "name profileImage")
    .populate("listingId", "title")
    .sort({ createdAt: -1 });
  return ok(res, reviews);
}));

// Current user's reviews
router.get("/my", requireAuth, asyncHandler(async (req, res) => {
  const reviews = await Review.find({ reviewerId: req.user!.id })
    .populate("listingId", "title images")
    .populate("sellerId", "name")
    .sort({ createdAt: -1 });
  return ok(res, reviews);
}));

// Admin: all reviews
router.get("/", requireAuth, requireRole("admin"), asyncHandler(async (_req, res) => {
  const reviews = await Review.find()
    .populate("reviewerId", "name email")
    .populate("sellerId", "name email")
    .populate("listingId", "title")
    .sort({ createdAt: -1 });
  return ok(res, reviews);
}));

// Admin: delete abusive review
router.delete("/:id", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const review = await Review.findByIdAndDelete(req.params.id);
  if (!review) throw new ApiError(404, "Review not found");
  return ok(res, null, "Review removed");
}));

export default router;
