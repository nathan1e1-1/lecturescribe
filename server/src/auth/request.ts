import type { Request } from "express";

import type { AuthUser } from "@lecturescribe/shared";

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}
