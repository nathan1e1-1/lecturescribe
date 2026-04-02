import type { NextFunction, Request, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { ZodError, type ZodSchema } from "zod";

import type { Env } from "../config/env";

const normalizeEmail = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

export const buildCorsOriginMatcher = (allowlist: string) => {
  const allowed = allowlist
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  return (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
    if (!origin) {
      callback(null, true);
      return;
    }

    const matched = allowed.includes(origin);

    callback(matched ? null : new Error("Origin is not allowed by CORS"), matched);
  };
};

export const createLimiter = (options: {
  windowMs: number;
  max: number;
  keyGenerator?: (req: Request) => string;
}) =>
  rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: options.keyGenerator,
    handler: (_req, res) => {
      res.status(429).json({ error: "Too many requests. Please try again later." });
    },
  });

export const createCredentialLimiter = (env: Env) =>
  createLimiter({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: env.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? "")}:${normalizeEmail(req.body?.email)}`,
  });

export const validateBody =
  <T>(schema: ZodSchema<T>) =>
  (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({ error: result.error.issues[0]?.message ?? "Invalid request body." });
      return;
    }

    req.body = result.data;
    next();
  };

export const validateParams =
  <T>(schema: ZodSchema<T>) =>
  (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      res.status(400).json({ error: result.error.issues[0]?.message ?? "Invalid route parameters." });
      return;
    }

    req.params = result.data as Request["params"];
    next();
  };

export const handleJsonError = (error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (error instanceof ZodError) {
    res.status(400).json({ error: error.issues[0]?.message ?? "Invalid request." });
    return;
  }

  next(error);
};
