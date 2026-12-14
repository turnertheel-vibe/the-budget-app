/**
 * Add Transaction — modal sheet (spec §2.4).
 *
 * Keypad, a single +/− toggle, section control, Most-recent label picker,
 * and "Pay from savings?" yes/no (default No). A negative entry's kind is
 * chosen on this sheet for Expense labels — Reimbursement, Refund, or Cash
 * back (saved with a REIMB / REFUND / REWARDS prefix, netting against the
 * label); a negative on an Income label is a repayment. The choice defaults
 * to Reimbursement. A note starting with one of the prefixes also sets the
 * kind, and the prefix is never stacked twice on re-save.
 * A bucket-paid expense is saved in one call — insertTransaction({fundId})
 * writes the linked transaction + movement pair, so the movement carries
 * the transaction_id and is removed if the transaction is deleted.
 *
 * Date is November 2026 only for now (the app's first month); the UI says so.
 *
 * Split mode (opened from a parked charge): the sheet becomes a split
 * builder — add one labelled amount at a time, see what is categorised and
 * what is left, then save all rows at once. The charge closes only when the
 * rows cover its full amount. No +/− toggle in split mode: rows are positive
 * allocations of the charge, and a row can never exceed what is left. Keep
 * the split sheet's words to a minimum: the banner carries just the title,
 * the uncategorised remainder in large type, and the small "X of Y
 * categorised" line — no how-to paragraph, no hint under the amount. After
 * a row is added, the draft amount defaults to the new remainder, so the big
 * number at the top always shows what is still left until the user types.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { useTheme } from '../theme';
import { hairline, radius, space, tabular, type } from '../design';
import { formatDate, formatMoney, todayIso } from '../lib/money';
import { supabase } from '../lib/supabase';
import { getMonth, listAccounts, listLabels, listSavingsFundBalances, listSavingsFunds } from '../lib/queries';
import { insertTransaction, type ExpenseNegativeKind } from '../lib/transactions';
import { logAudit } from '../lib/queries';
import { resultData, resultError, useHousehold } from '../components/useBudget';
import { Chip, EmptyState, ErrorText, FieldLabel, IconButton, InfoLabel, InfoTip, LoadingView, PressableScale, PrimaryButton, SearchField, SegControl, TextField } from '../components/ui';
import type { Account, Label, LabelSection, SavingsFund } from '../lib/types';

const SECTIONS: LabelSection[] = ['Expense', 'Income', 'Savings'];
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];
const NOVEMBER_2026 = '2026-11-01';

export function AddTransactionScreen() {
  const { tokens } = useTheme();
  const navigation = useNavigation();
  // Opened from a parked (open) charge, the sheet is pre-filled from it and
  // saving applies the row against the charge (see save below). A parked
  // charge only closes once its full amount has been split into labelled
  // rows — "Receipt in" never resolves it by itself.
  const route = useRoute<RouteProp<RootStackParamList, 'AddTransaction'>>();
  const openItem = route.params;
  const { householdId, currency, dateFormat, prefs, loading: hhLoading, error: hhError } = useHousehold();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [monthId, setMonthId] = useState<string | null>(null);
  const [labels, setLabels] = useState<Label[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [funds, setFunds] = useState<SavingsFund[]>([]);
  const [fundBalances, setFundBalances] = useState<Map<string, number>>(new Map());
  const [recentLabelIds, setRecentLabelIds] = useState<string[]>([]);

  const [digits, setDigits] = useState(() =>
    openItem?.openItemAmountCents != null ? String(openItem.openItemAmountCents / 100) : '',
  );
  const [negative, setNegative] = useState(false);
  // What a negative Expense entry is: Reimbursement (default), Refund, or
  // Cash back. Only shown while the amount is negative on an Expense label;
  // a negative on an Income label is always a repayment.
  const [negativeKind, setNegativeKind] = useState<ExpenseNegativeKind>('reimbursement');
  const [section, setSection] = useState<LabelSection>('Expense');
  const [labelId, setLabelId] = useState('');
  const [labelSearch, setLabelSearch] = useState('');
  const [accountId, setAccountId] = useState('');
  const [payFromSavings, setPayFromSavings] = useState(false);
  const [fundId, setFundId] = useState('');
  const [merchant, setMerchant] = useState(openItem?.openItemDescription ?? '');
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState('');
  const [day, setDay] = useState(() => {
    if (openItem?.openItemDate?.startsWith('2026-11-')) return Number(openItem.openItemDate.slice(8, 10));
    const today = todayIso();
    return today.startsWith('2026-11-') ? Number(today.slice(8, 10)) : 24;
  });
  const [busy, setBusy] = useState(false);

  // Split builder (only when opened from a parked charge): the user adds one
  // labelled amount at a time and saves them all in one sitting. splitRows
  // holds the rows built so far; the draft (amount + label + bucket) is the
  // same form as a normal transaction, reset after each row is added.
  type SplitRow = { id: number; labelId: string; label: string; cents: number; fundId: string | null; fundName: string | null };
  const [splitRows, setSplitRows] = useState<SplitRow[]>([]);
  const [splitSeq, setSplitSeq] = useState(0);

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    const [monthRes, labelsRes, accountsRes, fundsRes, balRes] = await Promise.all([
      getMonth(householdId, NOVEMBER_2026),
      listLabels(householdId),
      listAccounts(householdId),
      listSavingsFunds(householdId),
      listSavingsFundBalances(householdId),
    ]);
    if (monthRes.error) setError(monthRes.error);
    setMonthId(monthRes.data?.id ?? null);
    setLabels((labelsRes.data ?? []).filter((l) => l.is_active));
    const accts = (accountsRes.data ?? []).filter((a) => a.is_active);
    setAccounts(accts);
    setAccountId(prefs?.default_account_id ?? accts[0]?.id ?? '');
    setFunds((fundsRes.data ?? []).filter((f) => f.is_active));
    setFundBalances(new Map((balRes.data ?? []).map((b) => [b.fund_id, b.balance_cents])));
    // Most-recent ranking: usage count desc, most recent use breaking ties.
    const { data: history } = await supabase
      .from('transactions')
      .select('label_id, created_at')
      .eq('household_id', householdId)
      .order('created_at', { ascending: false })
      .limit(500);
    const counts = new Map<string, { count: number; last: string }>();
    for (const row of (history ?? []) as { label_id: string; created_at: string }[]) {
      const entry = counts.get(row.label_id) ?? { count: 0, last: row.created_at };
      entry.count += 1;
      counts.set(row.label_id, entry);
    }
    setRecentLabelIds(
      [...counts.entries()]
        .sort((a, b) => b[1].count - a[1].count || b[1].last.localeCompare(a[1].last))
        .map(([id]) => id),
    );
    setLoading(false);
  }, [householdId, prefs?.default_account_id]);

  useEffect(() => {
    load();
  }, [load]);

  const cents = Math.round((Number.parseFloat(digits || '0') || 0) * 100);
  const signedCents = negative ? -cents : cents;
  const dateIso = `2026-11-${String(day).padStart(2, '0')}`;

  // Split-mode derived values. splitTarget is the parked charge's amount as
  // opened (the sheet's pre-fill); splitLeft is what is still uncategorised.
  const isSplit = !!openItem?.openItemId;
  const splitTarget = openItem?.openItemAmountCents ?? 0;
  const splitTotal = splitRows.reduce((sum, r) => sum + r.cents, 0);
  const splitLeft = Math.max(0, splitTarget - splitTotal);
  // Money already promised to a bucket by rows in this split, so the draft
  // row's bucket check uses what the bucket still has free.
  const fundCommitted = splitRows
    .filter((r) => r.fundId && r.fundId === fundId)
    .reduce((sum, r) => sum + r.cents, 0);
  const selectedLabel = labels.find((l) => l.id === labelId) ?? null;
  const selectedFund = funds.find((f) => f.id === fundId) ?? null;
  // Free balance for the draft row: the bucket's balance less what this
  // split's earlier rows already promised to it (0 outside split mode).
  const fundBalance = fundId ? (fundBalances.get(fundId) ?? 0) - fundCommitted : 0;

  // Switching section, going negative, or answering No clears the bucket choice.
  const chooseSection = (s: LabelSection) => {
    setSection(s);
    setLabelId('');
    setPayFromSavings(false);
    setFundId('');
  };
  // Picking a label clears the search box: the pick stays visible as the
  // Selected row, and the list below stops claiming "No labels match" for a
  // query whose only match is the label just picked.
  const pickLabel = (id: string) => {
    setLabelId(id);
    setLabelSearch('');
  };
  const toggleNegative = () => {
    setNegative((n) => !n);
    setPayFromSavings(false);
    setFundId('');
  };

  const sectionLabels = useMemo(
    () => labels.filter((l) => l.section === section),
    [labels, section],
  );
  const searching = labelSearch.trim().length > 0;
  const recent = useMemo(() => {
    if (searching) return [];
    return recentLabelIds
      .map((id) => sectionLabels.find((l) => l.id === id))
      .filter((l): l is Label => !!l)
      .slice(0, 5);
  }, [recentLabelIds, sectionLabels, searching]);
  const recentIds = new Set(recent.map((l) => l.id));
  // Type-to-filter: the full label list never renders. Typing filters to matching
  // labels (flat list, no category groups); the selected label is excluded here
  // because it is shown as the Selected row above.
  const filtered = useMemo(() => {
    if (!searching) return [];
    const q = labelSearch.trim().toLowerCase();
    return sectionLabels.filter((l) => l.id !== labelId && l.label.toLowerCase().includes(q));
  }, [sectionLabels, searching, labelSearch, labelId]);

  const bucketShort = payFromSavings && cents > 0 && fundId && cents > fundBalance;
  const canSave =
    cents > 0 &&
    !!labelId &&
    !!monthId &&
    !busy &&
    (!payFromSavings || !!fundId) &&
    !bucketShort;
  // Split mode: the draft row must fit in what's left of the charge, and the
  // split saves once at least one row is built.
  const canAddRow = isSplit && canSave && cents <= splitLeft;
  const canSaveSplit = isSplit && splitRows.length > 0 && !!monthId && !busy;

  const pressKey = (key: string) => {
    if (key === 'back') {
      setDigits((d) => d.slice(0, -1));
      return;
    }
    if (key === '.' && digits.includes('.')) return;
    const next = digits + key;
    const [, frac] = next.split('.');
    if (frac !== undefined && frac.length > 2) return;
    setDigits(next);
  };

  // Split builder actions. A row captures the draft's label, amount and
  // bucket; adding it resets the draft (amount + label + bucket) so the next
  // row starts clean, while merchant / date / account stay shared.
  const addSplitRow = () => {
    if (!canAddRow || !selectedLabel) return;
    const id = splitSeq + 1;
    setSplitSeq(id);
    setSplitRows((rows) => [
      ...rows,
      {
        id,
        labelId: selectedLabel.id,
        label: selectedLabel.label,
        cents,
        fundId: payFromSavings ? fundId : null,
        fundName: payFromSavings ? (selectedFund?.name ?? null) : null,
      },
    ]);
    // The next row defaults to whatever is left, so the big amount at the
    // top always shows the uncategorised remainder until the user types.
    const newLeft = splitLeft - cents;
    setDigits(newLeft > 0 ? String(newLeft / 100) : '');
    setLabelId('');
    setLabelSearch('');
    setPayFromSavings(false);
    setFundId('');
  };
  const removeSplitRow = (id: number) => {
    setSplitRows((rows) => rows.filter((r) => r.id !== id));
  };

  // Saves every built row as its own transaction, then applies the total
  // against the parked charge once. The charge closes only when the rows
  // cover its full amount; a partial split leaves it open with the rest.
  const saveSplit = async () => {
    if (!householdId || !monthId || !openItem?.openItemId || !canSaveSplit) return;
    setBusy(true);
    setError(null);
    const description = note.trim() || merchant.trim();
    let saved = 0;
    for (const row of splitRows) {
      const res = await insertTransaction({
        householdId,
        month: NOVEMBER_2026,
        description: description || row.label,
        merchant: merchant.trim() || null,
        txnDate: dateIso,
        amountCents: row.cents,
        labelId: row.labelId,
        accountId: accountId || null,
        source: 'manual',
        receiptRef: receipt.trim() || null,
        fundId: row.fundId,
      });
      const err = resultError(res);
      if (err) {
        setError(saved === 0 ? err : `${saved} of ${splitRows.length} rows saved, then: ${err}`);
        setBusy(false);
        return;
      }
      const inserted = resultData<{ id?: string; description?: string; kind?: string }>(res);
      await logAudit('transaction.created', 'transactions', inserted?.id ?? null, {
        description: inserted?.description ?? row.label,
        amount_cents: row.cents,
        kind: inserted?.kind ?? null,
        label: row.label,
        from_bucket: row.fundName,
      }).catch(() => undefined);
      saved += 1;
    }
    const { data: item } = await supabase
      .from('open_items')
      .select('amount_cents')
      .eq('id', openItem.openItemId)
      .maybeSingle();
    const remaining = (item?.amount_cents ?? splitTotal) - splitTotal;
    if (remaining <= 0) {
      await supabase
        .from('open_items')
        .update({ status: 'resolved', resolution_notes: 'Split into labelled rows from the Add sheet.' })
        .eq('id', openItem.openItemId);
      await logAudit('open_item.resolved', 'open_items', openItem.openItemId, {
        description: openItem.openItemDescription ?? null,
      }).catch(() => undefined);
    } else {
      await supabase
        .from('open_items')
        .update({ amount_cents: remaining })
        .eq('id', openItem.openItemId);
      await logAudit('open_item.split', 'open_items', openItem.openItemId, {
        description: openItem.openItemDescription ?? null,
        amount_cents: remaining,
      }).catch(() => undefined);
    }
    setBusy(false);
    navigation.goBack();
  };

  const save = async () => {
    if (!householdId || !monthId || !selectedLabel || !canSave) return;
    setBusy(true);
    setError(null);
    // Description is the note the user typed (or the merchant, or the label).
    // insertTransaction saves the chosen negative kind (Reimbursement /
    // Refund / Cash back) and prefixes the description REIMB / REFUND /
    // REWARDS; a negative on an Income label is a repayment. It also writes
    // the linked reimbursement-log row and receipt reference.
    const description = note.trim() || merchant.trim() || selectedLabel.label;
    // One call writes the linked transaction + movement pair when a bucket
    // pays: fundId in the input links the movement to the transaction, so
    // deleting the transaction removes the movement too. Never call
    // spendFromBucket separately here — that would leave the movement unlinked.
    const res = await insertTransaction({
      householdId,
      month: NOVEMBER_2026,
      description,
      merchant: merchant.trim() || null,
      txnDate: dateIso,
      amountCents: signedCents,
      labelId: selectedLabel.id,
      accountId: accountId || null,
      source: 'manual',
      receiptRef: receipt.trim() || null,
      fundId: payFromSavings ? fundId : null,
      kind: negative && section === 'Expense' ? negativeKind : undefined,
    });
    const err = resultError(res);
    if (err) {
      setError(err);
      setBusy(false);
      return;
    }
    const inserted = resultData<{ id?: string; description?: string; kind?: string }>(res);
    await logAudit('transaction.created', 'transactions', inserted?.id ?? null, {
      description: inserted?.description ?? description,
      amount_cents: signedCents,
      kind: inserted?.kind ?? null,
      label: selectedLabel.label,
      from_bucket: payFromSavings ? selectedFund?.name ?? null : null,
    }).catch(() => undefined);
    // Splitting a parked charge: apply this row against it. The charge stays
    // open with the remainder until the full amount is split, then it closes.
    // A negative row (reimbursement/refund/repayment) never counts against it.
    if (openItem?.openItemId && signedCents > 0) {
      const { data: item } = await supabase
        .from('open_items')
        .select('amount_cents')
        .eq('id', openItem.openItemId)
        .maybeSingle();
      const remaining = (item?.amount_cents ?? signedCents) - signedCents;
      if (remaining <= 0) {
        await supabase
          .from('open_items')
          .update({ status: 'resolved', resolution_notes: 'Split into labelled rows from the Add sheet.' })
          .eq('id', openItem.openItemId);
        await logAudit('open_item.resolved', 'open_items', openItem.openItemId, {
          description: openItem.openItemDescription ?? null,
        }).catch(() => undefined);
      } else {
        await supabase
          .from('open_items')
          .update({ amount_cents: remaining })
          .eq('id', openItem.openItemId);
        await logAudit('open_item.split', 'open_items', openItem.openItemId, {
          description: openItem.openItemDescription ?? null,
          amount_cents: remaining,
        }).catch(() => undefined);
      }
    }
    setBusy(false);
    navigation.goBack();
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
    <ScrollView style={{ backgroundColor: tokens.bg }} contentContainerStyle={styles.container}>
      <View style={styles.amountRow}>
        {!isSplit ? (
          <PressableScale
            accessibilityLabel="Make amount negative"
            accessibilityState={{ selected: negative }}
            onPress={toggleNegative}
            style={[styles.signToggle, { backgroundColor: negative ? tokens.dangerSoft : tokens.surface2 }]}
          >
            <Text style={[type.headline, { color: negative ? tokens.danger : tokens.ink }]}>+/−</Text>
          </PressableScale>
        ) : null}
        <Text style={[styles.amount, { color: negative ? tokens.danger : tokens.ink }]}>
          {formatMoney(signedCents, currency)}
        </Text>
      </View>
      {!isSplit ? (
        <Text style={[styles.hint, { color: tokens.ink2 }]}>
          {negative
            ? 'Negative entry — pick what it is below. On an income label it is a repayment.'
            : 'Enter the amount, pick a label, save.'}
        </Text>
      ) : null}

      {negative && section === 'Expense' && !isSplit ? (
        <View style={{ marginTop: space.xs }}>
          <InfoLabel
            label="What is this?"
            info={`Saved with a ${negativeKind === 'reimbursement' ? 'REIMB' : negativeKind === 'refund' ? 'REFUND' : 'REWARDS'} prefix — it nets against this label.`}
          />
          <View style={{ marginTop: 6 }}>
            <SegControl
              options={['Reimbursement', 'Refund', 'Cash back'] as const}
              value={
                negativeKind === 'reimbursement'
                  ? 'Reimbursement'
                  : negativeKind === 'refund'
                    ? 'Refund'
                    : 'Cash back'
              }
              onChange={(v) =>
                setNegativeKind(
                  v === 'Reimbursement' ? 'reimbursement' : v === 'Refund' ? 'refund' : 'rewards',
                )
              }
            />
          </View>
        </View>
      ) : null}

      {openItem?.openItemId ? (
        <View style={{ backgroundColor: tokens.brandSoft, borderRadius: radius.card, marginTop: space.lg, padding: space.lg }}>
          <Text style={[type.subhead, { color: tokens.ink, fontWeight: '700' }]}>
            Splitting a parked charge — {openItem.openItemDescription ?? 'Parked charge'}
          </Text>
          <Text style={[type.title1, tabular, { color: tokens.ink, marginTop: 6 }]}>
            {splitLeft > 0 ? `${formatMoney(splitLeft, currency)} left` : 'Fully split'}
          </Text>
          <Text style={[type.footnote, tabular, { color: tokens.ink2, marginTop: 2 }]}>
            {formatMoney(splitTotal, currency)} of {formatMoney(splitTarget, currency)} categorised
          </Text>
          {splitRows.length > 0 ? (
            <View style={{ marginTop: 8 }}>
              {splitRows.map((row) => (
                <View
                  key={row.id}
                  style={{ alignItems: 'center', flexDirection: 'row', gap: space.sm, minHeight: 44 }}
                >
                  <Text style={[type.callout, { color: tokens.ink, fontWeight: '600', flex: 1 }]} numberOfLines={1}>
                    {row.label}
                    {row.fundName ? ` · from ${row.fundName}` : ''}
                  </Text>
                  <Text style={[type.callout, tabular, { color: tokens.ink, fontWeight: '600' }]}>
                    {formatMoney(row.cents, currency)}
                  </Text>
                  <IconButton
                    icon="close"
                    label={`Remove ${row.label} row`}
                    onPress={() => removeSplitRow(row.id)}
                    color={tokens.ink2}
                  />
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={{ marginTop: space.lg }}>
        <SegControl options={SECTIONS} value={section} onChange={chooseSection} />
      </View>

      <FieldLabel>Label</FieldLabel>
      <SearchField placeholder="Search labels" value={labelSearch} onChangeText={setLabelSearch} />
      {recent.length > 0 ? (
        <View>
          <Text style={[styles.groupLabel, { color: tokens.ink2 }]}>Most recent</Text>
          <View style={[styles.pickGroup, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
            {recent.map((l, i) => (
              <LabelRow key={l.id} label={l} selected={labelId === l.id} separator={i > 0} onPress={() => pickLabel(l.id)} />
            ))}
          </View>
        </View>
      ) : null}
      {selectedLabel && !recentIds.has(selectedLabel.id) ? (
        <View>
          <Text style={[styles.groupLabel, { color: tokens.ink2 }]}>Selected</Text>
          <View style={[styles.pickGroup, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
            <LabelRow label={selectedLabel} selected onPress={() => pickLabel(selectedLabel.id)} />
          </View>
        </View>
      ) : null}
      {searching ? (
        filtered.length === 0 ? (
          <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.sm }]}>No labels match that search.</Text>
        ) : (
          <View style={[styles.pickGroup, { backgroundColor: tokens.surface, borderColor: tokens.line, marginTop: space.sm }]}>
            {filtered.map((l, i) => (
              <LabelRow key={l.id} label={l} selected={labelId === l.id} separator={i > 0} onPress={() => pickLabel(l.id)} />
            ))}
          </View>
        )
      ) : labels.length === 0 ? (
        <EmptyState title="No labels yet" body="Add a label from the Chart of accounts first." />
      ) : recent.length === 0 && !selectedLabel ? (
        <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.sm }]}>Type above to search all labels.</Text>
      ) : null}
      {isSplit ? (
        <View>
          <PrimaryButton
            label={
              selectedLabel && cents > 0
                ? `Add ${formatMoney(cents, currency)} · ${selectedLabel.label}`
                : 'Add this row to the split'
            }
            disabled={!canAddRow}
            onPress={addSplitRow}
          />
          {!!selectedLabel && cents > splitLeft ? (
            <Text style={[type.footnote, tabular, { color: tokens.danger, marginTop: space.sm }]}>
              That is more than the {formatMoney(splitLeft, currency)} left to split — lower the amount first.
            </Text>
          ) : null}
        </View>
      ) : null}

      <FieldLabel>Account</FieldLabel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {accounts.map((a) => (
          <Chip
            key={a.id}
            label={`${a.name}${a.last_four ? ` ··${a.last_four}` : ''}`}
            selected={accountId === a.id}
            onPress={() => setAccountId(a.id)}
          />
        ))}
        {accounts.length === 0 ? (
          <Text style={[type.footnote, { color: tokens.ink2 }]}>No accounts yet.</Text>
        ) : null}
      </View>

      <InfoLabel
        label="Date — November 2026 only for now"
        info="The app starts with November 2026 — month navigation for other months comes with the next pass."
      />
      <View style={styles.dateRow}>
        <IconButton
          icon="chevron-back"
          label="Previous day"
          filled
          disabled={day <= 1}
          onPress={() => setDay((d) => Math.max(1, d - 1))}
        />
        <Text style={[type.subhead, tabular, { color: tokens.ink, fontWeight: '600', minWidth: 150, textAlign: 'center' }]}>
          {formatDate(dateIso, dateFormat)}
        </Text>
        <IconButton
          icon="chevron-forward"
          label="Next day"
          filled
          disabled={day >= 30}
          onPress={() => setDay((d) => Math.min(30, d + 1))}
        />
      </View>

      {section === 'Expense' && !negative ? (
        <View style={[styles.savingsBox, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          <View style={styles.savingsTop}>
            <Text style={[type.headline, { color: tokens.ink }]}>Pay from savings?</Text>
            <View style={{ width: 150 }}>
              <SegControl
                options={['No', 'Yes'] as const}
                value={payFromSavings ? 'Yes' : 'No'}
                onChange={(choice) => {
                  setPayFromSavings(choice === 'Yes');
                  if (choice === 'No') setFundId('');
                }}
              />
            </View>
          </View>
          {payFromSavings ? (
            <View style={{ marginTop: space.md }}>
              {funds.length === 0 ? (
                <Text style={[type.footnote, { color: tokens.ink2 }]}>
                  No bucket has money yet — move pool money into a bucket on the Savings tab first, or switch
                  “Pay from savings?” back to No.
                </Text>
              ) : (
                <View style={[styles.pickGroup, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
                  {funds.map((f, i) => (
                    <Pressable
                      key={f.id}
                      onPress={() => setFundId(f.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: fundId === f.id }}
                      style={({ pressed }) => [
                        styles.pick,
                        { backgroundColor: pressed ? tokens.surface2 : 'transparent' },
                      ]}
                    >
                      {i > 0 ? <View style={[styles.rowSeparator, { backgroundColor: tokens.line }]} /> : null}
                      <Text
                        style={[
                          type.callout,
                          { color: fundId === f.id ? tokens.brand : tokens.ink, flex: 1, fontWeight: '600' },
                        ]}
                        numberOfLines={1}
                      >
                        {f.name}
                      </Text>
                      <Text style={[type.footnote, tabular, { color: tokens.ink2, fontWeight: '600' }]}>
                        {formatMoney(fundBalances.get(f.id) ?? 0, currency)}
                      </Text>
                      {fundId === f.id ? <Ionicons name="checkmark" size={20} color={tokens.brand} /> : null}
                    </Pressable>
                  ))}
                </View>
              )}
              {bucketShort ? (
                <Text style={[type.footnote, tabular, { color: tokens.danger, marginTop: space.sm }]}>
                  That bucket holds {formatMoney(fundBalance, currency)} — less than this expense.
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={{ gap: space.sm, marginTop: space.lg }}>
        <TextField placeholder="Merchant (optional)" value={merchant} onChangeText={setMerchant} />
        <TextField
          placeholder={isSplit ? 'Note (optional) — applies to every row in this split' : 'Note (optional) — what is this for?'}
          value={note}
          onChangeText={setNote}
        />
        <TextField
          placeholder="Receipt filename (optional)"
          value={receipt}
          onChangeText={setReceipt}
          autoCapitalize="none"
        />
      </View>
      <InfoTip
        label="About receipt filenames"
        text="The app stores the reference only, never the file — your receipts live in your own storage."
      />

      <View style={styles.keypad}>
        {KEYS.map((key) => (
          <PressableScale
            key={key}
            onPress={() => pressKey(key)}
            accessibilityRole="button"
            accessibilityLabel={key === 'back' ? 'Delete digit' : key}
            style={[styles.key, { backgroundColor: tokens.surface, shadowColor: tokens.ink }]}
          >
            {key === 'back' ? (
              <Ionicons name="backspace-outline" size={26} color={tokens.ink} />
            ) : (
              <Text style={[styles.keyText, tabular, { color: tokens.ink }]}>{key}</Text>
            )}
          </PressableScale>
        ))}
      </View>

      {!monthId ? (
        <Text style={[type.footnote, { color: tokens.danger, marginTop: space.md }]}>
          There is no November 2026 month row yet — add a projected income source on the Plan tab first.
        </Text>
      ) : null}
      {payFromSavings && !fundId ? (
        <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.md }]}>
          Choose which bucket pays for this — or switch “Pay from savings?” back to No.
        </Text>
      ) : null}
      <PrimaryButton
        label={
          busy
            ? 'Saving…'
            : isSplit
              ? splitRows.length === 0
                ? 'Save split'
                : `Save split · ${splitRows.length} row${splitRows.length === 1 ? '' : 's'} · ${formatMoney(splitTotal, currency)}`
              : 'Save transaction'
        }
        disabled={isSplit ? !canSaveSplit : !canSave}
        onPress={isSplit ? saveSplit : save}
      />
      {!isSplit && negative && section === 'Expense' ? (
        <View style={{ marginTop: space.sm }}>
          <InfoTip text="Cash back works like a refund: it is a negative entry on the label the money was spent on, so the label's total drops by the amount redeemed." />
        </View>
      ) : null}
      <ErrorText message={error} />
    </ScrollView>
  );
}

function LabelRow({
  label,
  selected,
  separator,
  onPress,
}: {
  label: Label;
  selected: boolean;
  separator?: boolean;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.pick,
        { backgroundColor: pressed ? tokens.surface2 : 'transparent' },
      ]}
    >
      {separator ? <View style={[styles.rowSeparator, { backgroundColor: tokens.line }]} /> : null}
      <Text
        style={[type.callout, { color: selected ? tokens.brand : tokens.ink, flex: 1, fontWeight: '600' }]}
        numberOfLines={1}
      >
        {label.label}
      </Text>
      {selected ? <Ionicons name="checkmark" size={20} color={tokens.brand} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  amount: { fontSize: 44, fontWeight: '700', letterSpacing: -0.5, lineHeight: 52, fontVariant: ['tabular-nums'] },
  amountRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.lg,
    justifyContent: 'center',
    marginTop: space.sm,
  },
  container: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xxxl },
  dateRow: { alignItems: 'center', flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  groupLabel: {
    ...type.footnote,
    fontWeight: '600',
    letterSpacing: 0.4,
    marginBottom: space.sm,
    marginTop: space.lg,
    textTransform: 'uppercase',
  },
  hint: { ...type.footnote, marginTop: 6, textAlign: 'center' },
  key: {
    alignItems: 'center',
    borderRadius: radius.button,
    flexBasis: '31.5%',
    justifyContent: 'center',
    minHeight: 56,
    paddingVertical: 14,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 1,
  },
  keyText: { ...type.title2, fontWeight: '600' },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    justifyContent: 'space-between',
    marginTop: space.lg,
  },
  pick: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.sm,
    minHeight: 44,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    position: 'relative',
  },
  pickGroup: {
    borderRadius: radius.card,
    borderWidth: hairline,
    overflow: 'hidden',
  },
  rowSeparator: {
    height: hairline,
    left: space.lg,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  savingsBox: {
    borderRadius: radius.card,
    borderWidth: hairline,
    marginTop: space.lg,
    padding: space.lg,
  },
  savingsTop: { alignItems: 'center', flexDirection: 'row', gap: space.md, justifyContent: 'space-between' },
  signToggle: {
    alignItems: 'center',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    width: 56,
  },
});
