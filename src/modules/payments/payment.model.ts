import mongoose, { Schema, Document, Types } from "mongoose";

export type PaymentRecordStatus = "pending" | "paid" | "failed" | "refunded";

export interface IPayment extends Document {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  transactionId: string;
  amount: number;
  method: string;
  status: PaymentRecordStatus;
  gatewayResponse?: unknown;
  createdAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    transactionId: { type: String, required: true, unique: true },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, required: true },
    status: { type: String, enum: ["pending", "paid", "failed", "refunded"], default: "pending" },
    gatewayResponse: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

paymentSchema.index({ orderId: 1 });

export const Payment = mongoose.model<IPayment>("Payment", paymentSchema);
