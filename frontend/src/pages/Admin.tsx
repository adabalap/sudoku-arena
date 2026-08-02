import { useEffect, useState } from "react";
import {
  Box,
  Typography,
  Paper,
  TextField,
  Button,
  Select,
  MenuItem,
  IconButton,
  Chip,
  Stack,
  Divider,
  CircularProgress,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Tooltip,
} from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import { api } from "../api/client";
import { statusLabel, statusColor } from "../components/LiveUsersPanel";

interface AllowlistEntry {
  id: number;
  email: string;
  role: "admin" | "player";
  user_id: string | null;
  display_name: string | null;
  status: string | null;
  created_at: string;
  wins?: number;
  gold?: number;
  silver?: number;
  bronze?: number;
}

export default function Admin() {
  const [entries, setEntries] = useState<AllowlistEntry[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "player">("player");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AllowlistEntry | null>(null);
  const [search, setSearch] = useState("");
  const [adminCount, setAdminCount] = useState(0);
  const [stats, setStats] = useState<{ users: number; online: number; games: number; wins: number } | null>(null);

  const load = async () => {
    try {
      const res = await api.get<{ allowlist: AllowlistEntry[]; adminCount: number }>("/admin/allowlist");
      setEntries(res.allowlist);
      setAdminCount(res.adminCount);
      void api
        .get<typeof stats>("/admin/stats")
        .then((s) => setStats(s))
        .catch(() => setStats(null));
    } catch {
      setError("Couldn't load the approved users list.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const addEntry = async () => {
    const trimmed = email.trim();
    if (!trimmed) return;
    // Cheap sanity check — a typo'd address silently never works otherwise,
    // because sign-in matches on the exact Google email.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("That doesn't look like a valid email address.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await api.post("/admin/allowlist", { email: trimmed, role });
      setEmail("");
      await load();
    } catch {
      setError("Couldn't approve that address. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const changeRole = async (entry: AllowlistEntry, role: "admin" | "player") => {
    setError(null);
    try {
      await api.patch(`/admin/allowlist/${entry.id}`, { role });
      await load();
    } catch (err) {
      // The server enforces the lockout guards; surface its reason verbatim.
      setError(err instanceof Error ? err.message : "Couldn't change that role.");
    }
  };

  const removeEntry = async (entry: AllowlistEntry) => {
    setConfirmDelete(null);
    try {
      await api.delete(`/admin/allowlist/${entry.id}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't revoke that address.");
    }
  };


  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 800, mx: "auto" }}>
      <Typography variant="h5" fontWeight={700} gutterBottom>
        Approved users
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2.5 }}>
        Only the Google accounts listed here can sign in.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Add form — stacks vertically on phones so nothing is squeezed */}
      <Paper sx={{ p: { xs: 2, sm: 2.5 }, mb: 3 }} elevation={0}>
        <Stack spacing={1.5}>
          <TextField
            label="Google email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            fullWidth
            size="small"
            type="email"
            autoComplete="off"
            onKeyDown={(e) => {
              if (e.key === "Enter") void addEntry();
            }}
          />
          <Stack direction="row" spacing={1.5}>
            <Select
              value={role}
              onChange={(e) => setRole(e.target.value as "admin" | "player")}
              size="small"
              sx={{ flex: 1 }}
            >
              <MenuItem value="player">Player</MenuItem>
              <MenuItem value="admin">Admin</MenuItem>
            </Select>
            <Button
              variant="contained"
              onClick={addEntry}
              disabled={saving}
              startIcon={<PersonAddAlt1Icon />}
              sx={{ flexShrink: 0 }}
            >
              {saving ? "Adding…" : "Approve"}
            </Button>
          </Stack>
        </Stack>
      </Paper>

      {stats && (
        <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
          {[
            { label: "Players", value: stats.users },
            { label: "Online", value: stats.online },
            { label: "Games", value: stats.games },
            { label: "Wins", value: stats.wins },
          ].map((s) => (
            <Paper key={s.label} sx={{ flex: 1, p: 1.25, textAlign: "center" }} elevation={0}>
              <Typography fontWeight={800}>{s.value}</Typography>
              <Typography variant="caption" color="text.secondary">{s.label}</Typography>
            </Paper>
          ))}
        </Stack>
      )}

      <TextField
        placeholder="Search by name or email"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        size="small"
        fullWidth
        sx={{ mb: 2 }}
      />

      <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", mb: 1 }}>
        <Typography variant="subtitle2" color="text.secondary">
          {entries.length} {entries.length === 1 ? "person" : "people"}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {adminCount} admin{adminCount === 1 ? "" : "s"}
        </Typography>
      </Box>

      <Paper sx={{ p: { xs: 1, sm: 2 } }} elevation={0}>
        {loading && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <CircularProgress size={26} />
          </Box>
        )}

        {!loading && entries.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
            Nobody approved yet. Add an email above to let someone in.
          </Typography>
        )}

        {/* Card rows rather than a table: four columns of email + role + status +
            action cannot fit a phone without clipping or sideways scrolling. */}
        <Stack divider={<Divider flexItem />}>
          {entries
            .filter((e) => {
              const q = search.trim().toLowerCase();
              if (!q) return true;
              return (
                e.email.toLowerCase().includes(q) ||
                (e.display_name ?? "").toLowerCase().includes(q)
              );
            })
            .map((e) => (
            <Box
              key={e.id}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1.5,
                py: 1.5,
                px: 1,
              }}
            >
              <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                {/* Long addresses wrap instead of forcing the row wider */}
                <Typography
                  variant="body2"
                  fontWeight={600}
                  sx={{ overflowWrap: "anywhere", lineHeight: 1.35 }}
                >
                  {e.display_name ?? e.email}
                </Typography>
                {e.display_name && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block", overflowWrap: "anywhere" }}
                  >
                    {e.email}
                  </Typography>
                )}
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.6, flexWrap: "wrap" }}>
                  <Select
                    value={e.role}
                    onChange={(ev) => void changeRole(e, ev.target.value as "admin" | "player")}
                    size="small"
                    variant="standard"
                    disableUnderline
                    sx={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: e.role === "admin" ? "primary.main" : "text.secondary",
                      "& .MuiSelect-select": { py: 0, pr: "18px !important" },
                    }}
                  >
                    <MenuItem value="player">Player</MenuItem>
                    <MenuItem value="admin">Admin</MenuItem>
                  </Select>
                  {e.user_id ? (
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                      <Box
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          bgcolor: statusColor(e.status ?? "offline"),
                        }}
                      />
                      <Typography variant="caption" color="text.secondary">
                        {statusLabel(e.status ?? "offline")}
                      </Typography>
                    </Box>
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      Never signed in
                    </Typography>
                  )}
                  {typeof e.wins === "number" && e.user_id && (
                    <Typography variant="caption" color="text.secondary">
                      · {e.wins} {e.wins === 1 ? "win" : "wins"}
                    </Typography>
                  )}
                </Box>
              </Box>

              <Tooltip title="Revoke access">
                <IconButton
                  size="small"
                  onClick={() => setConfirmDelete(e)}
                  sx={{ flexShrink: 0 }}
                  aria-label={`Revoke access for ${e.email}`}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          ))}
        </Stack>
      </Paper>

      {/* Revoking access is destructive and was previously one mis-tap away. */}
      <Dialog open={!!confirmDelete} onClose={() => setConfirmDelete(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Revoke access?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
            <strong>{confirmDelete?.email}</strong> will no longer be able to sign in.
            Their game history and coins are kept, so re-approving restores everything.
          </Typography>
          {confirmDelete?.role === "admin" && adminCount <= 1 && (
            <Alert severity="warning" sx={{ mt: 2 }}>
              This is the last admin. Removing them leaves nobody able to manage
              approved users from the app.
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDelete(null)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => confirmDelete && removeEntry(confirmDelete)}
          >
            Revoke
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
