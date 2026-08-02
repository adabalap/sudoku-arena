/**
 * Coin-stack icons for the three reward tiers. Drawn as inline SVG rather than
 * imported images so they stay crisp at any size, inherit no network cost, and
 * can be tinted consistently in both light and dark themes.
 */
export type CoinTier = "gold" | "silver" | "bronze";

const TIERS: Record<CoinTier, { face: string; edge: string; shine: string; rim: string }> = {
  gold: { face: "#F2B825", edge: "#B47D07", shine: "#FFE9A8", rim: "#D9A016" },
  silver: { face: "#C2C7CF", edge: "#868D98", shine: "#F0F3F6", rim: "#A8AEB8" },
  bronze: { face: "#C88A5C", edge: "#8D5A32", shine: "#EFC9A9", rim: "#AE7245" },
};

export const COIN_LABEL: Record<CoinTier, string> = {
  gold: "Gold",
  silver: "Silver",
  bronze: "Bronze",
};

export default function CoinIcon({
  tier,
  size = 28,
  stack = true,
}: {
  tier: CoinTier;
  size?: number;
  /** Draw two coins beneath the face coin, reading as a small stack. */
  stack?: boolean;
}) {
  const c = TIERS[tier];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label={`${COIN_LABEL[tier]} coin`}
      style={{ display: "block", flexShrink: 0 }}
    >
      {stack && (
        <>
          {/* lower coins in the stack */}
          <ellipse cx="16" cy="25" rx="10.5" ry="4.2" fill={c.edge} />
          <ellipse cx="16" cy="23.4" rx="10.5" ry="4.2" fill={c.face} />
          <ellipse cx="16" cy="21" rx="10.5" ry="4.2" fill={c.edge} />
          <ellipse cx="16" cy="19.4" rx="10.5" ry="4.2" fill={c.face} />
        </>
      )}
      {/* face coin */}
      <ellipse cx="16" cy={stack ? 16.2 : 18.4} rx="10.5" ry="4.2" fill={c.edge} />
      <circle cx="16" cy={stack ? 13 : 16} r="9.6" fill={c.face} />
      <circle cx="16" cy={stack ? 13 : 16} r="9.6" fill="none" stroke={c.rim} strokeWidth="1.1" />
      <circle cx="16" cy={stack ? 13 : 16} r="6.1" fill="none" stroke={c.shine} strokeWidth="1.4" opacity="0.75" />
      {/* highlight */}
      <ellipse
        cx="12.6"
        cy={stack ? 9.8 : 12.8}
        rx="2.7"
        ry="1.7"
        fill={c.shine}
        opacity="0.85"
        transform={`rotate(-32 12.6 ${stack ? 9.8 : 12.8})`}
      />
    </svg>
  );
}
