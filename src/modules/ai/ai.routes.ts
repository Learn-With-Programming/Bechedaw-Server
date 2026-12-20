import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ok } from "../../utils/response.js";
import { validate } from "../../middleware/validate.js";
import { z } from "zod";
import { env } from "../../config/env.js";
import { Listing } from "../listings/listing.model.js";
import { Category } from "../categories/category.model.js";
import { GoogleGenerativeAI } from "@google/generative-ai";

const router = Router();

const chatSchema = z.object({
  body: z.object({
    message: z.string().min(1).max(1000),
    history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })).max(10).optional(),
  }),
});

type AssistantContext = {
  categories: { name: string; description: string }[];
  listings: {
    id: string;
    title: string;
    price: number;
    condition: string;
    location: string;
    category: string;
    status: string;
    description: string;
  }[];
};

const MODEL_CANDIDATES = [
  env.geminiModel,
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
].filter((name): name is string => Boolean(name));

const uniqueModels = Array.from(new Set(MODEL_CANDIDATES));

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "at", "be", "can", "could", "do", "does", "for", "from", "get", "give",
  "i", "in", "is", "it", "me", "my", "need", "of", "on", "or", "please", "show", "some", "that",
  "the", "there", "this", "to", "want", "what", "which", "with", "you", "your", "help", "looking",
  "look", "find", "have", "has", "how", "about", "tell", "work", "works", "use", "using", "buy",
  "buying", "sell", "selling", "do", "does", "any", "available", "latest", "good", "best", "cheap",
]);

const formatBdt = (value: number) => `BDT ${Number(value).toLocaleString("en-BD")}`;

const listingLine = (l: AssistantContext["listings"][number]) =>
  `- ${l.title} — ${formatBdt(l.price)}, ${l.condition}, ${l.location}${l.category ? `, ${l.category}` : ""} (id: ${l.id})`;

const parseBudget = (message: string): number | undefined => {
  const pattern = /(?:under|below|less than|within|up to|budget(?:\s+of)?|around|max(?:imum)?|only)\s*(?:bdt|tk|taka)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(k|thousand)?/i;
  const match = message.match(pattern);
  if (!match) return undefined;
  const base = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(base)) return undefined;
  const multiplier = match[2]?.toLowerCase() === "k" || match[2]?.toLowerCase() === "thousand" ? 1000 : 1;
  return base * multiplier;
};

const normalizeCondition = (message: string): string | undefined => {
  const normalized = message.toLowerCase().replace(/like\s+new/g, "like-new");
  const found = normalized.match(/\b(new|like-new|used|refurbished)\b/);
  return found?.[1];
};

/**
 * Deterministic, database-grounded assistant.
 * Used when Gemini is not configured or when the Gemini API is temporarily unavailable.
 * It never invents listings, prices, or sellers.
 */
