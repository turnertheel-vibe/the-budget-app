/**
 * Home — projected vs actual, minimal and visual (spec §2.1).
 * Reads from the Plan (projections + split + transactions); it never stores
 * its own numbers. Bucket-paid expenses count toward their label's
 * Needs/Wants category (see computeMonthSummary).
 * The Spending card is a compact Needs/Wants/Savings summary. The Breakdown
 * card shows earning, spending and saving per category, like the spreadsheet
 * Dashboard: Income by source, Expenses by label category, Savings by fund.
 * Rows with a plan show a progress bar (actual inside, planned to its right);
 * rows without one show just the amount.
 */
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { RootStackNavigation } from '../navigation/AppNavigator';
import { useTheme, withAlpha } from '../theme';
import { hairline, radius, space, tabular, type } from '../design';
import { formatMoney, formatMonth } from '../lib/money';
import {
  getMonth,
  listAccounts,
  listLabels,
  listLabelBudgets,
  listOpenItems,
  listProjections,
  listSavingsMovements,
  listTransactions,
  listYearlyGoals,
} from '../lib/queries';
import { isSpendMovement } from '../lib/savings';
import {
  computeMonthSummary,
  monthPace,
  plannedMonthlySavings,
  plannedSplit,
  shiftMonth,
  useHousehold,
} from '../components/useBudget';
import { Bar, Card, CardTitle, EmptyState, ErrorText, IconButton, LoadingView, RowButton, ScreenHeader } from '../components/ui';
import { useMonth } from '../components/MonthContext';
import type { Currency, Label, LabelBudget, Projection, Transaction, YearlyGoal } from '../lib/types';

