import { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/ApiError.js";
import { Role } from "../modules/users/user.model.js";

export const requireRole = (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new ApiError(401, "Authentication required"));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, "You do not have permission to access this resource"));
    }
    next();
  };

export const requireApprovedSeller = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(new ApiError(401, "Authentication required"));
  if (req.user.role !== "seller" && req.user.role !== "admin") {
    return next(new ApiError(403, "Seller access required"));
  }
  if (req.user.role === "seller" && req.user.sellerStatus !== "approved") {
    return next(new ApiError(403, "Your seller account is pending approval"));
  }
  next();
};
