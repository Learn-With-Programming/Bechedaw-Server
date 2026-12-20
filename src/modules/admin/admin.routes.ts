import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok } from "../../utils/response.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/rbac.js";
import { User } from "../users/user.model.js";
import { Listing } from "../listings/listing.model.js";
import { Order } from "../orders/order.model.js";
import { Payment } from "../payments/payment.model.js";
import { SellerApplication } from "../applications/application.model.js";
import { ApiError } from "../../utils/ApiError.js";

const router = Router();

router.use(requireAuth, requireRole("admin"));

// ---- Users management ----
router.get("/users", asyncHandler(async (req, res) => {
  const { q, role } = req.query as { q?: string; role?: string };
  const filter: any = {};
  if (role) filter.role = role;
  if (q) filter.$or = [{ name: { $regex: q, $options: "i" } }, { email: { $regex: q, $options: "i" } }];
  const users = await User.find(filter).sort({ createdAt: -1 });
  return ok(res, users);
}));

router.patch("/users/:id/ban", asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, "User not found");
  if (user.role === "admin") throw new ApiError(400, "Cannot ban an admin");
  user.isBanned = !user.isBanned;
  await user.save();
  return ok(res, user, user.isBanned ? "User banned" : "User unbanned");
}));

router.patch("/users/:id/promote-seller", asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, "User not found");
  user.role = "seller";
  user.sellerStatus = "approved";
  await user.save();
  return ok(res, user, "User promoted to approved seller");
}));

router.get("/users/:id/orders", asyncHandler(async (req, res) => {
  const orders = await Order.find({ buyerId: req.params.id }).populate("listingId", "title price").sort({ createdAt: -1 });
  return ok(res, orders);
}));

// ---- Sellers management ----
router.get("/sellers", asyncHandler(async (req, res) => {
  const { status } = req.query as { status?: string };
  const filter: any = { role: "seller" };
  if (status) filter.sellerStatus = status;
  const sellers = await User.find(filter).sort({ createdAt: -1 });
  return ok(res, sellers);
}));

router.patch("/sellers/:id/status", asyncHandler(async (req, res) => {
  const { sellerStatus } = req.body as { sellerStatus?: string };
  if (!sellerStatus || !["pending", "approved", "rejected"].includes(sellerStatus)) {
    throw new ApiError(400, "Invalid sellerStatus");
  }
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, "Seller not found");
  user.role = "seller";
  user.sellerStatus = sellerStatus as any;
  await user.save();
  return ok(res, user, "Seller status updated");
}));

router.get("/sellers/:id/listings", asyncHandler(async (req, res) => {
  const listings = await Listing.find({ sellerId: req.params.id }).sort({ createdAt: -1 });
  return ok(res, listings);
}));

router.get("/sellers/:id/sales", asyncHandler(async (req, res) => {
  const orders = await Order.find({ sellerId: req.params.id }).populate("listingId", "title").sort({ createdAt: -1 });
  return ok(res, orders);
}));

// ---- Listings management ----
router.get("/listings", asyncHandler(async (req, res) => {
  const { status, q } = req.query as { status?: string; q?: string };
  const filter: any = {};
  if (status) filter.status = status;
  if (q) filter.title = { $regex: q, $options: "i" };
  const listings = await Listing.find(filter).populate("sellerId", "name email").populate("categoryId", "name").sort({ createdAt: -1 });
  return ok(res, listings);
}));

router.patch("/listings/:id/moderate", asyncHandler(async (req, res) => {
  const { status, isFeatured } = req.body as { status?: string; isFeatured?: boolean };
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ApiError(404, "Listing not found");
  if (status) {
    if (!["pending", "approved", "rejected", "sold", "active"].includes(status)) throw new ApiError(400, "Invalid status");
    listing.status = status as any;
  }
  if (typeof isFeatured === "boolean") listing.isFeatured = isFeatured;
  await listing.save();
  return ok(res, listing, "Listing updated");
}));

router.delete("/listings/:id", asyncHandler(async (req, res) => {
  const listing = await Listing.findByIdAndDelete(req.params.id);
  if (!listing) throw new ApiError(404, "Listing not found");
  return ok(res, null, "Listing removed");
}));

