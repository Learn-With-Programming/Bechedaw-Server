import { NextFunction, Request, Response } from "express";
import { ZodSchema } from "zod";

export const validate = (schema: ZodSchema) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    req.body = (parsed as any).body ?? req.body;
    req.query = (parsed as any).query ?? req.query;
    req.params = (parsed as any).params ?? req.params;
    next();
  };