const buildGroundedFallback = (message: string, context: AssistantContext): string => {
  const lower = message.toLowerCase();
  const budget = parseBudget(message);
  const condition = normalizeCondition(message);
  const categoryNames = context.categories.map((c) => c.name.toLowerCase());
  const locations = Array.from(new Set(context.listings.map((l) => l.location.toLowerCase())));

  const mentionedCategory = categoryNames.find((name) => lower.includes(name));
  const mentionedLocation = locations.find((location) => lower.includes(location));
  const tokens = lower
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
    .filter((token) => !["bdt", "tk", "taka", "k", "under", "below", "budget", "price", "price range"].includes(token))
    .filter((token) => token !== mentionedCategory && token !== mentionedLocation && token !== condition);

  const hasSearchIntent = Boolean(
    mentionedCategory || mentionedLocation || condition || budget || tokens.length > 0
  );

  let matches: AssistantContext["listings"][number][] = [];
  if (hasSearchIntent) {
    const scored = context.listings
      .filter((l) => (budget === undefined || l.price <= budget))
      .map((l) => {
        const haystack = `${l.title} ${l.category} ${l.description} ${l.location} ${l.condition}`.toLowerCase();
        let score = 0;
        if (mentionedCategory && l.category.toLowerCase() === mentionedCategory) score += 6;
        if (mentionedLocation && l.location.toLowerCase() === mentionedLocation) score += 5;
        if (condition && l.condition === condition) score += 4;
        if (condition && l.condition !== condition) score -= 3;
        for (const token of tokens) {
          if (l.title.toLowerCase().includes(token)) score += 4;
          else if (haystack.includes(token)) score += 2;
        }
        return { listing: l, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.listing);

    matches = scored.slice(0, 5);

    // If filters were very strict, still offer the closest approved listings under budget.
    if (matches.length === 0 && budget !== undefined) {
      matches = context.listings.filter((l) => l.price <= budget).slice(0, 5);
    }
  } else {
    matches = context.listings.slice(0, 5);
  }

  const processAnswers: { test: RegExp; text: string }[] = [
    {
      test: /(pay|payment|stripe|checkout|transaction)/,
      text: "Payments on Bechedaw are handled by Stripe. The amount comes from the listing in our database, and payment status is recorded separately from order status so you can track both.",
    },
    {
      test: /(sell|seller|application|approve|approval|business)/,
      text: "To sell, register with the Sell option, submit your business details, and wait for admin approval. Approved sellers can create listings; admins moderate listings before they appear publicly.",
    },
    {
      test: /(review|rating|feedback|trust)/,
      text: "Reviews can be left by buyers after an order is delivered. Each delivered order can be reviewed once, which helps keep seller ratings trustworthy.",
    },
    {
      test: /(order|deliver|ship|shipping|status)/,
      text: "Orders move through pending, confirmed, shipped, and delivered states. Payment status is tracked independently, so you can see whether an order is paid and where it is in delivery.",
    },
    {
      test: /(condition|new|used|refurbished|like-new)/,
      text: "Listing conditions are new, like-new, used, and refurbished. You can ask me to narrow results by any of these conditions.",
    },
  ];

  const matchedProcess = processAnswers.find((item) => item.test.test(lower))?.text;

  const helpIntro = /^(hi|hello|hey|help|need help|i need help|can you help|what can you do)/.test(lower.trim())
    ? "I can help you find pre-owned items on Bechedaw using category, budget (BDT), location, and condition. I can also explain buying, selling, payments, orders, and reviews."
    : "";

  const categoryLine = context.categories.length
    ? `Available categories: ${context.categories.map((c) => c.name).join(", ")}.`
    : "No categories have been added yet.";

  let reply = [helpIntro, matchedProcess].filter(Boolean).join(" ");

  if (matches.length > 0) {
    const heading = hasSearchIntent
      ? `Here are current approved listings that may match your request:`
      : `Here are some current approved listings to get you started:`;
    reply = `${reply ? `${reply}\n\n` : ""}${heading}\n${matches.map(listingLine).join("\n")}\n\nYou can open a listing for details or tell me a tighter budget, location, category, or condition.`;
  } else {
    reply = `${reply ? `${reply}\n\n` : ""}I couldn't find an exact match in the current approved listings. Try a broader budget, another location, or a different condition. ${categoryLine}`;
  }

  if (!reply.trim()) {
    reply = `I'm here to help you browse Bechedaw. Tell me a product, category, budget (BDT), location, or condition. ${categoryLine}`;
  }

  return reply;
};

const systemPrompt = (context: AssistantContext) => `You are Bechedaw Assistant, the helpful shopping assistant for Bechedaw.com (a community buy & sell marketplace for pre-owned goods).
Rules:
- Use ONLY the platform data provided in CONTEXT. Never invent listings, prices, sellers, or availability.
- If no listing matches, say so clearly and suggest how to refine the search (category, price range, location, condition).
- You may explain listing conditions (new, like-new, used, refurbished), buying/selling flow, payments (Stripe), reviews, and seller verification.
- If the user says something generic like "I need help", explain what you can do, list the available categories, and show a few real listings from CONTEXT.
- When recommending listings, reference them by exact title, price (BDT), location, condition, and id.
- Be concise, friendly, and practical.
- If asked to do something unsafe or unrelated to the marketplace, politely redirect.

CONTEXT (real platform data, JSON):
${JSON.stringify(context)}`;

// Bechedaw Assistant - grounded to real DB data, no invented listings/prices.
router.post("/chat", validate(chatSchema), asyncHandler(async (req, res) => {
  const { message, history = [] } = req.body as { message: string; history: { role: string; content: string }[] };

  // Fetch safe platform context (approved/active listings only).
  // If context fetching fails, the assistant still responds using a safe empty context.
  let context: AssistantContext = { categories: [], listings: [] };
  try {
    const [categories, listings] = await Promise.all([
      Category.find({ isActive: true }).select("name description").limit(20),
      Listing.find({ status: { $in: ["approved", "active"] } })
        .select("title description price condition location categoryId status")
        .populate("categoryId", "name")
        .sort({ isFeatured: -1, views: -1, createdAt: -1 })
        .limit(25),
    ]);

    context = {
      categories: categories.map((c) => ({ name: c.name, description: c.description || "" })),
      listings: listings.map((l: any) => ({
        id: String(l._id),
        title: l.title,
        price: l.price,
        condition: l.condition,
        location: l.location,
        category: l.categoryId?.name || "",
        status: l.status,
        description: (l.description || "").slice(0, 120),
      })),
    };
  } catch (err: any) {
    console.error("AI context fetch error:", err?.message || err);
  }

  const groundedReply = () => ({
    reply: buildGroundedFallback(message, context),
    provider: "grounded-fallback",
  });

  if (!env.geminiApiKey) {
    return ok(res, groundedReply());
  }

  try {
    const genAI = new GoogleGenerativeAI(env.geminiApiKey);
    const errors: string[] = [];

    for (const modelName of uniqueModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          systemInstruction: systemPrompt(context),
          generationConfig: { temperature: 0.4, maxOutputTokens: 700 },
        });

        const chat = model.startChat({
          history: history
            .filter((h) => h.content?.trim())
            .map((h) => ({
              role: h.role === "assistant" ? "model" : "user",
              parts: [{ text: h.content }],
            })),
        });

        const result = await chat.sendMessage(message);
        const reply = result.response.text().trim();
        if (!reply) throw new Error("Empty response from model");

        return ok(res, { reply, provider: "gemini", model: modelName });
      } catch (err: any) {
        errors.push(`${modelName}: ${err?.message || String(err)}`);
      }
    }

    console.error("Gemini error:", errors.join(" | "));
    return ok(res, groundedReply());
  } catch (err: any) {
    console.error("Gemini setup error:", err?.message || err);
    return ok(res, groundedReply());
  }
}));

export default router;
