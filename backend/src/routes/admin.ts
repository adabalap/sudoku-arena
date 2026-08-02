import { Router } from "express";
import { requireAuth, requireAdmin } from "../auth/middleware";
import { pool } from "../db";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireAdmin);

async function adminCount(): Promise<number> {
  const r = await pool.query<{ n: number }>(
    "SELECT COUNT(*) AS n FROM allowlist WHERE role = 'admin'"
  );
  return Number(r.rows[0]?.n ?? 0);
}

/**
 * READ — everyone on the allowlist, joined with their user record and activity.
 * Supports a search term so the list stays usable as the group grows.
 */
adminRouter.get("/allowlist", async (req, res) => {
  const q = String(req.query.q ?? "").trim().toLowerCase();

  const result = await pool.query(
    `SELECT a.id, a.email, a.role, a.added_by, a.created_at,
            u.id AS user_id, u.display_name, u.avatar_url, u.status, u.last_seen_at,
            (SELECT COUNT(*) FROM results r WHERE r.user_id = u.id AND r.outcome = 'won') AS wins,
            COALESCE(b.gold, 0) AS gold, COALESCE(b.silver, 0) AS silver, COALESCE(b.bronze, 0) AS bronze
     FROM allowlist a
     LEFT JOIN users u ON u.email = a.email
     LEFT JOIN user_coin_balances b ON b.user_id = u.id
     ORDER BY a.created_at DESC`
  );

  const rows = q
    ? result.rows.filter(
        (r: any) =>
          String(r.email).toLowerCase().includes(q) ||
          String(r.display_name ?? "").toLowerCase().includes(q)
      )
    : result.rows;

  res.json({ allowlist: rows, adminCount: await adminCount() });
});

/** CREATE — approve an email. Upserts so re-adding an existing address is safe. */
adminRouter.post("/allowlist", async (req, res) => {
  const { email, role } = req.body as { email?: string; role?: "admin" | "player" };

  const normalized = (email ?? "").trim().toLowerCase();
  if (!normalized) {
    res.status(400).json({ error: "An email address is required." });
    return;
  }
  // Sign-in matches the exact Google address, so a typo silently never works.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    res.status(400).json({ error: "That doesn't look like a valid email address." });
    return;
  }
  const nextRole: "admin" | "player" = role === "admin" ? "admin" : "player";

  const existing = await pool.query("SELECT id FROM allowlist WHERE email = $1", [normalized]);
  const created = existing.rowCount === 0;

  const result = await pool.query(
    `INSERT INTO allowlist (email, role, added_by)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role
     RETURNING *`,
    [normalized, nextRole, req.dbUser!.email]
  );
  // Keep an existing user record's role in step with the allowlist.
  await pool.query("UPDATE users SET role = $1, updated_at = now() WHERE email = $2", [
    nextRole,
    normalized,
  ]);

  res.status(created ? 201 : 200).json({ entry: result.rows[0], created });
});

/**
 * UPDATE — change someone's role.
 * Guarded so an admin can't demote the last admin (or themselves) and lock
 * everyone out of this screen.
 */
adminRouter.patch("/allowlist/:id", async (req, res) => {
  const { role } = req.body as { role?: "admin" | "player" };
  if (role !== "admin" && role !== "player") {
    res.status(400).json({ error: "Role must be 'admin' or 'player'." });
    return;
  }

  const target = await pool.query<{ email: string; role: string }>(
    "SELECT email, role FROM allowlist WHERE id = $1",
    [req.params.id]
  );
  if (target.rowCount === 0) {
    res.status(404).json({ error: "No such entry." });
    return;
  }

  const demotingAnAdmin = target.rows[0].role === "admin" && role === "player";
  if (demotingAnAdmin && (await adminCount()) <= 1) {
    res.status(409).json({
      error: "This is the only admin — promote someone else first, or you'll lock everyone out.",
    });
    return;
  }
  if (demotingAnAdmin && target.rows[0].email === req.dbUser!.email) {
    res.status(409).json({ error: "You can't remove your own admin access." });
    return;
  }

  const updated = await pool.query(
    "UPDATE allowlist SET role = $1 WHERE id = $2 RETURNING *",
    [role, req.params.id]
  );
  await pool.query("UPDATE users SET role = $1, updated_at = now() WHERE email = $2", [
    role,
    target.rows[0].email,
  ]);

  res.json({ entry: updated.rows[0] });
});

/**
 * DELETE — revoke access. Game history, results and coins are deliberately kept,
 * so re-approving the same address restores everything.
 */
adminRouter.delete("/allowlist/:id", async (req, res) => {
  const target = await pool.query<{ email: string; role: string }>(
    "SELECT email, role FROM allowlist WHERE id = $1",
    [req.params.id]
  );
  if (target.rowCount === 0) {
    res.status(404).json({ error: "No such entry." });
    return;
  }
  if (target.rows[0].email === req.dbUser!.email) {
    res.status(409).json({ error: "You can't revoke your own access." });
    return;
  }
  if (target.rows[0].role === "admin" && (await adminCount()) <= 1) {
    res.status(409).json({ error: "This is the only admin — promote someone else first." });
    return;
  }

  await pool.query("DELETE FROM allowlist WHERE id = $1", [req.params.id]);
  // Sign them out immediately rather than leaving a live session behind.
  await pool.query(
    "UPDATE users SET status = 'offline', updated_at = now() WHERE email = $1",
    [target.rows[0].email]
  );
  res.json({ ok: true });
});

/** A small activity summary for the admin dashboard. */
adminRouter.get("/stats", async (_req, res) => {
  const [users, online, games, wins] = await Promise.all([
    pool.query("SELECT COUNT(*) AS n FROM users"),
    pool.query("SELECT COUNT(*) AS n FROM users WHERE status != 'offline'"),
    pool.query("SELECT COUNT(*) AS n FROM games"),
    pool.query("SELECT COUNT(*) AS n FROM results WHERE outcome = 'won'"),
  ]);
  res.json({
    users: Number(users.rows[0].n),
    online: Number(online.rows[0].n),
    games: Number(games.rows[0].n),
    wins: Number(wins.rows[0].n),
  });
});
