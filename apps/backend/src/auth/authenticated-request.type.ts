import { Request } from "express";
import { User } from "../prisma/client";

export type AuthenticatedRequest = Request & {
  currentUser?: User | null;
  demoSessionId?: string;
  sessionToken?: string | null;
};
