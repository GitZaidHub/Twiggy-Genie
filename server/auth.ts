import crypto from "crypto";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { db } from "./db.js";
import type { UserProfile } from "./types.js";

// Read JWT_SECRET from environment with an ephemeral in-memory randomBytes fallback
// so secrets are never hardcoded in source control.
const JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET
    : crypto.randomBytes(32).toString("hex");

export const TOKEN_TTL = "24h";

export interface JwtPayload {
  sub: string;
  email: string;
  isEvalUser?: boolean;
}

export function hashPassword(password: string): {
  passwordHash: string;
  passwordSalt: string;
} {
  const passwordSalt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, passwordSalt, 64).toString("hex");
  return { passwordHash: derived, passwordSalt };
}

export function verifyPassword(
  password: string,
  passwordSalt: string,
  passwordHash: string
): boolean {
  const derived = crypto.scryptSync(password, passwordSalt, 64);
  const stored = Buffer.from(passwordHash, "hex");
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function issueToken(user: UserProfile): string {
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    isEvalUser: user.isEvalUser,
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

export function verifyBearerToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;
    if (!decoded || typeof decoded.sub !== "string") return null;
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function resolveUserFromRequest(req: Request): UserProfile | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const payload = verifyBearerToken(token);
  if (!payload) return null;
  return db.getUserById(payload.sub);
}

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  authToken?: string;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      error: "Authentication required. Provide Authorization: Bearer <token>.",
    });
  }
  const payload = verifyBearerToken(token);
  if (!payload) {
    return res.status(401).json({ error: "Invalid or expired bearer token." });
  }
  const user = db.getUserById(payload.sub);
  if (!user) {
    return res.status(401).json({ error: "User account no longer exists." });
  }
  req.user = user;
  req.authToken = token;
  next();
}
