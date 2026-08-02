import { Router } from "express";
import { verifyGoogleIdToken } from "../auth/google";
import {
  issueSessionCookie,
  clearSessionCookie,
  requireAuth,
} from "../auth/middleware";
import { pool } from "../db";
import { DbUser } from "../types";

export const authRouter = Router();

/**
 * Frontend uses Google Identity Services (One Tap / button) which returns a
 * signed ID token ("credential") directly in the browser — no server-side
 * redirect dance needed. The frontend POSTs that credential here to be verified
 * and exchanged for our own session cookie.
 */
authRouter.post("/google/verify", async (req, res) => {
  const { credential } = req.body as { credential?: string };
  if (!credential) {
    res.status(400).json({ error: "Missing credential" });
    return;
  }

  let profile;
  try {
    profile = await verifyGoogleIdToken(credential);
  } catch (err) {
    res.status(401).json({ error: "Invalid Google credential" });
    return;
  }

  // Check allowlist by email
  const allowlistResult = await pool.query(
    "SELECT role FROM allowlist WHERE email = $1",
    [profile.email]
  );

  if (allowlistResult.rowCount === 0) {
    res.status(403).json({
      error:
        "Your Google account is not currently enabled for Sudoku Arena. Please contact the administrator.",
    });
    return;
  }

  const approvedRole = allowlistResult.rows[0].role as "admin" | "player";

  // Upsert user record
  const upsert = await pool.query<DbUser>(
    `INSERT INTO users (google_sub, email, display_name, avatar_url, role, status, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, 'online', now())
     ON CONFLICT (google_sub) DO UPDATE SET
       email = EXCLUDED.email,
       display_name = EXCLUDED.display_name,
       avatar_url = EXCLUDED.avatar_url,
       role = EXCLUDED.role,
       status = 'online',
       last_seen_at = now(),
       updated_at = now()
     RETURNING *`,
    [profile.sub, profile.email, profile.name, profile.picture ?? null, approvedRole]
  );

  const user = upsert.rows[0];
  issueSessionCookie(res, user.id);
  res.json({ user });
});

authRouter.post("/logout", requireAuth, async (req, res) => {
  await pool.query(
    "UPDATE users SET status = 'offline', updated_at = now() WHERE id = $1",
    [req.dbUser!.id]
  );
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  res.json({ user: req.dbUser });
});
