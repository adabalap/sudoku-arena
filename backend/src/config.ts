import "dotenv/config";

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return v;
}

export const config = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: parseInt(process.env.PORT ?? "4000", 10),
  publicUrl: process.env.PUBLIC_URL ?? "http://localhost:5173",

  google: {
    clientId: required("GOOGLE_CLIENT_ID", "dev-client-id"),
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "dev-secret",
  },

  session: {
    secret: required("SESSION_SECRET", "dev-insecure-secret-change-me"),
    cookieSecure: (process.env.COOKIE_SECURE ?? "false") === "true",
  },

  database: {
    path: process.env.SQLITE_PATH ?? "./data/sudoku.db",
  },

  allowlist: {
    emails: (process.env.ALLOWLIST_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
    defaultRole: (process.env.ALLOWLIST_DEFAULT_ROLE ?? "player") as
      | "admin"
      | "player",
  },
};