export function HomeScreen() {
  const { tokens, appearance, setAppearance } = useTheme();
  const navigation = useNavigation<RootStackNavigation>();
  const { householdId, currency, loading: hhLoading, error: hhError } = useHousehold();
  // The viewed month is shared by every tab (MonthContext): changing it here
  // changes it on Activity and Plan too, and switching tabs keeps it.
  const { month, setMonth } = useMonth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ReturnType<typeof computeMonthSummary> | null>(null);
  const [monthRow, setMonthRow] = useState<{
    id: string;
  } | null>(null);
  const [labelCount, setLabelCount] = useState(0);
  const [accountCount, setAccountCount] = useState(0);
  const [openItemCount, setOpenItemCount] = useState(0);
  const [reimbCount, setReimbCount] = useState(0);
  const [labels, setLabels] = useState<Label[]>([]);
  const [labelBudgets, setLabelBudgets] = useState<LabelBudget[]>([]);
  const [projections, setProjections] = useState<Projection[]>([]);
  const [goals, setGoals] = useState<YearlyGoal[]>([]);

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    setError(null);
    const { data: m, error: mErr } = await getMonth(householdId, month);
    if (mErr) {
      setError(mErr);
      setLoading(false);
      return;
    }
    setMonthRow(m);
    const [labelsRes, accountsRes, openRes] = await Promise.all([
      listLabels(householdId),
      listAccounts(householdId),
      listOpenItems(householdId),
    ]);
    const labels: Label[] = labelsRes.data ?? [];
    setLabels(labels);
    setLabelCount(labels.filter((l) => l.is_active).length);
    setAccountCount((accountsRes.data ?? []).filter((a) => a.is_active).length);
    setOpenItemCount((openRes.data ?? []).length);

    if (!m) {
      setSummary(null);
      setLabelBudgets([]);
      setProjections([]);
      setGoals([]);
      setReimbCount(0);
      setLoading(false);
      return;
    }
    const [txRes, projRes, movRes, budRes, goalsRes] = await Promise.all([
      listTransactions(householdId, m.id),
      listProjections(householdId, m.id),
      listSavingsMovements(householdId),
      listLabelBudgets(householdId, m.id),
      listYearlyGoals(householdId, Number(month.slice(0, 4))),
    ]);
    if (txRes.error) setError(txRes.error);
    if (projRes.error) setError(projRes.error);
    if (goalsRes.error) setError(goalsRes.error);
    const txs: Transaction[] = txRes.data ?? [];
    const projs: Projection[] = projRes.data ?? [];
    const bucketPaid = new Set(
      (movRes.data ?? []).filter(isSpendMovement).map((mv) => mv.transaction_id as string),
    );
    setSummary(computeMonthSummary(txs, labels, projs, bucketPaid));
    setProjections(projs);
    setLabelBudgets(budRes.data ?? []);
    setGoals((goalsRes.data ?? []).filter((g) => g.is_active));
    setReimbCount(txs.filter((t) => t.kind === 'reimbursement').length);
    setLoading(false);
  }, [householdId, month]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Breakdown card: earning, spending and saving per category, like the
  // spreadsheet Dashboard. Income by source, Expenses by label category,
  // Savings by fund (label). A row carries its plan (projection, or a label
  // budget in that category) so it can render a progress bar; a row with no
  // plan shows just the actual. Income rows also pick up any income label
  // with actuals but no projected source, so the rows reconcile with the
  // Income header total.
  // NOTE: this useMemo must stay above the early returns below. A hook after
  // a conditional return changes the hook count between renders, which
  // crashes the whole app to a blank page once loading finishes.
  const breakdown = useMemo(() => {
    if (!summary) return null;
    const perLabel = summary.perLabelSpent;
    const budgetByLabel = new Map(labelBudgets.map((b) => [b.label_id, b.planned_cents]));
    const incomeRows = (summary.perSource ?? []).map((s) => ({
      name: s.name,
      actual: s.actual,
      planned: s.projected as number | null,
    }));
    const knownSources = new Set(incomeRows.map((r) => r.name));
    for (const l of labels) {
      if (l.section !== 'Income' || !l.is_active || knownSources.has(l.label)) continue;
      const actual = perLabel.get(l.id) ?? 0;
      if (actual !== 0) incomeRows.push({ name: l.label, actual, planned: null });
    }
    const expByCat = new Map<string, { actual: number; planned: number }>();
    for (const l of labels) {
      if (l.section !== 'Expense' || !l.is_active) continue;
      const entry = expByCat.get(l.category) ?? { actual: 0, planned: 0 };
      entry.actual += perLabel.get(l.id) ?? 0;
      entry.planned += budgetByLabel.get(l.id) ?? 0;
      expByCat.set(l.category, entry);
    }
    const expenseRows = [...expByCat.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, v]) => ({ name, actual: v.actual, planned: v.planned }));
    const savingsRows = labels
      .filter((l) => l.section === 'Savings' && l.is_active)
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((l) => ({ name: l.label, actual: perLabel.get(l.id) ?? 0, planned: null as number | null }));
    return { incomeRows, expenseRows, savingsRows };
  }, [summary, labels, labelBudgets]);
  // Gross saved per fund this month (the Savings rows). The Spending card's
  // Savings figure is the net one from the summary, which subtracts
  // bucket-funded spending; both are $0 while no bucket has been spent from.
  const savingsRowsTotal = breakdown?.savingsRows.reduce((s, r) => s + r.actual, 0) ?? 0;

  if (hhLoading || (loading && !summary && !monthRow)) return <LoadingView />;
  if (hhError || !householdId) {
    return (
      <View style={[styles.container, { backgroundColor: tokens.bg }]}>
        <ErrorText message={hhError ?? 'No household found.'} />
      </View>
    );
  }

  const pace = monthPace(month);
  // Planned Needs/Wants/Savings come from the derived split (label budgets
  // grouped by each label's Needs/Wants flag; Savings from the year's goals,
  // target ÷ 12 each), never from typed percentages.
  const split = plannedSplit(labels, labelBudgets, projections, plannedMonthlySavings(goals));
  const projected = summary?.projectedIncome ?? 0;
  const plannedNeeds = split.needs;
  const plannedWants = split.wants;
  const plannedSavings = split.savings;
  const out = summary?.out ?? 0;
  const left = summary?.leftToSpend ?? projected;
  const overPace = projected > 0 && out > projected * pace;
  const status =
    !summary || projected === 0
      ? 'No plan for this month yet'
      : left < 0
        ? 'Over plan — spending is past projected income'
        : overPace
          ? 'Ahead of pace — spending is running ahead of the month'
          : 'On track — spending is inside the plan so far';

  return (
    <ScrollView
      style={{ backgroundColor: tokens.bg }}
      contentContainerStyle={styles.container}
    >
      <ScreenHeader
        title={formatMonth(month)}
        right={
          <IconButton
            icon={appearance === 'dark' ? 'sunny-outline' : 'moon-outline'}
            label="Toggle appearance"
            onPress={() => setAppearance(appearance === 'dark' ? 'light' : 'dark')}
          />
        }
      />
      <View style={styles.subHeader}>
        <Text style={[type.footnote, { color: tokens.ink2 }]}>Projected vs actual</Text>
        <View style={styles.navRow}>
          <IconButton icon="chevron-back" label="Previous month" onPress={() => setMonth((m) => shiftMonth(m, -1))} filled />
          <IconButton icon="chevron-forward" label="Next month" onPress={() => setMonth((m) => shiftMonth(m, 1))} filled />
        </View>
      </View>

      <ErrorText message={error} />

      {!monthRow ? (
        <Card>
          <EmptyState
            title="No plan for this month yet"
            body="Add a projected income source on the Plan tab and this dashboard will fill in from it."
          />
        </Card>
      ) : (
        <>
          <View style={[styles.hero, { backgroundColor: tokens.brand, shadowColor: tokens.brand }]}>
            <Text style={[styles.heroLabel, { color: tokens.brandInk }]}>Left to spend</Text>
            <Text style={[styles.heroAmount, { color: tokens.brandInk }]}>{formatMoney(left, currency)}</Text>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: left < 0 || overPace ? tokens.dangerSoft : withAlpha(tokens.brandInk, 0.9) },
                ]}
              />
              <Text style={[type.subhead, { color: tokens.brandInk, fontWeight: '600' }]}>{status}</Text>
            </View>
            <View style={{ marginTop: space.lg }}>
              <Bar fill={pace} color={tokens.brandInk} trackColor={withAlpha(tokens.brandInk, 0.28)} />
            </View>
            <Text style={[type.caption, tabular, { color: tokens.brandInk, fontWeight: '600', marginTop: 6, opacity: 0.85 }]}>
              {Math.round(pace * 100)}% through the month
            </Text>
            <View style={styles.miniRow}>
              <View>
                <Text style={[styles.miniLabel, { color: tokens.brandInk }]}>Projected income</Text>
                <Text style={[styles.miniVal, { color: tokens.brandInk }]}>{formatMoney(projected, currency)}</Text>
              </View>
              <View>
                <Text style={[styles.miniLabel, { color: tokens.brandInk }]}>In</Text>
                <Text style={[styles.miniVal, { color: tokens.brandInk }]}>
                  {formatMoney(summary?.incomeActual ?? 0, currency)}
                </Text>
              </View>
              <View>
                <Text style={[styles.miniLabel, { color: tokens.brandInk }]}>Out</Text>
                <Text style={[styles.miniVal, { color: tokens.brandInk }]}>{formatMoney(out, currency)}</Text>
              </View>
            </View>
          </View>

          <Card>
            <CardTitle title="Spending" right={`${formatMoney(out, currency)} out`} />
            <View style={[styles.splitBar, { backgroundColor: tokens.surface2 }]}>
              <View style={{ flex: Math.max(summary?.needsActual ?? 0, 0), backgroundColor: tokens.needs }} />
              <View style={{ flex: Math.max(summary?.wantsActual ?? 0, 0), backgroundColor: tokens.wants }} />
              <View style={{ flex: Math.max(summary?.savingsActual ?? 0, 0), backgroundColor: tokens.savings }} />
            </View>
            <View style={styles.splitStats}>
              <SplitStat label="Needs" actual={summary?.needsActual ?? 0} planned={plannedNeeds} color={tokens.needs} currency={currency} />
              <SplitStat label="Wants" actual={summary?.wantsActual ?? 0} planned={plannedWants} color={tokens.wants} currency={currency} />
              <SplitStat label="Savings" actual={summary?.savingsActual ?? 0} planned={plannedSavings} color={tokens.savings} currency={currency} />
            </View>
          </Card>

          {breakdown ? (
            <Card>
              <CardTitle title="Breakdown" />
              <BreakdownGroup
                title="Income"
                actual={summary?.incomeActual ?? 0}
                planned={projected}
                rows={breakdown.incomeRows}
                currency={currency}
                color={tokens.brand}
              />
              <BreakdownGroup
                title="Expenses"
                actual={(summary?.needsActual ?? 0) + (summary?.wantsActual ?? 0)}
                planned={plannedNeeds + plannedWants}
                rows={breakdown.expenseRows}
                currency={currency}
                color={tokens.needs}
              />
              <BreakdownGroup
                title="Savings"
                actual={savingsRowsTotal}
                planned={plannedSavings}
                rows={breakdown.savingsRows}
                currency={currency}
                color={tokens.savings}
              />
            </Card>
          ) : null}
        </>
      )}

      <Card>
        <CardTitle title="Jump in" />
        <RowButton title="Labels" subtitle={`${labelCount} active labels`} onPress={() => navigation.navigate('Labels')} />
        <RowButton separator title="Accounts" subtitle={`${accountCount} active accounts`} onPress={() => navigation.navigate('Accounts')} />
        {openItemCount > 0 ? (
          <RowButton
            separator
            title="Open Items"
            subtitle={`${openItemCount} charge${openItemCount === 1 ? '' : 's'} waiting on a receipt — see the Activity tab`}
          />
        ) : null}
        <RowButton
          separator
          title="Reimbursement Log"
          subtitle={
            reimbCount > 0
              ? `${reimbCount} reimbursement${reimbCount === 1 ? '' : 's'} this month · gross amounts, for taxes`
              : 'Gross amounts, for taxes'
          }
          onPress={() => navigation.navigate('ReimbursementLog')}
        />
      </Card>
    </ScrollView>
  );
}

