import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { pool } from "../db";
import { DbUser } from "../types";

const SESSION_COOKIE = "sudoku_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface SessionPayload {
  userId: string;
}

export function issueSessionCookie(res: Response, userId: string): void {
  const token = jwt.sign({ userId } as SessionPayload, config.session.secret, {
    expiresIn: SESSION_TTL_SECONDS,
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.session.cookieSecure,
    sameSite: "lax",
    maxAge: SESSION_TTL_SECONDS * 1000,
    path: "/",
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      dbUser?: DbUser;
    }
  }
}

export async function loadUserFromRequest(
  req: Request
): Promise<DbUser | null> {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.session.secret) as SessionPayload;
    const result = await pool.query<DbUser>(
      "SELECT * FROM users WHERE id = $1",
      [payload.userId]
    );
    return result.rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await loadUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  req.dbUser = user;
  next();
}

export function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.dbUser?.role !== "admin") {
    res.status(403).json({ error: "Admin role required" });
    return;
  }
  next();
}

export function verifySocketToken(token: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const payload = jwt.verify(token, config.session.secret) as SessionPayload;
      resolve(payload.userId);
    } catch {
      resolve(null);
    }
  });
}

export { SESSION_COOKIE };
