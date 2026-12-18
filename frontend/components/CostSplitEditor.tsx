"use client";

import { useEffect, useRef, useState } from "react";
import { InputGroup } from "@heroui/react";
import AssetImage from "@/components/AssetImage";
import { Icon } from "@/components/Icon";
import { currencySymbol, money, type AssignedUser } from "@/lib/types";

export type SplitDraftRow = { userId: string; cost: string };

type PaidMode = "single" | "multiple";
type SplitMode = "equal" | "exact" | "percent" | "shares";

const fmtInput = (n: number): string => {
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(Math.round(n * 100) / 100);
};

/** Split `total` into `count` penny-exact amounts summing to `total`. */
function distributeEvenly(total: number, count: number): number[] {
  if (count <= 0 || !Number.isFinite(total) || total <= 0) return Array(Math.max(0, count)).fill(0);
  const totalCents = Math.round(total * 100);
  const base = Math.floor(totalCents / count);
  const rem = totalCents - base * count;
  return Array.from({ length: count }, (_, i) => (base + (i < rem ? 1 : 0)) / 100);
}

/** Distribute `total` proportionally by positive weights, penny-exact. */
function distributeByWeights(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (sum <= 0 || !Number.isFinite(total) || total <= 0) return weights.map(() => 0);
  const totalCents = Math.round(total * 100);
  const raw = weights.map((w) => (w > 0 ? Math.floor((w / sum) * totalCents) : 0));
  let diff = totalCents - raw.reduce((s, c) => s + c, 0);
  for (let i = 0; i < weights.length && diff > 0; i++) {
    if (weights[i] > 0) {
      raw[i] += 1;
      diff -= 1;
    }
  }
  return raw.map((c) => c / 100);
}

