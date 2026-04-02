import type { NextFunction, Response } from "express";

import type { AuthService } from "./service";
import type { AuthenticatedRequest } from "./request";

const getBearerToken = (authorization?: string) => {
  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }

  return authorization.slice("Bearer ".length).trim() || null;
};

export const requireAuth =
  (authService: AuthService) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = getBearerToken(req.header("authorization"));
    if (!token) {
      return res.status(401).json({ error: "Authentication is required." });
    }

    try {
      req.authUser = await authService.verifyAccessToken(token);
      return next();
    } catch (error) {
      return res.status(401).json({
        error: error instanceof Error ? error.message : "Authentication is required.",
      });
    }
  };

export const readBearerToken = (authorization?: string) => getBearerToken(authorization);
