import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";
import { User } from "../modules/users/user.model.js";

export interface JwtPayload {
  id: string;
  role: "admin" | "user" | "seller";
  email: string;
}

const extractToken = (req: Request): string | null => {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  const cookieToken = (req as any).cookies?.token;
  if (cookieToken) return cookieToken;
  return null;
};

export const requireAuth = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = extractToken(req);
    if (!token) throw new ApiError(401, "Authentication required");
    const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;
    const user = await User.findById(decoded.id);
    if (!user) throw new ApiError(401, "Invalid authentication token");
    if (user.isBanned) throw new ApiError(403, "Your account has been banned");
    req.user = {
      id: String(user._id),
      _id: user._id,
      role: user.role,
      sellerStatus: user.sellerStatus,
      email: user.email,
      name: user.name,
      isBanned: user.isBanned,
    };
    next();
  } catch (err) {
    if (err instanceof ApiError) return next(err);
    return next(new ApiError(401, "Invalid or expired token"));
  }
};

export const optionalAuth = async (req: Request, _res: Response, next: NextFunction) => {
  const token = extractToken(req);
  if (!token) return next();
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;
    const user = await User.findById(decoded.id);
    if (user && !user.isBanned) {
      req.user = {
        id: String(user._id),
        _id: user._id,
        role: user.role,
        sellerStatus: user.sellerStatus,
        email: user.email,
        name: user.name,
        isBanned: user.isBanned,
      };
    }
  } catch {
    // ignore invalid optional token
  }
  next();
};
