import { Response } from "express";

export const ok = <T>(res: Response, data: T, message = "OK", statusCode = 200) =>
  res.status(statusCode).json({ success: true, message, data });

export const created = <T>(res: Response, data: T, message = "Created") =>
  ok(res, data, message, 201);

export const paginated = <T>(
  res: Response,
  data: T[],
  meta: { total: number; page: number; limit: number; totalPages: number },
  message = "OK",
) => res.status(200).json({ success: true, message, data, meta });
