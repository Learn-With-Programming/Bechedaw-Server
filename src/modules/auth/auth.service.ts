import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { User } from "../users/user.model.js";

const signToken = (user: { _id: unknown; role: string; email: string }) =>
  jwt.sign({ id: String(user._id), role: user.role, email: user.email }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });

export const sanitizeUser = (user: any) => {
  const obj = user.toObject ? user.toObject() : user;
  delete obj.password;
  return obj;
};

export const registerUser = async (payload: {
  name: string;
  email: string;
  password: string;
  profileImage?: string;
  phone?: string;
  address?: string;
  roleIntent: "buy" | "sell" | "admin";
  businessName?: string;
  businessDescription?: string;
  adminSecret?: string;
}) => {
  const existing = await User.findOne({ email: payload.email.toLowerCase() });
  if (existing) throw new ApiError(409, "Email is already registered");

  const isSeller = payload.roleIntent === "sell";
  const isAdmin = payload.roleIntent === "admin";

  // Admin self-registration is locked behind a server-side secret.
  // This prevents buyers/sellers (or anyone without the secret) from creating admin accounts.
  if (isAdmin) {
    const configuredSecret = env.adminRegistrationSecret;
    const providedSecret = payload.adminSecret || "";
    if (!configuredSecret) {
      throw new ApiError(403, "Admin registration is disabled. Set ADMIN_REGISTRATION_SECRET in server/.env.");
    }
    if (!providedSecret || providedSecret !== configuredSecret) {
      throw new ApiError(403, "Invalid admin registration secret");
    }
  }

  const hashed = await bcrypt.hash(payload.password, 10);

  const user = await User.create({
    name: payload.name,
    email: payload.email.toLowerCase(),
    password: hashed,
    profileImage: payload.profileImage || "",
    phone: payload.phone || "",
    address: payload.address || "",
    role: isAdmin ? "admin" : isSeller ? "seller" : "user",
    sellerStatus: isSeller ? "pending" : undefined,
    businessName: isSeller ? payload.businessName || "" : "",
    businessDescription: isSeller ? payload.businessDescription || "" : "",
  });

  // If seller, also create a seller application record for admin review (auditable workflow)
  if (isSeller) {
    const { SellerApplication } = await import("../applications/application.model.js");
    await SellerApplication.create({
      userId: user._id,
      businessName: payload.businessName || payload.name,
      businessDescription: payload.businessDescription || "Seller registration application",
      nidOrDocument: "Provided during registration (placeholder)",
      status: "pending",
    });
  }

  const token = signToken(user);
  return { user: sanitizeUser(user), token };
};

export const loginUser = async (payload: { email: string; password: string }) => {
  const user = await User.findOne({ email: payload.email.toLowerCase() }).select("+password");
  if (!user) throw new ApiError(401, "Invalid email or password");
  if (user.isBanned) throw new ApiError(403, "Your account has been banned");

  const match = await bcrypt.compare(payload.password, user.password);
  if (!match) throw new ApiError(401, "Invalid email or password");

  const token = signToken(user);
  return { user: sanitizeUser(user), token };
};

export const getMe = async (userId: string) => {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, "User not found");
  return sanitizeUser(user);
};
