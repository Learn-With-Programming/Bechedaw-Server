import mongoose, { Schema, Document, Types } from "mongoose";

export type Role = "admin" | "user" | "seller";
export type SellerStatus = "pending" | "approved" | "rejected";

export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  password: string;
  profileImage?: string;
  phone?: string;
  address?: string;
  role: Role;
  sellerStatus?: SellerStatus;
  businessName?: string;
  businessDescription?: string;
  isBanned: boolean;
  wishlist: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    profileImage: { type: String, default: "" },
    phone: { type: String, default: "" },
    address: { type: String, default: "" },
    role: { type: String, enum: ["admin", "user", "seller"], default: "user" },
    sellerStatus: { type: String, enum: ["pending", "approved", "rejected"], default: undefined },
    businessName: { type: String, default: "" },
    businessDescription: { type: String, default: "" },
    isBanned: { type: Boolean, default: false },
    wishlist: [{ type: Schema.Types.ObjectId, ref: "Listing" }],
  },
  { timestamps: true }
);

userSchema.index({ role: 1, sellerStatus: 1 });

export const User = mongoose.model<IUser>("User", userSchema);
