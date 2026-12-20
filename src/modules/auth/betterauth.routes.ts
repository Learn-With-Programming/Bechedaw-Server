import { Router } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "../../config/auth.js";

const router = Router();

// Mount BetterAuth native handler (supports its built-in flows/plugins)
router.all("/*", toNodeHandler(auth));

export default router;
