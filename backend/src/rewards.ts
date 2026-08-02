import { pool } from "./db";
import { Difficulty } from "./types";

/**
 * Reward rules:
 *  - Winning an Easy puzzle awards 1 bronze coin.
 *  - Winning a Medium puzzle awards 1 silver coin.
 *  - Winning a Tough puzzle awards 1 gold coin.
 *  - Every win — solo or group — pays out the same way; group placement
 *    affects the leaderboard/standings shown to players, not the coin payout.
 *  - 5 bronze auto-convert into 1 silver; 5 silver auto-convert into 1 gold.
 *  - Reaching every 25th gold coin unlocks a surprise gift.
 */
const WIN_REWARD: Record<Difficulty, { gold: number; silver: number; bronze: number }> = {
  easy: { gold: 0, silver: 0, bronze: 1 },
  medium: { gold: 0, silver: 1, bronze: 0 },
  tough: { gold: 1, silver: 0, bronze: 0 },
};

const BRONZE_PER_SILVER = 5;
const SILVER_PER_GOLD = 5;
const GOLD_PER_GIFT = 25;

export interface Balances {
  gold: number;
  silver: number;
  bronze: number;
}

export interface RewardResult {
  awarded: Balances;
  converted: boolean;
  giftsUnlocked: number; // usually 0 or 1, but a big conversion could cross more than one tier at once
  balances: Balances;
}

async function currentBalances(userId: string): Promise<Balances> {
  const res = await pool.query<Balances>(
    "SELECT gold, silver, bronze FROM user_coin_balances WHERE user_id = $1",
    [userId]
  );
  return res.rows[0] ?? { gold: 0, silver: 0, bronze: 0 };
}

/**
 * Awards the difficulty-based coin for a completed puzzle, then normalizes the
 * ledger (converting excess bronze/silver upward) and grants any surprise-gift
 * milestones crossed as a result. Safe to call once per completion, for every
 * participant regardless of placement.
 */
export async function awardCompletionReward(
  userId: string,
  gameId: string,
  difficulty: Difficulty
): Promise<RewardResult> {
  const before = await currentBalances(userId);
  const award = WIN_REWARD[difficulty];

  await pool.query(
    `INSERT INTO rewards_transactions (user_id, game_id, gold, silver, bronze, reason)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, gameId, award.gold, award.silver, award.bronze, `win_${difficulty}`]
  );

  const afterWin = await currentBalances(userId);

  const silverFromBronze = Math.floor(afterWin.bronze / BRONZE_PER_SILVER);
  const bronzeRemainder = afterWin.bronze % BRONZE_PER_SILVER;
  const combinedSilver = afterWin.silver + silverFromBronze;
  const goldFromSilver = Math.floor(combinedSilver / SILVER_PER_GOLD);
  const silverRemainder = combinedSilver % SILVER_PER_GOLD;
  const combinedGold = afterWin.gold + goldFromSilver;

  const converted = silverFromBronze > 0 || goldFromSilver > 0;
  if (converted) {
    // A single compensating transaction nets the ledger to its normalized totals
    // (never more than 4 bronze / 4 silver sitting around) without deleting history.
    await pool.query(
      `INSERT INTO rewards_transactions (user_id, game_id, gold, silver, bronze, reason)
       VALUES ($1, $2, $3, $4, $5, 'auto_convert')`,
      [
        userId,
        gameId,
        combinedGold - afterWin.gold,
        silverRemainder - afterWin.silver,
        bronzeRemainder - afterWin.bronze,
      ]
    );
  }

  const finalBalances: Balances = { gold: combinedGold, silver: silverRemainder, bronze: bronzeRemainder };

  const priorTier = Math.floor(before.gold / GOLD_PER_GIFT);
  const newTier = Math.floor(finalBalances.gold / GOLD_PER_GIFT);
  let giftsUnlocked = 0;
  for (let tier = priorTier + 1; tier <= newTier; tier++) {
    const inserted = await pool.query(
      `INSERT INTO milestones (user_id, milestone_type, milestone_tier)
       VALUES ($1, 'gold_25', $2)
       ON CONFLICT (user_id, milestone_type, milestone_tier) DO NOTHING`,
      [userId, tier]
    );
    if (inserted.rowCount > 0) {
      giftsUnlocked++;
      await pool.query(
        `INSERT INTO rewards_transactions (user_id, game_id, gold, silver, bronze, reason)
         VALUES ($1, $2, 0, 0, 0, $3)`,
        [userId, gameId, `surprise_gift_tier_${tier}`]
      );
    }
  }

  return {
    awarded: award,
    converted,
    giftsUnlocked,
    balances: finalBalances,
  };
}
