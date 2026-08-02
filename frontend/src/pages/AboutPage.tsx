import {
  Box,
  Paper,
  Typography,
  Stack,
  Divider,
  Chip,
  Accordion,
  AccordionSummary,
  AccordionDetails,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GroupsIcon from "@mui/icons-material/Groups";
import PersonIcon from "@mui/icons-material/Person";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import CoinIcon from "../components/CoinIcon";
import { FRONTEND_VERSION } from "../version";

export default function AboutPage() {
  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 640, mx: "auto" }}>
      <Typography variant="h5" fontWeight={700} gutterBottom>
        How it works
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Everything about playing, scoring and earning in Sudoku Arena.
      </Typography>

      {/* Rewards first: it's the most-asked question and the least obvious. */}
      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5 }} elevation={0}>
        <SectionTitle icon={<EmojiEventsIcon color="primary" />} title="Coins you earn" />
        <Stack spacing={1.25} sx={{ mt: 1.5 }}>
          <CoinRule tier="bronze" label="Easy win" reward="1 bronze coin" />
          <CoinRule tier="silver" label="Medium win" reward="1 silver coin" />
          <CoinRule tier="gold" label="Tough win" reward="1 gold coin" />
        </Stack>
        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2" fontWeight={700} gutterBottom>
          Coins combine as they add up
        </Typography>
        <Stack spacing={0.75}>
          <Typography variant="body2" color="text.secondary">
            • 5 bronze automatically become 1 silver
          </Typography>
          <Typography variant="body2" color="text.secondary">
            • 5 silver automatically become 1 gold
          </Typography>
          <Typography variant="body2" color="text.secondary">
            • Every 25 gold unlocks a surprise gift 🎁
          </Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
          Conversions happen on their own — nothing to claim. Your wallet shows
          progress toward the next gift.
        </Typography>
      </Paper>

      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5 }} elevation={0}>
        <SectionTitle icon={<PersonIcon color="primary" />} title="Individual play" />
        <Stack spacing={1} sx={{ mt: 1.5 }}>
          <Bullet>Pick Easy, Medium or Tough and solve at your own pace.</Bullet>
          <Bullet>
            Pause any time — your board, timer and notes are saved, so you can come
            back later and carry on.
          </Bullet>
          <Bullet>
            Every puzzle has exactly one solution. Repeated numbers in a row, column
            or 3×3 box are highlighted as mistakes.
          </Bullet>
          <Bullet>Winning pays the coin for that difficulty, however long you take.</Bullet>
        </Stack>
      </Paper>

      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5 }} elevation={0}>
        <SectionTitle icon={<GroupsIcon color="primary" />} title="Group play" />
        <Stack spacing={1} sx={{ mt: 1.5 }}>
          <Bullet>
            Anyone can create a room and becomes its <strong>leader</strong>.
          </Bullet>
          <Bullet>
            The room stays listed under <strong>Open rooms</strong> for everyone
            online. The leader can also invite players directly.
          </Bullet>
          <Bullet>
            <strong>You can join after a game has started.</strong> Everyone races the
            same puzzle, but each player is timed from their own start — so joining
            late costs you nothing.
          </Bullet>
          <Bullet>
            Finished early? Your time is locked in. Watch the others' progress, or go
            play something else — results will find you wherever you are.
          </Bullet>
          <Bullet>
            The room closes only once <strong>everyone</strong> has finished (or the
            leader ends it). Rankings are by time taken, with mistakes as the
            tie-breaker.
          </Bullet>
          <Bullet>
            Coins are paid per win by difficulty — placing first doesn't pay more, so
            there's no penalty for solving carefully.
          </Bullet>
        </Stack>
      </Paper>

      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mb: 2.5 }} elevation={0}>
        <SectionTitle icon={<CardGiftcardIcon color="primary" />} title="Leaderboard" />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, mb: 1 }}>
          Ranking uses a single score so the three coin types compare fairly, using
          the same rate at which they convert:
        </Typography>
        <Paper variant="outlined" sx={{ p: 1.5, bgcolor: "action.hover" }}>
          <Typography variant="body2" fontWeight={600} sx={{ fontFamily: "monospace", fontSize: 13 }}>
            score = gold×25 + silver×5 + bronze×1
          </Typography>
        </Paper>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
          Because 5 bronze make a silver and 5 silver make a gold, one gold is worth
          25 bronze — the score reflects exactly that.
        </Typography>
      </Paper>

      <Accordion elevation={0} sx={{ bgcolor: "background.paper", borderRadius: 3, "&:before": { display: "none" } }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography variant="subtitle2" fontWeight={700}>
            Tips, controls &amp; connection
          </Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={1}>
            <Bullet>
              <strong>Notes</strong> lets you pencil in several candidates in one cell.
            </Bullet>
            <Bullet>
              <strong>⌫</strong> sits with the number keys — clears the selected cell.
              <strong> Undo</strong> steps back through your moves.
            </Bullet>
            <Bullet>
              <strong>Hint</strong> reveals one correct cell. It's counted, and shown
              when you review the puzzle afterwards.
            </Bullet>
            <Bullet>
              Losing signal mid-game is fine — you have a minute to reconnect
              automatically, and after that a <strong>Rejoin</strong> option appears
              in Group play.
            </Bullet>
            <Bullet>
              A room with no activity for 30 minutes wraps up on its own, so an
              abandoned game never blocks anyone.
            </Bullet>
          </Stack>
        </AccordionDetails>
      </Accordion>

      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: "block", mt: 3, textAlign: "center", opacity: 0.7 }}
      >
        Sudoku Arena · Build {FRONTEND_VERSION}
      </Typography>
    </Box>
  );
}

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      {icon}
      <Typography variant="subtitle1" fontWeight={700}>
        {title}
      </Typography>
    </Box>
  );
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", gap: 1 }}>
      <Box sx={{ color: "primary.main", lineHeight: 1.6, flexShrink: 0 }}>•</Box>
      <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.6 }}>
        {children}
      </Typography>
    </Box>
  );
}

function CoinRule({
  tier,
  label,
  reward,
}: {
  tier: "gold" | "silver" | "bronze";
  label: string;
  reward: string;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
      <CoinIcon tier={tier} size={26} />
      <Chip label={label} size="small" variant="outlined" sx={{ height: 22 }} />
      <Typography variant="body2" fontWeight={600}>
        {reward}
      </Typography>
    </Box>
  );
}
