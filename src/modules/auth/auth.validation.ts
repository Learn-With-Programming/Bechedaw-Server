import { z } from "zod";

const passwordSchema = z
  .string()
  .min(6, "Password must be at least 6 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter");

export const registerSchema = z.object({
  body: z.object({
    name: z.string().min(2, "Name is required"),
    email: z.string().email("Valid email is required"),
    password: passwordSchema,
    profileImage: z.string().url().optional().or(z.literal("")),
    phone: z.string().optional(),
    address: z.string().optional(),
    roleIntent: z.enum(["buy", "sell", "admin"]).default("buy"),
    businessName: z.string().optional(),
    businessDescription: z.string().optional(),
    // Required ONLY for admin self-registration; validated against server-side secret.
    adminSecret: z.string().optional(),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(1),
  }),
});
