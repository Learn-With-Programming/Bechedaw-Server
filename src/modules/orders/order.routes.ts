import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok, created, paginated } from "../../utils/response.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/rbac.js";
import { Order } from "./order.model.js";
import { Listing } from "../listings/listing.model.js";
import { ApiError } from "../../utils/ApiError.js";
import { z } from "zod";
import { validate } from "../../middleware/validate.js";

const router = Router();

const createOrderSchema = z.object({
  body: z.object({
    listingId: z.string().min(1),
    shippingAddress: z.string().min(5, "Shipping address is required"),
  }),
});

const statusSchema = z.object({
  body: z.object({
    status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"]),
  }),
});

// Create order (buyer). Amount is always taken from DB listing price.
router.post("/", requireAuth, validate(createOrderSchema), asyncHandler(async (req, res) => {
  const listing = await Listing.findById(req.body.listingId);
  if (!listing) throw new ApiError(404, "Listing not found");
  if (!["approved", "active"].includes(listing.status)) {
    throw new ApiError(400, "This listing is not available for purchase");
  }
  if (String(listing.sellerId) === req.user!.id) {
    throw new ApiError(400, "You cannot purchase your own listing");
  }

  // Prevent duplicate active order for same listing by same buyer
  const existing = await Order.findOne({
    buyerId: req.user!.id,
    listingId: listing._id,
    status: { $in: ["pending", "confirmed", "shipped"] },
  });
  if (existing) throw new ApiError(400, "You already have an active order for this listing");

  const order = await Order.create({
    buyerId: req.user!.id,
    sellerId: listing.sellerId,
    listingId: listing._id,
    amount: listing.price, // server-side authority
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress: req.body.shippingAddress,
  });

  return created(res, order, "Order created. Please complete payment.");
}));

// Buyer: my orders
router.get("/my", requireAuth, asyncHandler(async (req, res) => {
  const orders = await Order.find({ buyerId: req.user!.id })
    .populate("listingId", "title images price condition location")
    .populate("sellerId", "name profileImage businessName")
    .sort({ createdAt: -1 });
  return ok(res, orders);
}));

// Seller: orders received (sales)
router.get("/seller", requireAuth, asyncHandler(async (req, res) => {
  if (req.user!.role !== "seller" && req.user!.role !== "admin") {
    throw new ApiError(403, "Seller access required");
  }
  const filter = req.user!.role === "admin" ? {} : { sellerId: req.user!.id };
  const orders = await Order.find(filter)
    .populate("listingId", "title images price")
    .populate("buyerId", "name email profileImage phone address")
    .sort({ createdAt: -1 });
  return ok(res, orders);
}));

// Admin: all orders
router.get("/", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const { status, paymentStatus, q, page = "1", limit = "20" } = req.query as Record<string, string>;
  const filter: any = {};
  if (status) filter.status = status;
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  // simple q support by id lookup handled client-side/admin; keep minimal
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const [items, total] = await Promise.all([
    Order.find(filter)
      .populate("listingId", "title images price")
      .populate("buyerId", "name email")
      .populate("sellerId", "name email businessName")
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum),
    Order.countDocuments(filter),
  ]);
  return paginated(res, items, { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) });
}));

// Order detail (buyer, seller, or admin)
router.get("/:id", requireAuth, asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate("listingId", "title images price condition location categoryId")
    .populate("buyerId", "name email profileImage phone address")
    .populate("sellerId", "name email profileImage businessName phone");
  if (!order) throw new ApiError(404, "Order not found");
  const uid = req.user!.id;
  const isParty = String(order.buyerId?._id || order.buyerId) === uid || String(order.sellerId?._id || order.sellerId) === uid;
  if (!isParty && req.user!.role !== "admin") throw new ApiError(403, "Access denied");
  return ok(res, order);
}));

// Update order status with role-aware transitions
router.patch("/:id/status", requireAuth, validate(statusSchema), asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, "Order not found");
  const uid = req.user!.id;
  const isBuyer = String(order.buyerId) === uid;
  const isSeller = String(order.sellerId) === uid;
  const isAdmin = req.user!.role === "admin";
  const next = req.body.status as string;

  const allowed =
    (isAdmin) ||
    (isSeller && ["shipped", "cancelled"].includes(next) && ["confirmed", "pending"].includes(order.status)) ||
    (isBuyer && next === "delivered" && order.status === "shipped") ||
    (isBuyer && next === "cancelled" && ["pending"].includes(order.status) && order.paymentStatus !== "paid");

  if (!allowed) throw new ApiError(403, "You are not allowed to perform this status transition");

  // Guard: cannot mark delivered unless paid/confirmed flow makes sense
  if (next === "delivered" && order.paymentStatus !== "paid" && !isAdmin) {
    throw new ApiError(400, "Order must be paid before delivery confirmation");
  }

  order.status = next as any;
  if (next === "cancelled" && order.paymentStatus === "paid") {
    // admin-driven cancel after payment should be refunded flow marker
    order.paymentStatus = "refunded";
  }
  await order.save();

  // mark listing as sold when delivered
  if (next === "delivered") {
    await Listing.findByIdAndUpdate(order.listingId, { status: "sold" });
  }
  // if cancelled and not paid, make listing available again
  if (next === "cancelled") {
    const listing = await Listing.findById(order.listingId);
    if (listing && listing.status === "sold") {
      listing.status = "approved";
      await listing.save();
    }
  }

  return ok(res, order, "Order status updated");
}));

export default router;
