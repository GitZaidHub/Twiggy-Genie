import crypto from "crypto";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { adminAuth } from "../src/lib/firebase-admin.ts";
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

/**
 * Resolves the authenticated user from either:
 * 1. A Twiggy signed JWT (used by /api/eval/token and external MCP clients), OR
 * 2. A Firebase Auth ID token (verified cryptographically via firebase-admin).
 */
export async function resolveUserByToken(token: string): Promise<UserProfile | null> {
  // Fast path: check Twiggy JWT first
  const jwtPayload = verifyBearerToken(token);
  if (jwtPayload) {
    return await db.getUserById(jwtPayload.sub);
  }

  // Second path: verify Firebase ID token (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded?.uid) return null;
    const existing = await db.getUserByFirebaseUid(decoded.uid);
    if (existing) return existing;
    return await db.upsertFirebaseUser({
      firebaseUid: decoded.uid,
      email: decoded.email ?? `${decoded.uid}@firebase.twiggy.local`,
      name: decoded.name ?? undefined,
    });
  } catch {
    return null;
  }
}

export async function resolveUserFromRequest(req: Request): Promise<UserProfile | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  return await resolveUserByToken(token);
}

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  authToken?: string;
}

export async function requireAuth(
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
  try {
    const user = await resolveUserByToken(token);
    if (!user) {
      return res.status(401).json({ error: "Invalid or expired bearer token." });
    }
    req.user = user;
    req.authToken = token;
    next();
  } catch (err) {
    console.error("Auth verification error:", err);
    return res.status(500).json({ error: "Authentication service error." });
  }
}
