import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { ok } from "../../utils/response.js";
import { User } from "./user.model.js";
import { ApiError } from "../../utils/ApiError.js";
import { z } from "zod";
import { validate } from "../../middleware/validate.js";
import { Listing } from "../listings/listing.model.js";

const router = Router();

const updateSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    profileImage: z.string().url().optional().or(z.literal("")),
    phone: z.string().optional(),
    address: z.string().optional(),
    businessName: z.string().optional(),
    businessDescription: z.string().optional(),
  }),
});

router.get("/me", requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user!.id);
  return ok(res, user);
}));

router.patch("/me", requireAuth, validate(updateSchema), asyncHandler(async (req, res) => {
  const allowed = ["name", "profileImage", "phone", "address", "businessName", "businessDescription"] as const;
  const updates: Record<string, unknown> = {};
  for (const key of allowed) if (req.body[key] !== undefined) updates[key] = req.body[key];
  const user = await User.findByIdAndUpdate(req.user!.id, updates, { new: true, runValidators: true });
  if (!user) throw new ApiError(404, "User not found");
  return ok(res, user, "Profile updated");
}));

router.get("/me/wishlist", requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user!.id).populate({ path: "wishlist", populate: { path: "categoryId sellerId", select: "name profileImage" } });
  return ok(res, user?.wishlist ?? []);
}));

router.post("/me/wishlist/:listingId", requireAuth, asyncHandler(async (req, res) => {
  const listing = await Listing.findById(req.params.listingId);
  if (!listing) throw new ApiError(404, "Listing not found");
  const user = await User.findByIdAndUpdate(
    req.user!.id,
    { $addToSet: { wishlist: listing._id } },
    { new: true }
  );
  return ok(res, user?.wishlist ?? [], "Added to wishlist");
}));

router.delete("/me/wishlist/:listingId", requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(
    req.user!.id,
    { $pull: { wishlist: req.params.listingId } },
    { new: true }
  );
  return ok(res, user?.wishlist ?? [], "Removed from wishlist");
}));

export default router;
