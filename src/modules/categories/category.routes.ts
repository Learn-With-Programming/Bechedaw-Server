import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok, created } from "../../utils/response.js";
import { Category } from "./category.model.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/rbac.js";
import { validate } from "../../middleware/validate.js";
import { z } from "zod";
import { ApiError } from "../../utils/ApiError.js";
import { Listing } from "../listings/listing.model.js";

const router = Router();

const categorySchema = z.object({
  body: z.object({
    name: z.string().min(2),
    description: z.string().optional(),
    image: z.string().url().optional().or(z.literal("")),
    isActive: z.boolean().optional(),
  }),
});

router.get("/", asyncHandler(async (_req, res) => {
  const categories = await Category.find({ isActive: true }).sort({ name: 1 });
  return ok(res, categories);
}));

router.get("/all", requireAuth, requireRole("admin"), asyncHandler(async (_req, res) => {
  const categories = await Category.find().sort({ createdAt: -1 });
  return ok(res, categories);
}));

router.post("/", requireAuth, requireRole("admin"), validate(categorySchema), asyncHandler(async (req, res) => {
  const exists = await Category.findOne({ name: req.body.name });
  if (exists) throw new ApiError(409, "Category already exists");
  const category = await Category.create(req.body);
  return created(res, category, "Category created");
}));

router.patch("/:id", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const category = await Category.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!category) throw new ApiError(404, "Category not found");
  return ok(res, category, "Category updated");
}));

router.delete("/:id", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const hasListings = await Listing.exists({ categoryId: req.params.id });
  if (hasListings) throw new ApiError(400, "Cannot delete a category that has listings");
  const category = await Category.findByIdAndDelete(req.params.id);
  if (!category) throw new ApiError(404, "Category not found");
  return ok(res, null, "Category deleted");
}));

export default router;
