/**
 * Savings — one pool, buckets filled only from it (spec §2.5).
 * The pool is a derived view (v_savings_pool_balance), never a stored
 * number; bucket balances are sums of movements. Moves out of a bucket
 * require a written reason; allocations do not. Movement history never
 * fabricates a reason: bucket-paid expenses are a distinct "spend" entry
 * with no quoted reason — only pool↔bucket moves show the user-typed
 * reason in quotes.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../theme';
import { hairline, radius, space, tabular, type } from '../design';
import { dollarsToCents, formatDate, formatMoney, formatMonth } from '../lib/money';
import {
  getSavingsPoolBalance,
  listSavingsFundBalances,
  listSavingsFunds,
  listSavingsMovements,
  listYearlyGoals,
} from '../lib/queries';
import {
  allocateToBucket,
  deactivateSavingsFund,
  insertSavingsFund,
  isSpendMovement,
  releaseFromBucket,
  renameSavingsFund,
} from '../lib/savings';
import { logAudit } from '../lib/queries';
import { plannedMonthlySavings, resultError, useHousehold } from '../components/useBudget';
import { Bar, Card, CardTitle, EmptyState, ErrorText, FieldLabel, InfoLabel, InfoTip, LoadingView, OverflowMenu, PrimaryButton, ScreenHeader, SegControl, SplitBar, TextField, TextLink } from '../components/ui';
import { useMonth } from '../components/MonthContext';
import type { SavingsFund, SavingsFundMovement } from '../lib/types';

export function SavingsScreen() {
  const { tokens } = useTheme();
  const { householdId, currency, dateFormat, loading: hhLoading, error: hhError } = useHousehold();
  // The viewed month is shared by every tab (MonthContext): the subtitle
  // and the planned savings below follow the month set on Home, Activity
  // or Plan, instead of always showing the current month.
  const { month } = useMonth();
  const [loading, setLoading] = useState(true);
  // Only the first load shows the loading screen; later tab focuses refresh
  // silently in the background so the tab stays where you left it.
  const hasLoaded = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [poolCents, setPoolCents] = useState(0);
  const [funds, setFunds] = useState<SavingsFund[]>([]);
  const [balances, setBalances] = useState<Map<string, number>>(new Map());
  const [movements, setMovements] = useState<SavingsFundMovement[]>([]);
  const [plannedSavings, setPlannedSavings] = useState(0);
  const [selectedFund, setSelectedFund] = useState<SavingsFund | null>(null);
  const [addingFund, setAddingFund] = useState(false);
  const [fundName, setFundName] = useState('');
  const [fundTarget, setFundTarget] = useState('');

  const load = useCallback(async () => {
    if (!householdId) return;
    if (!hasLoaded.current) setLoading(true);
    setError(null);
    const [poolRes, fundsRes, balRes, movRes, goalsRes] = await Promise.all([
      getSavingsPoolBalance(householdId),
      listSavingsFunds(householdId),
      listSavingsFundBalances(householdId),
      listSavingsMovements(householdId),
      listYearlyGoals(householdId, Number(month.slice(0, 4))),
    ]);
    if (poolRes.error) setError(poolRes.error);
    if (fundsRes.error) setError(fundsRes.error);
    if (goalsRes.error) setError(goalsRes.error);
    setPoolCents(poolRes.data?.pool_cents ?? 0);
    setFunds((fundsRes.data ?? []).filter((f) => f.is_active));
    setBalances(new Map((balRes.data ?? []).map((b) => [b.fund_id, b.balance_cents])));
    setMovements(movRes.data ?? []);
    // Planned saving comes from this year's goals (each target ÷ 12), the
    // same figure the Plan and Home split show — never a stored percentage.
    setPlannedSavings(plannedMonthlySavings((goalsRes.data ?? []).filter((g) => g.is_active)));
    hasLoaded.current = true;
    setLoading(false);
  }, [householdId, month]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const totalInBuckets = useMemo(
    () => funds.reduce((s, f) => s + (balances.get(f.id) ?? 0), 0),
    [funds, balances],
  );
  const total = poolCents + totalInBuckets;

  const addFund = async () => {
    if (!householdId || !fundName.trim()) return;
    // target_pct is a share of total saved (0–100); there is no money-goal
    // column on savings_funds, so the money target is derived from the %.
    const pct = fundTarget.trim() ? Number(fundTarget.trim()) : null;
    if (pct !== null && (Number.isNaN(pct) || pct < 0 || pct > 100)) {
      setError('Target must be a percentage between 0 and 100.');
      return;
    }
    const res = await insertSavingsFund(fundName.trim(), pct, householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    setFundName('');
    setFundTarget('');
    setAddingFund(false);
    load();
  };

  if (hhLoading || loading) return <LoadingView />;
  if (hhError || !householdId) {
    return (
      <View style={[styles.container, { backgroundColor: tokens.bg }]}>
        <ErrorText message={hhError ?? 'No household found.'} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: tokens.bg }}
      contentContainerStyle={styles.container}
    >
      <ScreenHeader
        title="Savings"
        subtitle={`${formatMonth(month)} · this month's plan earmarks ${formatMoney(plannedSavings, currency)} for savings`}
      />
      <ErrorText message={error} />

      <Card>
        <CardTitle
          title="Total saved"
          right={formatMoney(total, currency)}
          info="Buckets are filled only from the pool — the pool is what's left after every bucket move."
        />
        <SplitBar
          segments={[
            { value: totalInBuckets, color: tokens.brand },
            { value: poolCents, color: tokens.unallocated },
          ]}
        />
        <View style={styles.legend}>
          <Text style={[type.footnote, tabular, { color: tokens.ink2 }]}>In buckets {formatMoney(totalInBuckets, currency)}</Text>
          <Text style={[type.footnote, tabular, { color: tokens.ink2 }]}>Waiting in the pool {formatMoney(poolCents, currency)}</Text>
        </View>
      </Card>

      <Card>
        <CardTitle
          title="Unallocated pool"
          right={formatMoney(poolCents, currency)}
          info="Savings you've logged this month that isn't in a bucket yet. Move it into a bucket below."
        />
        {poolCents <= 0 ? (
          <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.sm }]}>
            The pool is empty — log a Savings transaction first, or release money back from a bucket.
          </Text>
        ) : null}
      </Card>

      {funds.length === 0 ? (
        <Card>
          <EmptyState title="No buckets yet" body="Add a bucket below, then move pool money into it." />
        </Card>
      ) : (
        funds.map((f) => {
          const balance = balances.get(f.id) ?? 0;
          // Money target derived from the percentage: this bucket's share of
          // everything saved (pool + all buckets). No target_cents column exists.
          const targetAmount =
            f.target_pct != null && total > 0 ? Math.round((total * f.target_pct) / 100) : null;
          const pct = targetAmount && targetAmount > 0 ? Math.min(1, balance / targetAmount) : 0;
          return (
            <Pressable
              key={f.id}
              onPress={() => setSelectedFund(selectedFund?.id === f.id ? null : f)}
              accessibilityRole="button"
              accessibilityState={{ expanded: selectedFund?.id === f.id }}
              style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
            >
              <Card>
                <View style={styles.bucketTop}>
                  <Text style={[type.headline, { color: tokens.ink, flex: 1 }]} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={[type.headline, tabular, { color: tokens.ink }]}>
                    {formatMoney(balance, currency)}
                  </Text>
                  <Ionicons
                    name={selectedFund?.id === f.id ? 'chevron-down' : 'chevron-forward'}
                    size={18}
                    color={tokens.ink3}
                  />
                </View>
                {targetAmount ? (
                  <>
                    <View style={{ marginTop: space.sm }}>
                      <Bar fill={pct} color={tokens.brand} />
                    </View>
                    <Text style={[type.footnote, tabular, { color: tokens.ink2, marginTop: 6 }]}>
                      {Math.round(pct * 100)}% of {formatMoney(targetAmount, currency)} goal ({f.target_pct}% of total saved)
                    </Text>
                  </>
                ) : (
                  <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.xs }]}>No target set</Text>
                )}
                {selectedFund?.id === f.id ? (
                  <BucketDetail
                    fund={f}
                    balance={balance}
                    poolCents={poolCents}
                    movements={movements.filter((mv) => mv.fund_id === f.id)}
                    currency={currency}
                    dateFormat={dateFormat}
                    onDone={load}
                    onError={setError}
                  />
                ) : null}
              </Card>
            </Pressable>
          );
        })
      )}

      <Card>
        <CardTitle title="Add a bucket" />
        {addingFund ? (
          <>
            <View style={{ gap: space.sm }}>
              <TextField placeholder="Bucket name" value={fundName} onChangeText={setFundName} />
              <TextField
                amount
                placeholder="Target % of total saved (optional, 0–100)"
                value={fundTarget}
                onChangeText={(v) => setFundTarget(v.replace(/[^0-9.]/g, ''))}
                keyboardType="decimal-pad"
              />
            </View>
            <PrimaryButton label="Add bucket" disabled={!fundName.trim()} onPress={addFund} />
            <TextLink label="Cancel" align="center" color={tokens.ink2} onPress={() => setAddingFund(false)} />
          </>
        ) : (
          <TextLink label="+ Add a bucket" onPress={() => setAddingFund(true)} />
        )}
      </Card>

      <Card>
        <CardTitle title="Recent movement" />
        {movements.length === 0 ? (
          <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.xs }]}>No movements yet.</Text>
        ) : (
          movements
            .slice(0, 15)
            .map((mv, i) => (
              <MovementRow key={mv.id} mv={mv} funds={funds} currency={currency} dateFormat={dateFormat} separator={i > 0} />
            ))
        )}
      </Card>
    </ScrollView>
  );
}

function MovementRow({
  mv,
  funds,
  currency,
  dateFormat,
  separator,
}: {
  mv: SavingsFundMovement;
  funds: SavingsFund[];
  currency: Parameters<typeof formatMoney>[1];
  dateFormat: Parameters<typeof formatDate>[1];
  separator?: boolean;
}) {
  const { tokens } = useTheme();
  const fundName = funds.find((f) => f.id === mv.fund_id)?.name ?? 'Bucket';
  // Spends are withdrawals with a linked transaction (there is no 'spend'
  // movement_type in the v2/v3 check constraint). Only user-initiated
  // releases carry a reason; spends never show one.
  const isSpend = isSpendMovement(mv);
  const label =
    mv.movement_type === 'allocation'
      ? `Pool → ${fundName}`
      : isSpend
        ? `Spent from ${fundName}`
        : mv.movement_type === 'withdrawal'
          ? `${fundName} → pool`
          : `Adjustment · ${fundName}`;
  return (
    <View
      style={[
        styles.moveRow,
        separator ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null,
      ]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.callout, { color: tokens.ink, fontWeight: '600' }]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]}>
          {formatDate(mv.created_at.slice(0, 10), dateFormat)}
          {mv.movement_type === 'withdrawal' && !isSpend && mv.reason ? ` · “${mv.reason}”` : ''}
          {isSpend ? ' · bucket-paid expense' : ''}
        </Text>
      </View>
      <Text
        style={[
          type.callout,
          tabular,
          { color: mv.movement_type === 'allocation' ? tokens.brand : tokens.ink, fontWeight: '600' },
        ]}
      >
        {mv.amount_cents >= 0 ? '+' : '−'}
        {formatMoney(Math.abs(mv.amount_cents), currency)}
      </Text>
    </View>
  );
}

function BucketDetail({
  fund,
  balance,
  poolCents,
  movements,
  currency,
  dateFormat,
  onDone,
  onError,
}: {
  fund: SavingsFund;
  balance: number;
  poolCents: number;
  movements: SavingsFundMovement[];
  currency: Parameters<typeof formatMoney>[1];
  dateFormat: Parameters<typeof formatDate>[1];
  onDone: () => void;
  onError: (msg: string | null) => void;
}) {
  const { tokens } = useTheme();
  const [mode, setMode] = useState<'allocate' | 'release'>('allocate');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState(fund.name);
  const [renaming, setRenaming] = useState(false);

  const cents = dollarsToCents(amount);
  const max = mode === 'allocate' ? poolCents : balance;
  const reasonRequired = mode === 'release';
  const canMove =
    cents != null && cents > 0 && cents <= max && (!reasonRequired || reason.trim().length > 0) && !busy;

  const move = async () => {
    if (!canMove || cents == null) return;
    setBusy(true);
    setError(null);
    const res =
      mode === 'allocate'
        ? await allocateToBucket(fund.id, cents)
        : await releaseFromBucket(fund.id, cents, reason.trim());
    const err = resultError(res);
    if (err) {
      setError(err);
      setBusy(false);
      return;
    }
    await logAudit(
      mode === 'allocate' ? 'savings.allocated' : 'savings.released',
      'savings_fund_movements',
      fund.id,
      { fund: fund.name, amount_cents: cents, reason: mode === 'release' ? reason.trim() : null },
    ).catch(() => undefined);
    setAmount('');
    setReason('');
    setBusy(false);
    onDone();
  };

  const rename = async () => {
    if (!newName.trim()) return;
    const res = await renameSavingsFund(fund.id, newName.trim());
    const err = resultError(res);
    if (err) {
      onError(err);
      return;
    }
    setRenaming(false);
    onDone();
  };

  const deactivate = async () => {
    if (balance !== 0) {
      setError('Move the money out of this bucket before deactivating it.');
      return;
    }
    const res = await deactivateSavingsFund(fund.id);
    const err = resultError(res);
    if (err) {
      onError(err);
      return;
    }
    onDone();
  };

  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ alignItems: 'flex-end' }}>
        <OverflowMenu
          items={[
            {
              label: 'Rename bucket',
              onPress: () => {
                setNewName(fund.name);
                setRenaming(true);
              },
            },
            { label: 'Deactivate bucket', danger: true, onPress: deactivate },
          ]}
        />
      </View>
      <View style={[styles.moveBox, { backgroundColor: tokens.surface2 }]}>
        <SegControl
          options={['Pool → bucket', 'Bucket → pool'] as const}
          value={mode === 'allocate' ? 'Pool → bucket' : 'Bucket → pool'}
          onChange={(v) => setMode(v === 'Pool → bucket' ? 'allocate' : 'release')}
        />
        <Text style={[type.footnote, tabular, { color: tokens.ink2, marginTop: space.md, marginBottom: 6 }]}>
          Available: {formatMoney(max, currency)}
        </Text>
        <View style={{ gap: space.sm }}>
          <TextField
            amount
            placeholder="Amount"
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            style={{ backgroundColor: tokens.surface }}
          />
          {reasonRequired ? (
            <TextField
              placeholder="Reason (required — why is this money leaving the bucket?)"
              value={reason}
              onChangeText={setReason}
              style={{ backgroundColor: tokens.surface }}
            />
          ) : null}
        </View>
        {cents != null && cents > max ? (
          <Text style={[type.footnote, { color: tokens.danger, marginTop: space.sm }]}>
            That&apos;s more than the {mode === 'allocate' ? 'pool' : 'bucket'} holds.
          </Text>
        ) : null}
        <ErrorText message={error} />
        <PrimaryButton
          label={busy ? 'Moving…' : mode === 'allocate' ? 'Move into bucket' : 'Move back to pool'}
          disabled={!canMove}
          onPress={move}
        />
        <InfoTip text="Spending from a bucket happens in the Add sheet (“Pay from savings?”) — it writes one linked transaction + movement pair." />
      </View>

      <FieldLabel>Movement history</FieldLabel>
      {movements.length === 0 ? (
        <Text style={[type.footnote, { color: tokens.ink2 }]}>No movements for this bucket yet.</Text>
      ) : (
        movements.map((mv, i) => (
          <MovementRow key={mv.id} mv={mv} funds={[fund]} currency={currency} dateFormat={dateFormat} separator={i > 0} />
        ))
      )}

      {renaming ? (
        <>
          <InfoLabel
            label="Rename bucket"
            info={`The target (${fund.target_pct ?? '—'}% of total saved) is set when the bucket is created.`}
          />
          <TextField value={newName} onChangeText={setNewName} />
          <PrimaryButton label="Save bucket name" onPress={rename} />
          <TextLink
            label="Cancel"
            align="center"
            color={tokens.ink2}
            onPress={() => {
              setNewName(fund.name);
              setRenaming(false);
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bucketTop: { alignItems: 'center', flexDirection: 'row', gap: space.sm },
  // Bottom padding clears the floating material tab bar.
  container: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 112 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md },
  moveBox: { borderRadius: radius.card, marginTop: space.xs, padding: space.lg },
  moveRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.md,
    minHeight: 44,
    paddingVertical: space.md,
  },
});
