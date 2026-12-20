import { Router } from "express";
import express from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok, created } from "../../utils/response.js";
import { requireAuth } from "../../middleware/auth.js";
import { Order } from "../orders/order.model.js";
import { Payment } from "./payment.model.js";
import { ApiError } from "../../utils/ApiError.js";
import { env } from "../../config/env.js";
import Stripe from "stripe";
import crypto from "crypto";

const router = Router();

const getStripe = () => {
  if (!env.stripeSecretKey) throw new ApiError(500, "Stripe is not configured on the server");
  return new Stripe(env.stripeSecretKey);
};

// Create payment session/intent for an order. Amount comes from DB.
router.post("/create-session", requireAuth, asyncHandler(async (req, res) => {
  const { orderId } = req.body as { orderId?: string };
  if (!orderId) throw new ApiError(400, "orderId is required");

  const order = await Order.findById(orderId).populate("listingId", "title images");
  if (!order) throw new ApiError(404, "Order not found");
  if (String(order.buyerId) !== req.user!.id) throw new ApiError(403, "Access denied");
  if (["cancelled", "refunded"].includes(order.status)) throw new ApiError(400, "Cannot pay for a cancelled/refunded order");
  if (order.paymentStatus === "paid") throw new ApiError(400, "Order is already paid");

  // Idempotency: reuse existing pending/paid payment for same order
  const existingPaid = await Payment.findOne({ orderId: order._id, status: "paid" });
  if (existingPaid) throw new ApiError(400, "Payment already completed for this order");

  const stripe = getStripe();
  const listing: any = order.listingId;
  const amountInMinor = Math.round(order.amount * 100); // BDT as minor units / generic

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    line_items: [
      {
        price_data: {
          currency: "bdt",
          product_data: { name: listing?.title || "Bechedaw Listing", images: (listing?.images || []).slice(0, 1) },
          unit_amount: amountInMinor,
        },
        quantity: 1,
      },
    ],
    metadata: {
      orderId: String(order._id),
      buyerId: String(order.buyerId),
      sellerId: String(order.sellerId),
    },
    success_url: `${env.clientUrl}/dashboard/user/orders/${order._id}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.clientUrl}/dashboard/user/orders/${order._id}?payment=cancelled`,
  });

  const transactionId = session.id;
  // Upsert pending payment record (idempotent per transaction/session)
  await Payment.findOneAndUpdate(
    { transactionId },
    {
      orderId: order._id,
      transactionId,
      amount: order.amount,
      method: "stripe",
      status: "pending",
      gatewayResponse: { sessionId: session.id },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return ok(res, { url: session.url, sessionId: session.id, orderId: order._id }, "Payment session created");
}));

// Confirm payment (client return fallback). Server verifies with Stripe.
router.post("/confirm", requireAuth, asyncHandler(async (req, res) => {
  const { sessionId, orderId } = req.body as { sessionId?: string; orderId?: string };
  if (!sessionId || !orderId) throw new ApiError(400, "sessionId and orderId are required");

  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, "Order not found");
  if (String(order.buyerId) !== req.user!.id && req.user!.role !== "admin") throw new ApiError(403, "Access denied");

  // Idempotent: if already paid, return ok
  if (order.paymentStatus === "paid") {
    const payment = await Payment.findOne({ orderId: order._id, status: "paid" });
    return ok(res, { order, payment }, "Payment already verified");
  }

  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.payment_status !== "paid") {
    await Payment.findOneAndUpdate({ transactionId: sessionId }, { status: "failed", gatewayResponse: session });
    await Order.findByIdAndUpdate(orderId, { paymentStatus: "failed" });
    throw new ApiError(400, "Payment not completed");
  }

  // Verify metadata matches
  if (session.metadata?.orderId !== String(order._id)) {
    throw new ApiError(400, "Payment session does not match order");
  }

  const expectedMinor = Math.round(order.amount * 100);
  if (typeof session.amount_total === "number" && session.amount_total !== expectedMinor) {
    throw new ApiError(400, "Paid amount does not match order amount");
  }

  const payment = await Payment.findOneAndUpdate(
    { transactionId: sessionId },
    { orderId: order._id, transactionId: sessionId, amount: order.amount, method: "stripe", status: "paid", gatewayResponse: session },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  order.paymentStatus = "paid";
  order.status = "confirmed";
  await order.save();

  return ok(res, { order, payment }, "Payment verified successfully");
}));

// Stripe webhook (raw body). Verifies signature and updates records idempotently.
router.post("/webhook", express.raw({ type: "application/json" }), asyncHandler(async (req, res) => {
  const stripe = getStripe();
  const sig = req.headers["stripe-signature"];
  let event: Stripe.Event;

  if (env.stripeWebhookSecret && sig) {
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, env.stripeWebhookSecret);
    } catch (err: any) {
      throw new ApiError(400, `Webhook signature verification failed: ${err.message}`);
    }
  } else {
    // Fallback for local dev without webhook secret: accept parsed/raw JSON object
    event = (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as Stripe.Event;
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = session.metadata?.orderId;
    if (orderId && session.payment_status === "paid") {
      const order = await Order.findById(orderId);
      if (order && order.paymentStatus !== "paid") {
        // amount check
        const expectedMinor = Math.round(order.amount * 100);
        if (typeof session.amount_total !== "number" || session.amount_total === expectedMinor) {
          await Payment.findOneAndUpdate(
            { transactionId: session.id },
            { orderId: order._id, transactionId: session.id, amount: order.amount, method: "stripe", status: "paid", gatewayResponse: session },
            { upsert: true, new: true, setDefaultsOnInsert: true }
          );
          order.paymentStatus = "paid";
          order.status = "confirmed";
          await order.save();
        }
      }
    }
  }

  return res.json({ received: true });
}));

// Payment history
router.get("/my", requireAuth, asyncHandler(async (req, res) => {
  const role = req.user!.role;
  let orderFilter: any = {};
  if (role === "admin") orderFilter = {};
  else if (role === "seller") orderFilter = { sellerId: req.user!.id };
  else orderFilter = { buyerId: req.user!.id };

  const orders = await Order.find(orderFilter).select("_id");
  const orderIds = orders.map((o) => o._id);
  const payments = await Payment.find({ orderId: { $in: orderIds } })
    .populate({ path: "orderId", populate: [{ path: "listingId", select: "title" }, { path: "buyerId", select: "name email" }, { path: "sellerId", select: "name email" }] })
    .sort({ createdAt: -1 });
  return ok(res, payments);
}));

export default router;
