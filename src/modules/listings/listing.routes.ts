import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok, created, paginated } from "../../utils/response.js";
import { Listing } from "./listing.model.js";
import { requireAuth, optionalAuth } from "../../middleware/auth.js";
import { requireApprovedSeller, requireRole } from "../../middleware/rbac.js";
import { validate } from "../../middleware/validate.js";
import { z } from "zod";
import { ApiError } from "../../utils/ApiError.js";
import { Order } from "../orders/order.model.js";

const router = Router();

const createListingSchema = z.object({
  body: z.object({
    title: z.string().min(3),
    description: z.string().min(10),
    images: z.array(z.string().url()).min(1, "At least one image is required"),
    price: z.number().positive("Price must be greater than 0"),
    categoryId: z.string().min(1),
    condition: z.enum(["new", "like-new", "used", "refurbished"]),
    location: z.string().min(2),
  }),
});

// Public: browse listings with search/filter/sort/pagination (backend-driven)
router.get("/", asyncHandler(async (req, res) => {
  const {
    q, category, minPrice, maxPrice, condition, location,
    sort = "newest", page = "1", limit = "12", status = "approved", featured,
  } = req.query as Record<string, string>;

  const filter: any = {};
  // Public listing visibility: approved or active (and not sold/rejected/pending)
  const publicStatuses = ["approved", "active"];
  filter.status = status && publicStatuses.includes(status) ? status : { $in: publicStatuses };
  // allow admin override via separate endpoint; here we keep public safe

  if (q) {
    filter.$or = [
      { title: { $regex: q, $options: "i" } },
      { description: { $regex: q, $options: "i" } },
    ];
  }
  if (category) filter.categoryId = category;
  if (condition) filter.condition = condition;
  if (location) filter.location = { $regex: location, $options: "i" };
  if (featured === "true") filter.isFeatured = true;
  if (minPrice || maxPrice) {
    filter.price = {};
    if (minPrice) filter.price.$gte = Number(minPrice);
    if (maxPrice) filter.price.$lte = Number(maxPrice);
  }

  const sortMap: Record<string, any> = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    popular: { views: -1 },
  };
  const sortBy = sortMap[sort] || sortMap.newest;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 12));
  const skip = (pageNum - 1) * limitNum;

  const [items, total] = await Promise.all([
    Listing.find(filter)
      .populate("categoryId", "name")
      .populate("sellerId", "name profileImage businessName")
      .sort(sortBy)
      .skip(skip)
      .limit(limitNum),
    Listing.countDocuments(filter),
  ]);

  return paginated(res, items, {
    total,
    page: pageNum,
    limit: limitNum,
    totalPages: Math.ceil(total / limitNum),
  });
}));

// Public: single listing (increments views)
router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const listing = await Listing.findByIdAndUpdate(
    req.params.id,
    { $inc: { views: 1 } },
    { new: true }
  )
    .populate("categoryId", "name description image")
    .populate("sellerId", "name profileImage businessName businessDescription createdAt");
  if (!listing) throw new ApiError(404, "Listing not found");
  // Only expose non-public listings to owner/admin
  const isPublic = ["approved", "active", "sold"].includes(listing.status);
  const isOwner = req.user && String(listing.sellerId?._id || listing.sellerId) === req.user.id;
  const isAdmin = req.user?.role === "admin";
  if (!isPublic && !isOwner && !isAdmin) throw new ApiError(404, "Listing not found");
  return ok(res, listing);
}));

// Seller: my listings
router.get("/seller/mine", requireAuth, requireApprovedSeller, asyncHandler(async (req, res) => {
  const listings = await Listing.find({ sellerId: req.user!.id })
    .populate("categoryId", "name")
    .sort({ createdAt: -1 });
  return ok(res, listings);
}));

// Seller: create listing (goes to pending)
router.post("/", requireAuth, requireApprovedSeller, validate(createListingSchema), asyncHandler(async (req, res) => {
  const listing = await Listing.create({
    ...req.body,
    sellerId: req.user!.id,
    status: "pending",
    isFeatured: false,
    views: 0,
  });
  return created(res, listing, "Listing submitted for admin approval");
}));

// Seller: update own listing
router.patch("/:id", requireAuth, requireApprovedSeller, asyncHandler(async (req, res) => {
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ApiError(404, "Listing not found");
  if (String(listing.sellerId) !== req.user!.id && req.user!.role !== "admin") {
    throw new ApiError(403, "You can only edit your own listings");
  }
  // prevent price manipulation / unsafe status changes by seller
  const allowed = ["title", "description", "images", "price", "categoryId", "condition", "location"] as const;
  for (const key of allowed) {
    if (req.body[key] !== undefined) (listing as any)[key] = req.body[key];
  }
  // If it was rejected/approved and seller edits, push back to pending for re-review (safe default)
  if (req.user!.role !== "admin" && ["approved", "active", "rejected"].includes(listing.status)) {
    listing.status = "pending";
  }
  await listing.save();
  return ok(res, listing, "Listing updated");
}));

// Seller: delete own listing (blocked if active paid/confimed orders exist to protect history; soft handling)
router.delete("/:id", requireAuth, requireApprovedSeller, asyncHandler(async (req, res) => {
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ApiError(404, "Listing not found");
  if (String(listing.sellerId) !== req.user!.id && req.user!.role !== "admin") {
    throw new ApiError(403, "You can only delete your own listings");
  }
  const hasOrders = await Order.exists({ listingId: listing._id, status: { $in: ["confirmed", "shipped", "delivered"] } });
  if (hasOrders) {
    // preserve history: mark as rejected/hidden rather than hard delete
    listing.status = "rejected";
    await listing.save();
    return ok(res, listing, "Listing has existing orders and was hidden instead of deleted");
  }
  await listing.deleteOne();
  return ok(res, null, "Listing deleted");
}));

export default router;
