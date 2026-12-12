import type { Movement, RadarEvent, Withdrawal } from "./types";
import { STREAMFLOW } from "./watchlist";

type Instruction = {
  programId: string;
  accounts?: string[];
  data?: string;
  program?: string;
  parsed?: {
    type: string;
    info: { source?: string; destination?: string; mint?: string; amount?: string; tokenAmount?: { amount: string } };
  };
};
type Balance = {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
};

export type Transaction = {
  blockTime: number | null;
  transaction: {
    signatures: string[];
    message: { accountKeys: { pubkey: string }[]; instructions: Instruction[] };
  };
  meta: {
    err: unknown;
    preTokenBalances?: Balance[];
    postTokenBalances?: Balance[];
    innerInstructions?: { index: number; instructions: Instruction[] }[] | null;
  } | null;
};

const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const WITHDRAW = "b712469c946da122";
const CREATE = "181ec828051c0777";

function discriminator(data = "") {
  let value = 0n;
  for (const digit of data) {
    const index = alphabet.indexOf(digit);
    if (index < 0) return "";
    value = value * 58n + BigInt(index);
  }
  let hex = value.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  return ("00".repeat(data.match(/^1*/)?.[0].length ?? 0) + hex).slice(0, 16);
}

export function formatAmount(amount: bigint, decimals: number) {
  if (decimals === 0) return String(amount);
  const digits = String(amount).padStart(decimals + 1, "0");
  const tail = digits.slice(-decimals).replace(/0+$/, "");
  return digits.slice(0, -decimals) + (tail ? "." + tail : "");
}

function balanceChange(tx: Transaction, mint: string, account: string) {
  const index = tx.transaction.message.accountKeys.findIndex(({ pubkey }) => pubkey === account);
  const matches = (entry: Balance) => entry.mint === mint && entry.accountIndex === index;
  const before = tx.meta?.preTokenBalances?.find(matches);
  const after = tx.meta?.postTokenBalances?.find(matches);
  const balance = after ?? before;
  if (!balance) return;
  return {
    owner: balance.owner,
    decimals: balance.uiTokenAmount.decimals,
    delta: BigInt(after?.uiTokenAmount.amount ?? 0) - BigInt(before?.uiTokenAmount.amount ?? 0),
  };
}

function transfer(ix: Instruction) {
  const parsed = ix.parsed;
  if (!parsed || !["spl-token", "spl-token-2022"].includes(ix.program ?? "")) return;
  if (parsed.type !== "transfer" && parsed.type !== "transferChecked") return;
  const { source, destination, mint, amount, tokenAmount } = parsed.info;
  const raw = tokenAmount?.amount ?? amount;
  if (!source || !destination || !raw || !/^\d+$/.test(raw) || BigInt(raw) === 0n) return;
  return { source, destination, mint, raw: BigInt(raw) };
}

function inner(tx: Transaction, index: number) {
  return tx.meta?.innerInstructions?.find((group) => group.index === index)?.instructions ?? [];
}

export function observeWithdrawal(tx: Transaction, event: RadarEvent, recipient: string): Withdrawal | undefined {
  if (!tx.meta || tx.meta.err || tx.blockTime == null || tx.blockTime * 1000 < Date.parse(event.scheduledAt)) return;
  const signature = tx.transaction.signatures[0];
  if (!signature) return;
  for (const [index, ix] of tx.transaction.message.instructions.entries()) {
    if (ix.programId !== STREAMFLOW || discriminator(ix.data) !== WITHDRAW) continue;
    if (ix.accounts?.[3] !== event.escrow || ix.accounts?.[1] !== recipient || ix.accounts?.[9] !== event.mint) continue;
    const tokenAccount = ix.accounts[2];
    const change = balanceChange(tx, event.mint, tokenAccount);
    if (!change || change.owner !== recipient || change.delta <= 0n) continue;
    const matched = inner(tx, index).map(transfer).filter((item) =>
      item && item.source === ix.accounts?.[4] && item.destination === tokenAccount &&
      (!item.mint || item.mint === event.mint));
    if (matched.length !== 1 || matched[0]?.raw !== change.delta) continue;
    return {
      signature,
      at: new Date(tx.blockTime * 1000).toISOString(),
      amount: formatAmount(change.delta, change.decimals),
      tokenAccount,
    };
  }
}

export function observeMovement(tx: Transaction, event: RadarEvent, withdrawal: Withdrawal): Movement | undefined {
  if (!tx.meta || tx.meta.err || tx.blockTime == null || tx.blockTime * 1000 < Date.parse(withdrawal.at)) return;
  const signature = tx.transaction.signatures[0];
  if (!signature || signature === withdrawal.signature) return;
  const change = balanceChange(tx, event.mint, withdrawal.tokenAccount);
  if (!change || change.delta >= 0n) return;
  const candidates = tx.transaction.message.instructions.flatMap((ix, index) => {
    const isCreate = ix.programId === STREAMFLOW && discriminator(ix.data) === CREATE &&
      ix.accounts?.[1] === withdrawal.tokenAccount && ix.accounts?.[11] === event.mint;
    return [ix, ...inner(tx, index)].flatMap((instruction) => {
      const item = transfer(instruction);
      if (!item || item.source !== withdrawal.tokenAccount || (item.mint && item.mint !== event.mint)) return [];
      const destination = balanceChange(tx, event.mint, item.destination);
      if (!destination || destination.delta !== item.raw) return [];
      const escrow = isCreate && ix.accounts?.[4] === item.destination ? ix.accounts[3] : undefined;
      return [{ ...item, escrow }];
    });
  });
  const locks = candidates.filter((item) => item.escrow);
  const match = locks.length === 1 ? locks[0] : candidates.length === 1 ? candidates[0] : undefined;
  if (!match || match.raw > -change.delta) return;
  // Attribute other transfers only when the verified credits reconcile to the entire debit.
  const reconciled = candidates.reduce((sum, item) => sum + item.raw, 0n) === -change.delta;
  const additionalTransfers = reconciled ? candidates
    .filter((item) => item !== match)
    .map(({ raw, destination }) => ({ amount: formatAmount(raw, change.decimals), destination })) : [];
  return {
    signature,
    at: new Date(tx.blockTime * 1000).toISOString(),
    amount: formatAmount(match.raw, change.decimals),
    kind: match.escrow ? "new_lock" : "transfer",
    destination: match.escrow ?? match.destination,
    ...(additionalTransfers.length ? { additionalTransfers } : {}),
  };
}