function Avatar({ user, active = false }: { user: AssignedUser; active?: boolean }) {
  if (user.avatarUrl) {
    return (
      <AssetImage
        src={user.avatarUrl}
        alt=""
        width={28}
        height={28}
        className={`size-7 shrink-0 rounded-full object-cover ring-1 ${
          active ? "ring-accent" : "ring-foreground/15"
        }`}
      />
    );
  }
  return (
    <span
      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
        active ? "bg-accent text-accent-foreground" : "bg-accent/15 text-accent"
      }`}
    >
      {user.fullName.slice(0, 1).toUpperCase()}
    </span>
  );
}

function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] || full;
}

function detectInitialPaidMode(paid: SplitDraftRow[], totalCost: number): PaidMode {
  const active = paid.filter((p) => p.userId && Number(p.cost) > 0);
  if (active.length > 1) return "multiple";
  if (active.length === 1 && totalCost > 0) {
    const diff = Math.abs(Number(active[0].cost) - totalCost);
    if (diff > 0.05) return "multiple";
  }
  return "single";
}

function detectInitialSplitMode(
  pax: SplitDraftRow[],
  memberUsers: AssignedUser[],
  totalCost: number
): { mode: SplitMode; equalIds: Set<string> } {
  const allIds = new Set(memberUsers.map((u) => String(u.id)));
  const active = pax.filter((p) => p.userId && Number(p.cost) > 0);
  if (active.length === 0) {
    return { mode: "equal", equalIds: allIds };
  }
  const amounts = active.map((p) => Number(p.cost));
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  const sum = amounts.reduce((s, v) => s + v, 0);
  const isEven = max - min <= 0.02 && (totalCost <= 0 || Math.abs(sum - totalCost) <= 0.05);
  if (isEven) {
    return { mode: "equal", equalIds: new Set(active.map((p) => p.userId)) };
  }
  return { mode: "exact", equalIds: new Set(active.map((p) => p.userId)) };
}

/**
 * Splitwise-style "Paid by" + "Split between" editor.
 *
 * - Paid by: 1-tap single-payer pills OR "Multiple" mode with per-person inputs,
 *   quick split-evenly / fill-remaining helpers, and live balance reconciliation.
 * - Split between: Equal (checkboxes), Exact amounts, Percentages (%), or Shares
 *   (multipliers), all syncing to the underlying `pax` per-user amounts.
 */
export function CostSplitEditor({
  totalCost,
  currency,
  memberUsers,
  paid,
  onPaidChange,
  pax,
  onPaxChange,
}: {
  totalCost: number;
  currency: string;
  memberUsers: AssignedUser[];
  paid: SplitDraftRow[];
  onPaidChange: (rows: SplitDraftRow[]) => void;
  pax: SplitDraftRow[];
  onPaxChange: (rows: SplitDraftRow[]) => void;
}) {
  const sym = currencySymbol(currency);
  const fmt = (v: number) => money(v, currency);

  // ---------- Paid by state ----------
  const [paidMode, setPaidMode] = useState<PaidMode>(() =>
    detectInitialPaidMode(paid, totalCost)
  );
  const paidMap = new Map(paid.filter((p) => p.userId).map((p) => [p.userId, p.cost]));
  const activePayers = paid.filter((p) => p.userId && Number(p.cost) > 0);
  const singlePayerId = paidMode === "single" ? (activePayers[0]?.userId ?? paid[0]?.userId ?? "") : "";
  const paidTotal = paid.reduce((s, p) => s + (Number(p.cost) || 0), 0);
  const paidDiff = Math.round((totalCost - paidTotal) * 100) / 100;

  // ---------- Split between state ----------
  const initialSplit = detectInitialSplitMode(pax, memberUsers, totalCost);
  const [splitMode, setSplitMode] = useState<SplitMode>(initialSplit.mode);
  const [equalIds, setEqualIds] = useState<Set<string>>(initialSplit.equalIds);
  const [pctMap, setPctMap] = useState<Record<string, string>>({});
  const [shareMap, setShareMap] = useState<Record<string, string>>({});

  const paxMap = new Map(pax.filter((p) => p.userId).map((p) => [p.userId, p.cost]));
  const assignedTotal = pax.reduce((s, p) => s + (Number(p.cost) || 0), 0);
  const assignedDiff = Math.round((totalCost - assignedTotal) * 100) / 100;

  // ---------- Sync helpers ----------
  const emitEqual = (ids: Set<string>, total: number) => {
    const ordered = memberUsers.filter((u) => ids.has(String(u.id)));
    // Everyone selected equally → canonical empty array ("shared by all").
    if (ordered.length === memberUsers.length && memberUsers.length > 0) {
      onPaxChange([]);
      return;
    }
    if (ordered.length === 0) {
      onPaxChange([]);
      return;
    }
    const shares = distributeEvenly(total, ordered.length);
    onPaxChange(
      ordered.map((u, i) => ({ userId: String(u.id), cost: fmtInput(shares[i]) }))
    );
  };

  const emitPercent = (map: Record<string, string>, total: number) => {
    const entries = memberUsers
      .map((u) => ({ id: String(u.id), pct: Number(map[String(u.id)]) || 0 }))
      .filter((e) => e.pct > 0);
    if (!entries.length) {
      onPaxChange([]);
      return;
    }
    const pctSum = entries.reduce((s, e) => s + e.pct, 0);
    if (Math.abs(pctSum - 100) <= 0.01 && total > 0) {
      const amounts = distributeByWeights(
        total,
        entries.map((e) => e.pct)
      );
      onPaxChange(entries.map((e, i) => ({ userId: e.id, cost: fmtInput(amounts[i]) })));
    } else {
      onPaxChange(
        entries.map((e) => ({
          userId: e.id,
          cost: fmtInput((total * e.pct) / 100),
        }))
      );
    }
  };

  const emitShares = (map: Record<string, string>, total: number) => {
    const entries = memberUsers
      .map((u) => ({ id: String(u.id), w: Number(map[String(u.id)]) || 0 }))
      .filter((e) => e.w > 0);
    if (!entries.length) {
      onPaxChange([]);
      return;
    }
    const amounts = distributeByWeights(
      total,
      entries.map((e) => e.w)
    );
    onPaxChange(entries.map((e, i) => ({ userId: e.id, cost: fmtInput(amounts[i]) })));
  };

  // Re-sync derived amounts whenever `totalCost` changes.
  const prevTotalRef = useRef(totalCost);
  useEffect(() => {
    if (prevTotalRef.current === totalCost) return;
    prevTotalRef.current = totalCost;

    if (paidMode === "single" && singlePayerId) {
      onPaidChange([{ userId: singlePayerId, cost: totalCost > 0 ? fmtInput(totalCost) : "" }]);
    }
    if (splitMode === "equal") {
      emitEqual(equalIds, totalCost);
    } else if (splitMode === "percent") {
      emitPercent(pctMap, totalCost);
    } else if (splitMode === "shares") {
      emitShares(shareMap, totalCost);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalCost]);

  // ---------- Paid by handlers ----------
  const pickSinglePayer = (uid: string) => {
    setPaidMode("single");
    if (singlePayerId === uid) {
      onPaidChange([]);
      return;
    }
    onPaidChange([{ userId: uid, cost: totalCost > 0 ? fmtInput(totalCost) : "" }]);
  };

  const setPayerAmount = (uid: string, val: string) => {
    const next = new Map(paidMap);
    if (val === "" || Number(val) < 0) next.delete(uid);
    else next.set(uid, val);
    onPaidChange([...next.entries()].map(([userId, cost]) => ({ userId, cost })));
  };

  const splitPaidEvenly = () => {
    const target =
      activePayers.length > 0
        ? memberUsers.filter((u) => activePayers.some((p) => p.userId === String(u.id)))
        : memberUsers;
    if (!target.length) return;
    const shares = distributeEvenly(totalCost, target.length);
    onPaidChange(target.map((u, i) => ({ userId: String(u.id), cost: fmtInput(shares[i]) })));
  };

  const fillPaidRemainder = (uid: string) => {
    const current = Number(paidMap.get(uid) || 0);
    const needed = Math.round((current + paidDiff) * 100) / 100;
    if (needed <= 0) setPayerAmount(uid, "");
    else setPayerAmount(uid, fmtInput(needed));
  };

  // ---------- Split between handlers ----------
  const currentPerUserAmounts = (): Map<string, number> => {
    const out = new Map<string, number>();
    if (pax.length === 0 && memberUsers.length > 0) {
      const shares = distributeEvenly(totalCost, memberUsers.length);
      memberUsers.forEach((u, i) => out.set(String(u.id), shares[i]));
    } else {
      for (const p of pax) {
        if (p.userId) out.set(p.userId, Number(p.cost) || 0);
      }
    }
    return out;
  };

  const switchSplitMode = (nextMode: SplitMode) => {
    if (nextMode === splitMode) return;
    const cur = currentPerUserAmounts();
    const activeIds = new Set(
      [...cur.entries()].filter(([, v]) => v > 0).map(([id]) => id)
    );
    const fallbackIds =
      activeIds.size > 0 ? activeIds : new Set(memberUsers.map((u) => String(u.id)));

    setSplitMode(nextMode);

    if (nextMode === "equal") {
      setEqualIds(fallbackIds);
      emitEqual(fallbackIds, totalCost);
    } else if (nextMode === "exact") {
      onPaxChange(
        memberUsers
          .filter((u) => (cur.get(String(u.id)) ?? 0) > 0)
          .map((u) => ({ userId: String(u.id), cost: fmtInput(cur.get(String(u.id)) ?? 0) }))
      );
    } else if (nextMode === "percent") {
      const nextPct: Record<string, string> = {};
      if (totalCost > 0 && activeIds.size > 0) {
        for (const u of memberUsers) {
          const id = String(u.id);
          const amt = cur.get(id) ?? 0;
          if (amt > 0) nextPct[id] = fmtInput((amt / totalCost) * 100);
        }
      } else {
        const even = distributeEvenly(100, fallbackIds.size);
        let idx = 0;
        for (const u of memberUsers) {
          const id = String(u.id);
          if (fallbackIds.has(id)) nextPct[id] = fmtInput(even[idx++]);
        }
      }
      setPctMap(nextPct);
      emitPercent(nextPct, totalCost);
    } else if (nextMode === "shares") {
      const nextShares: Record<string, string> = {};
      for (const u of memberUsers) {
        const id = String(u.id);
        nextShares[id] = fallbackIds.has(id) ? "1" : "0";
      }
      setShareMap(nextShares);
      emitShares(nextShares, totalCost);
    }
  };

  const toggleEqualUser = (uid: string) => {
    const next = new Set(equalIds);
    if (next.has(uid)) {
      if (next.size <= 1) return; // keep at least one person selected
      next.delete(uid);
    } else {
      next.add(uid);
    }
    setEqualIds(next);
    emitEqual(next, totalCost);
  };

  const selectAllEqual = () => {
    const all = new Set(memberUsers.map((u) => String(u.id)));
    setEqualIds(all);
    emitEqual(all, totalCost);
  };

  const setExactAmount = (uid: string, val: string) => {
    const next = new Map(paxMap);
    if (val === "" || Number(val) < 0) next.delete(uid);
    else next.set(uid, val);
    onPaxChange([...next.entries()].map(([userId, cost]) => ({ userId, cost })));
  };

  const fillSplitRemainder = (uid: string) => {
    const current = Number(paxMap.get(uid) || 0);
    const needed = Math.round((current + assignedDiff) * 100) / 100;
    if (needed <= 0) setExactAmount(uid, "");
    else setExactAmount(uid, fmtInput(needed));
  };

  const setPercentVal = (uid: string, val: string) => {
    const next = { ...pctMap, [uid]: val };
    setPctMap(next);
    emitPercent(next, totalCost);
  };

  const setShareVal = (uid: string, val: string) => {
    const next = { ...shareMap, [uid]: val };
    setShareMap(next);
    emitShares(next, totalCost);
  };

  const stepShare = (uid: string, delta: number) => {
    const cur = Number(shareMap[uid] || 0);
    const next = Math.max(0, Math.round((cur + delta) * 10) / 10);
    setShareVal(uid, String(next));
  };

  if (memberUsers.length === 0) {
    return (
      <p className="text-xs text-muted sm:col-span-2">
        No travelers assigned to this trip yet — assign users to split and track payments.
      </p>
    );
  }

  const pctTotal = memberUsers.reduce((s, u) => s + (Number(pctMap[String(u.id)]) || 0), 0);
  const pctDiff = Math.round((100 - pctTotal) * 100) / 100;
  const totalShares = memberUsers.reduce((s, u) => s + (Number(shareMap[String(u.id)]) || 0), 0);

  const equalSharesList = distributeEvenly(totalCost, equalIds.size);
  const equalShareByUid = new Map<string, number>();
  let eqIdx = 0;
  for (const u of memberUsers) {
    const id = String(u.id);
    if (equalIds.has(id)) equalShareByUid.set(id, equalSharesList[eqIdx++] ?? 0);
  }

  const splitTabs: { id: SplitMode; symbol: string; label: string }[] = [
    { id: "equal", symbol: "=", label: "Equal" },
    { id: "exact", symbol: sym, label: "Exact" },
    { id: "percent", symbol: "%", label: "%" },
    { id: "shares", symbol: "÷", label: "Shares" },
  ];

  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      {/* ==================== 1. PAID BY ==================== */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Icon name="card" className="text-xs text-accent" />
            <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Paid by
            </span>
            {paidMode === "single" && singlePayerId && totalCost > 0 && (
              <span className="rounded-md bg-accent/10 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-accent">
                {fmt(totalCost)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {paidMode === "multiple" && totalCost > 0 && (
              <button
                type="button"
                onClick={splitPaidEvenly}
                className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium text-accent transition-colors hover:bg-accent/10"
              >
                Split evenly
              </button>
            )}
            {paid.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onPaidChange([]);
                  setPaidMode("single");
                }}
                className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-foreground/6 hover:text-foreground"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* One-tap payer pills + Multiple toggle */}
        <div className="flex flex-wrap gap-1.5">
          {memberUsers.map((u) => {
            const uid = String(u.id);
            const isSelected = paidMode === "single" && singlePayerId === uid;
            return (
              <button
                key={uid}
                type="button"
                onClick={() => pickSinglePayer(uid)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs font-medium transition-all ${
                  isSelected
                    ? "border-accent bg-accent/12 text-accent shadow-2xs"
                    : "border-border/70 bg-foreground/[0.03] text-foreground/85 hover:border-accent/40"
                }`}
              >
                <Avatar user={u} active={isSelected} />
                <span>{firstName(u.fullName)}</span>
              </button>
            );
          })}
          {memberUsers.length > 1 && (
            <button
              type="button"
              onClick={() => {
                if (paidMode === "multiple") {
                  setPaidMode("single");
                  if (activePayers.length > 0) {
                    onPaidChange([
                      {
                        userId: activePayers[0].userId,
                        cost: totalCost > 0 ? fmtInput(totalCost) : "",
                      },
                    ]);
                  }
                } else {
                  setPaidMode("multiple");
                }
              }}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                paidMode === "multiple"
                  ? "border-accent bg-accent text-accent-foreground shadow-2xs"
                  : "border-dashed border-border bg-transparent text-muted hover:border-accent/50 hover:text-foreground"
              }`}
            >
              <Icon name="users" className="text-[11px]" />
              <span>Multiple</span>
            </button>
          )}
        </div>

        {/* Multiple payers input list */}
        {paidMode === "multiple" && (
          <div className="flex flex-col gap-1.5 pt-1">
            {memberUsers.map((u) => {
              const uid = String(u.id);
              const val = paidMap.get(uid) ?? "";
              const hasAmt = Number(val) > 0;
              return (
                <div
                  key={uid}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                    hasAmt ? "bg-accent/[0.06]" : "bg-foreground/[0.02]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar user={u} active={hasAmt} />
                    <span className="truncate text-sm font-medium text-foreground">
                      {u.fullName}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {totalCost > 0 && Math.abs(paidDiff) > 0.01 && (
                      <button
                        type="button"
                        onClick={() => fillPaidRemainder(uid)}
                        title="Fill remaining amount"
                        className="cursor-pointer rounded-md bg-foreground/6 px-1.5 py-1 text-[10px] font-medium text-muted transition-colors hover:bg-accent/15 hover:text-accent"
                      >
                        {paidDiff > 0 ? `+${fmtInput(paidDiff)}` : "Fit"}
                      </button>
                    )}
                    <InputGroup className="w-32">
                      <InputGroup.Input
                        type="number"
                        inputMode="decimal"
                        placeholder="0"
                        value={val}
                        onChange={(e) => setPayerAmount(uid, e.target.value)}
                      />
                      <InputGroup.Suffix>{sym}</InputGroup.Suffix>
                    </InputGroup>
                  </div>
                </div>
              );
            })}

            {/* Live Paid reconciliation bar */}
            {totalCost > 0 && (
              <div className="mt-1 flex items-center justify-between rounded-lg bg-foreground/[0.04] px-2.5 py-1.5 text-xs">
                <span className="font-mono tabular-nums text-muted">
                  Paid {fmt(paidTotal)} of {fmt(totalCost)}
                </span>
                {Math.abs(paidDiff) <= 0.01 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-[oklch(0.6_0.15_150)]">
                    <Icon name="check" /> Balanced
                  </span>
                ) : paidDiff > 0 ? (
                  <span className="font-mono font-medium tabular-nums text-warning">
                    {fmt(paidDiff)} left
                  </span>
                ) : (
                  <span className="font-mono font-medium tabular-nums text-danger">
                    {fmt(-paidDiff)} over
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {paid.length === 0 && paidMode === "single" && (
          <p className="text-[11px] text-muted">
            Tap who paid to include in Settle up (also marks this item confirmed).
          </p>
        )}
      </div>

      {/* ==================== 2. SPLIT BETWEEN ==================== */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Icon name="users" className="text-xs text-accent" />
            <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Split between
            </span>
          </div>

          {/* Splitwise-style segmented mode switcher */}
          <div
            role="tablist"
            aria-label="Split method"
            className="inline-flex rounded-lg border border-border/70 bg-foreground/[0.04] p-0.5"
          >
            {splitTabs.map((t) => {
              const active = splitMode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchSplitMode(t.id)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-all ${
                    active
                      ? "bg-surface text-accent shadow-2xs ring-1 ring-border/60"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  <span className="font-mono opacity-80">{t.symbol}</span>
                  <span className="hidden xs:inline sm:inline">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ---- Mode A: EQUAL ---- */}
        {splitMode === "equal" && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>
                {equalIds.size === memberUsers.length
                  ? `Everyone (${memberUsers.length}) splits equally`
                  : `${equalIds.size} of ${memberUsers.length} split equally`}
              </span>
              {equalIds.size < memberUsers.length && (
                <button
                  type="button"
                  onClick={selectAllEqual}
                  className="cursor-pointer font-medium text-accent hover:underline"
                >
                  Select everyone
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {memberUsers.map((u) => {
                const uid = String(u.id);
                const checked = equalIds.has(uid);
                const share = equalShareByUid.get(uid) ?? 0;
                return (
                  <button
                    key={uid}
                    type="button"
                    onClick={() => toggleEqualUser(uid)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-all ${
                      checked
                        ? "border-accent/50 bg-accent/[0.07]"
                        : "border-border/60 bg-foreground/[0.02] opacity-65 hover:opacity-100"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className={`flex size-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                          checked
                            ? "border-accent bg-accent text-accent-foreground"
                            : "border-border bg-surface"
                        }`}
                      >
                        {checked && "✓"}
                      </span>
                      <Avatar user={u} active={checked} />
                      <span className="truncate text-sm font-medium text-foreground">
                        {u.fullName}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-xs font-semibold tabular-nums ${
                        checked ? "text-foreground" : "text-muted"
                      }`}
                    >
                      {checked && totalCost > 0 ? fmt(share) : "—"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ---- Mode B: EXACT AMOUNTS ---- */}
        {splitMode === "exact" && (
          <div className="flex flex-col gap-1.5">
            {memberUsers.map((u) => {
              const uid = String(u.id);
              const val = paxMap.get(uid) ?? "";
              const hasAmt = Number(val) > 0;
              return (
                <div
                  key={uid}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                    hasAmt ? "bg-accent/[0.06]" : "bg-foreground/[0.02]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar user={u} active={hasAmt} />
                    <span className="truncate text-sm font-medium text-foreground">
                      {u.fullName}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {totalCost > 0 && Math.abs(assignedDiff) > 0.01 && (
                      <button
                        type="button"
                        onClick={() => fillSplitRemainder(uid)}
                        title="Fill remaining amount"
                        className="cursor-pointer rounded-md bg-foreground/6 px-1.5 py-1 text-[10px] font-medium text-muted transition-colors hover:bg-accent/15 hover:text-accent"
                      >
                        {assignedDiff > 0 ? `+${fmtInput(assignedDiff)}` : "Fit"}
                      </button>
                    )}
                    <InputGroup className="w-32">
                      <InputGroup.Input
                        type="number"
                        inputMode="decimal"
                        placeholder="0"
                        value={val}
                        onChange={(e) => setExactAmount(uid, e.target.value)}
                      />
                      <InputGroup.Suffix>{sym}</InputGroup.Suffix>
                    </InputGroup>
                  </div>
                </div>
              );
            })}

            {totalCost > 0 && (
              <div className="mt-1 flex items-center justify-between rounded-lg bg-foreground/[0.04] px-2.5 py-1.5 text-xs">
                <span className="font-mono tabular-nums text-muted">
                  Assigned {fmt(assignedTotal)} of {fmt(totalCost)}
                </span>
                {Math.abs(assignedDiff) <= 0.01 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-[oklch(0.6_0.15_150)]">
                    <Icon name="check" /> Balanced
                  </span>
                ) : assignedDiff > 0 ? (
                  <span className="font-mono font-medium tabular-nums text-warning">
                    {fmt(assignedDiff)} left
                  </span>
                ) : (
                  <span className="font-mono font-medium tabular-nums text-danger">
                    {fmt(-assignedDiff)} over
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* ---- Mode C: PERCENTAGES (%) ---- */}
        {splitMode === "percent" && (
          <div className="flex flex-col gap-1.5">
            {memberUsers.map((u) => {
              const uid = String(u.id);
              const val = pctMap[uid] ?? "";
              const pct = Number(val) || 0;
              const amt = Number(paxMap.get(uid) || 0);
              return (
                <div
                  key={uid}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                    pct > 0 ? "bg-accent/[0.06]" : "bg-foreground/[0.02]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar user={u} active={pct > 0} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-foreground">
                        {u.fullName}
                      </div>
                      {totalCost > 0 && pct > 0 && (
                        <div className="font-mono text-[11px] tabular-nums text-muted">
                          = {fmt(amt)}
                        </div>
                      )}
                    </div>
                  </div>
                  <InputGroup className="w-28 shrink-0">
                    <InputGroup.Input
                      type="number"
                      inputMode="decimal"
                      placeholder="0"
                      value={val}
                      onChange={(e) => setPercentVal(uid, e.target.value)}
                    />
                    <InputGroup.Suffix>%</InputGroup.Suffix>
                  </InputGroup>
                </div>
              );
            })}

            <div className="mt-1 flex items-center justify-between rounded-lg bg-foreground/[0.04] px-2.5 py-1.5 text-xs">
              <span className="font-mono tabular-nums text-muted">
                Total {Math.round(pctTotal * 100) / 100}% of 100%
              </span>
              {Math.abs(pctDiff) <= 0.01 ? (
                <span className="inline-flex items-center gap-1 font-medium text-[oklch(0.6_0.15_150)]">
                  <Icon name="check" /> 100%
                </span>
              ) : pctDiff > 0 ? (
                <span className="font-mono font-medium tabular-nums text-warning">
                  {pctDiff}% left
                </span>
              ) : (
                <span className="font-mono font-medium tabular-nums text-danger">
                  {-pctDiff}% over
                </span>
              )}
            </div>
          </div>
        )}

        {/* ---- Mode D: SHARES ---- */}
        {splitMode === "shares" && (
          <div className="flex flex-col gap-1.5">
            {memberUsers.map((u) => {
              const uid = String(u.id);
              const val = shareMap[uid] ?? "0";
              const w = Number(val) || 0;
              const amt = Number(paxMap.get(uid) || 0);
              return (
                <div
                  key={uid}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                    w > 0 ? "bg-accent/[0.06]" : "bg-foreground/[0.02]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar user={u} active={w > 0} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-foreground">
                        {u.fullName}
                      </div>
                      {totalCost > 0 && w > 0 && (
                        <div className="font-mono text-[11px] tabular-nums text-muted">
                          = {fmt(amt)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Decrease shares for ${u.fullName}`}
                      onClick={() => stepShare(uid, -1)}
                      className="flex size-7 cursor-pointer items-center justify-center rounded-lg border border-border/70 bg-surface text-sm font-bold text-muted transition-colors hover:border-accent/50 hover:text-foreground"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.5"
                      aria-label={`Shares for ${u.fullName}`}
                      value={val}
                      onChange={(e) => setShareVal(uid, e.target.value)}
                      className="h-7 w-14 rounded-lg border border-border/70 bg-surface text-center font-mono text-sm tabular-nums text-foreground focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={`Increase shares for ${u.fullName}`}
                      onClick={() => stepShare(uid, 1)}
                      className="flex size-7 cursor-pointer items-center justify-center rounded-lg border border-border/70 bg-surface text-sm font-bold text-muted transition-colors hover:border-accent/50 hover:text-foreground"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="mt-1 flex items-center justify-between rounded-lg bg-foreground/[0.04] px-2.5 py-1.5 text-xs text-muted">
              <span className="font-mono tabular-nums">
                {Math.round(totalShares * 100) / 100}{" "}
                {totalShares === 1 ? "share" : "shares"} total
              </span>
              {totalShares > 0 && totalCost > 0 && (
                <span className="font-mono tabular-nums">
                  {fmt(totalCost / totalShares)} / share
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
