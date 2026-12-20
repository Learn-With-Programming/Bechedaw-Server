import { Types } from "mongoose";
import { Role, SellerStatus } from "../modules/users/user.model.js";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        _id: Types.ObjectId;
        role: Role;
        sellerStatus?: SellerStatus;
        email: string;
        name: string;
        isBanned: boolean;
      };
    }
  }
}

export {};