function SplitStat({
  label,
  actual,
  planned,
  color,
  currency,
}: {
  label: string;
  actual: number;
  planned: number;
  color: string;
  currency: Currency;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Text style={[type.caption2, { color, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' }]}>
        {label}
      </Text>
      <Text style={[type.subhead, tabular, { color: tokens.ink, fontWeight: '700', marginTop: 3 }]}>
        {formatMoney(actual, currency)}
      </Text>
      <Text style={[type.caption, tabular, { color: tokens.ink2, marginTop: 1 }]}>of {formatMoney(planned, currency)}</Text>
    </View>
  );
}

function ProgressBar({
  actual,
  planned,
  color,
  currency,
}: {
  actual: number;
  planned: number;
  color: string;
  currency: Currency;
}) {
  // Actual inside the bar, planned to its right — no "of" phrasing.
  // The amount's colour flips with the fill: dark on the bare track, white
  // once the fill covers most of the text.
  const { tokens } = useTheme();
  const ratio = planned > 0 ? Math.min(Math.max(actual / planned, 0), 1) : 0;
  const over = planned > 0 && actual > planned;
  return (
    <View style={{ alignItems: 'center', flex: 1.3, flexDirection: 'row', gap: space.sm }}>
      <View style={[styles.progressTrack, { backgroundColor: tokens.surface2 }]}>
        <View
          style={{
            width: `${ratio * 100}%`,
            height: '100%',
            backgroundColor: over ? tokens.danger : color,
            borderRadius: 99,
          }}
        />
        <Text
          style={[
            type.caption,
            tabular,
            {
              position: 'absolute',
              left: 8,
              lineHeight: 20,
              color: ratio >= 0.45 ? tokens.onFill : tokens.ink,
              fontWeight: '700',
            },
          ]}
        >
          {formatMoney(actual, currency)}
        </Text>
      </View>
      <Text
        style={[
          type.subhead,
          tabular,
          { color: tokens.ink2, fontWeight: '600', width: 76, textAlign: 'right' },
        ]}
      >
        {formatMoney(planned, currency)}
      </Text>
    </View>
  );
}

function BreakdownGroup({
  title,
  actual,
  planned,
  rows,
  currency,
  color,
}: {
  title: string;
  actual: number;
  planned: number;
  rows: { name: string; actual: number; planned: number | null }[];
  currency: Currency;
  color: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ marginTop: space.lg }}>
      <View style={styles.breakRow}>
        <Text style={[type.headline, { color: tokens.ink, flex: 1 }]} numberOfLines={1}>
          {title}
        </Text>
        <ProgressBar actual={actual} planned={planned} color={color} currency={currency} />
      </View>
      {rows.map((r) => (
        <View key={r.name} style={styles.breakRow}>
          <Text style={[type.callout, { color: tokens.ink, flex: 1 }]} numberOfLines={1}>
            {r.name}
          </Text>
          {r.planned != null && r.planned > 0 ? (
            <ProgressBar actual={r.actual} planned={r.planned} color={color} currency={currency} />
          ) : (
            <Text style={[type.subhead, tabular, { color: tokens.ink2, fontWeight: '600', textAlign: 'right' }]}>
              {formatMoney(r.actual, currency)}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  breakRow: { alignItems: 'center', flexDirection: 'row', gap: space.md, justifyContent: 'space-between', paddingVertical: 6 },
  // Bottom padding clears the floating material tab bar.
  container: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 112 },
  dot: { borderRadius: 5, height: 10, width: 10 },
  hero: {
    borderRadius: radius.hero,
    marginTop: space.xl,
    padding: space.xl,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 4,
  },
  heroAmount: { fontSize: 40, fontWeight: '700', letterSpacing: -0.5, lineHeight: 46, marginTop: space.xs, fontVariant: ['tabular-nums'] },
  heroLabel: { ...type.caption2, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  miniLabel: { ...type.caption2, fontWeight: '700', letterSpacing: 0.5, opacity: 0.8, textTransform: 'uppercase' },
  miniRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.lg },
  miniVal: { ...type.headline, marginTop: 3, fontVariant: ['tabular-nums'] },
  navRow: { flexDirection: 'row', gap: space.sm },
  progressTrack: { borderRadius: 99, flex: 1, height: 20, justifyContent: 'center', overflow: 'hidden' },
  splitBar: { borderRadius: 99, flexDirection: 'row', height: 10, marginTop: space.md, overflow: 'hidden' },
  splitStats: { flexDirection: 'row', gap: space.md, marginTop: space.md },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: space.sm, marginTop: space.md },
  subHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: space.xs,
  },
});