// ---- Orders / transactions ----
router.get("/transactions", asyncHandler(async (_req, res) => {
  const payments = await Payment.find()
    .populate({ path: "orderId", populate: [{ path: "buyerId", select: "name email" }, { path: "sellerId", select: "name email" }, { path: "listingId", select: "title" }] })
    .sort({ createdAt: -1 });
  return ok(res, payments);
}));

// ---- Analytics (aggregation pipelines) ----
router.get("/stats/overview", asyncHandler(async (_req, res) => {
  const [totalUsers, totalSellers, pendingSellers, totalListings, activeListings, pendingListings, soldListings, orderAgg, revenueAgg] = await Promise.all([
    User.countDocuments({ role: "user" }),
    User.countDocuments({ role: "seller" }),
    User.countDocuments({ role: "seller", sellerStatus: "pending" }),
    Listing.countDocuments(),
    Listing.countDocuments({ status: { $in: ["approved", "active"] } }),
    Listing.countDocuments({ status: "pending" }),
    Listing.countDocuments({ status: "sold" }),
    Order.countDocuments(),
    Payment.aggregate([{ $match: { status: "paid" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
  ]);

  return ok(res, {
    totalUsers,
    totalSellers,
    pendingSellers,
    totalListings,
    activeListings,
    pendingListings,
    soldListings,
    totalOrders: orderAgg,
    totalRevenue: revenueAgg[0]?.total || 0,
  });
}));

router.get("/stats/monthly-orders", asyncHandler(async (_req, res) => {
  const data = await Order.aggregate([
    { $group: { _id: { y: { $year: "$createdAt" }, m: { $month: "$createdAt" } }, orders: { $sum: 1 }, revenue: { $sum: "$amount" } } },
    { $sort: { "_id.y": 1, "_id.m": 1 } },
    { $project: { _id: 0, year: "$_id.y", month: "$_id.m", orders: 1, revenue: 1 } },
  ]);
  return ok(res, data);
}));

router.get("/stats/monthly-revenue", asyncHandler(async (_req, res) => {
  const data = await Payment.aggregate([
    { $match: { status: "paid" } },
    { $group: { _id: { y: { $year: "$createdAt" }, m: { $month: "$createdAt" } }, revenue: { $sum: "$amount" }, transactions: { $sum: 1 } } },
    { $sort: { "_id.y": 1, "_id.m": 1 } },
    { $project: { _id: 0, year: "$_id.y", month: "$_id.m", revenue: 1, transactions: 1 } },
  ]);
  return ok(res, data);
}));

router.get("/stats/listing-status", asyncHandler(async (_req, res) => {
  const data = await Listing.aggregate([
    { $group: { _id: "$status", count: { $sum: 1 } } },
    { $project: { _id: 0, status: "$_id", count: 1 } },
  ]);
  return ok(res, data);
}));

router.get("/stats/popular-categories", asyncHandler(async (_req, res) => {
  const data = await Listing.aggregate([
    { $group: { _id: "$categoryId", listings: { $sum: 1 } } },
    { $sort: { listings: -1 } },
    { $limit: 8 },
    { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
    { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
    { $project: { _id: 0, categoryId: "$_id", name: "$category.name", listings: 1 } },
  ]);
  return ok(res, data);
}));

router.get("/stats/seller-applications", asyncHandler(async (_req, res) => {
  const [counts, trends] = await Promise.all([
    SellerApplication.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    SellerApplication.aggregate([
      { $group: { _id: { y: { $year: "$createdAt" }, m: { $month: "$createdAt" }, status: "$status" }, count: { $sum: 1 } } },
      { $sort: { "_id.y": 1, "_id.m": 1 } },
    ]),
  ]);
  return ok(res, { counts, trends });
}));

router.get("/stats/per-seller", asyncHandler(async (_req, res) => {
  const data = await Order.aggregate([
    { $match: { paymentStatus: "paid" } },
    { $group: { _id: "$sellerId", totalOrders: { $sum: 1 }, totalRevenue: { $sum: "$amount" } } },
    { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "seller" } },
    { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
    { $project: { _id: 0, sellerId: "$_id", name: "$seller.name", email: "$seller.email", totalOrders: 1, totalRevenue: 1 } },
    { $sort: { totalRevenue: -1 } },
    { $limit: 20 },
  ]);
  return ok(res, data);
}));

export default router;
