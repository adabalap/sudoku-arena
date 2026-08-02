export type Role = "admin" | "player";

export type UserStatus =
  | "online"
  | "playing_solo"
  | "waiting_for_group"
  | "in_group_game"
  | "completed"
  | "idle"
  | "offline";

export type Difficulty = "easy" | "medium" | "tough";

export interface DbUser {
  id: string;
  google_sub: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  role: Role;
  status: UserStatus;
  current_mode: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthenticatedRequest extends Express.Request {
  user?: DbUser;
}

export interface CoinReward {
  gold: number;
  silver: number;
  bronze: number;
  reason: string;
}
