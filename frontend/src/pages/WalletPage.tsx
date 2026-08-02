import { useEffect, useState } from "react";
import { Box } from "@mui/material";
import RewardsWallet from "../components/RewardsWallet";
import { api } from "../api/client";

interface Wallet {
  gold: number;
  silver: number;
  bronze: number;
}
interface Transaction {
  id: string;
  gold: number;
  silver: number;
  bronze: number;
  reason: string;
  created_at: string;
}

export default function WalletPage() {
  const [wallet, setWallet] = useState<Wallet>({ gold: 0, silver: 0, bronze: 0 });
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  useEffect(() => {
    void api.get<{ wallet: Wallet }>("/users/me/wallet").then((res) => setWallet(res.wallet));
    void api
      .get<{ transactions: Transaction[] }>("/users/me/transactions")
      .then((res) => setTransactions(res.transactions));
  }, []);

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, pb: { xs: 10, sm: 3 }, maxWidth: 600, mx: "auto" }}>
      <RewardsWallet wallet={wallet} transactions={transactions} />
    </Box>
  );
}
