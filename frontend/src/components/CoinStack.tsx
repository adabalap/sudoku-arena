import { Box } from "@mui/material";

export type CoinTier = "gold" | "silver" | "bronze";

/** Per-tier palette: a light top face, a mid body and a darker rim give the
 * discs a physical, minted feel rather than reading as flat dots. */
const TIER = {
  gold: { light: "#FFE082", mid: "#E8B923", dark: "#A67C00", rim: "#8A6400" },
  silver: { light: "#F2F4F7", mid: "#C7CBD1", dark: "#9AA0A6", rim: "#7C8085" },
  bronze: { light: "#E8B48A", mid: "#C07A45", dark: "#8C5524", rim: "#6E4119" },
} as const;

/**
 * A small stack of coins. `count` controls how many discs are drawn (1-3), which
 * we use to imply value: a single disc for an empty/low balance, a taller stack
 * as it grows. Purely decorative — the number beside it remains the source of truth.
 */
export default function CoinStack({
  tier,
  size = 32,
  count = 3,
}: {
  tier: CoinTier;
  size?: number;
  count?: 1 | 2 | 3;
}) {
  const c = TIER[tier];
  // Each coin is an ellipse; stacking offsets them upward by a fraction of size.
  const coinH = size * 0.34;
  const step = size * 0.19;
  const totalH = coinH + step * (count - 1);

  return (
    <Box
      component="svg"
      viewBox={`0 0 ${size} ${totalH + 2}`}
      sx={{ width: size, height: totalH + 2, display: "block", flexShrink: 0 }}
      aria-hidden="true"
    >
      {Array.from({ length: count }, (_, i) => {
        // Draw bottom-most first so upper coins overlap correctly.
        const idx = count - 1 - i;
        const cy = totalH - coinH / 2 - step * idx;
        return (
          <g key={idx}>
            {/* body/side of the disc */}
            <rect
              x={size * 0.08}
              y={cy - coinH * 0.18}
              width={size * 0.84}
              height={coinH * 0.42}
              rx={size * 0.06}
              fill={c.dark}
            />
            {/* top face */}
            <ellipse
              cx={size / 2}
              cy={cy - coinH * 0.16}
              rx={size * 0.42}
              ry={coinH * 0.42}
              fill={c.mid}
              stroke={c.rim}
              strokeWidth={size * 0.022}
            />
            {/* inner highlight for a struck-metal look */}
            <ellipse
              cx={size / 2}
              cy={cy - coinH * 0.2}
              rx={size * 0.26}
              ry={coinH * 0.26}
              fill={c.light}
              opacity={0.85}
            />
          </g>
        );
      })}
    </Box>
  );
}

/** Flat single-disc variant for tight spots like table rows and the app bar. */
export function CoinDot({ tier, size = 16 }: { tier: CoinTier; size?: number }) {
  const c = TIER[tier];
  return (
    <Box
      component="svg"
      viewBox="0 0 20 20"
      sx={{ width: size, height: size, display: "block", flexShrink: 0 }}
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="9" fill={c.mid} stroke={c.rim} strokeWidth="1.2" />
      <circle cx="10" cy="10" r="5" fill={c.light} opacity="0.9" />
    </Box>
  );
}
