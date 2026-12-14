/**
 * Activity — the transaction log, newest first (spec §2.2).
 * Tap a row for the detail sheet: edit amount/label/account/merchant/
 * description/date, or delete. Edits and deletes write audit entries.
 * Open Items sit at the top when any exist; the Reimbursement Log is linked.
 * A parked charge can be deleted from its row: × arms a two-tap confirm,
 * "Delete?" removes it (audit-logged; it was never a transaction, so there
 * is nothing else to keep).
 */
import { useCallback, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { RootStackNavigation } from '../navigation/AppNavigator';
import { useTheme } from '../theme';
import { hairline, radius, space, tabular, type } from '../design';
import { dollarsToCents, formatDate, formatMoney, formatMonth, todayIso } from '../lib/money';
import { supabase } from '../lib/supabase';
import {
  getMonth,
  listAccounts,
  listLabels,
  listOpenItems,
  listTransactions,
} from '../lib/queries';
import { deleteTransaction, updateTransaction } from '../lib/transactions';
import { logAudit } from '../lib/queries';
import { resultError, shiftMonth, useHousehold } from '../components/useBudget';
import { Card, CardTitle, EmptyState, ErrorText, FieldLabel, IconButton, InfoTip, LoadingView, MonthSwitcher, OverflowMenu, PrimaryButton, RowButton, ScreenHeader, SmallButton, TextField, TextLink } from '../components/ui';
import { useMonth } from '../components/MonthContext';
import type { Account, Label, OpenItem, Transaction } from '../lib/types';

export function ActivityScreen() {
  const { tokens } = useTheme();
  const navigation = useNavigation<RootStackNavigation>();
  const { householdId, currency, dateFormat, loading: hhLoading, error: hhError } = useHousehold();
  // The viewed month is shared by every tab (MonthContext): changing it here
  // changes it on Home and Plan too, and switching tabs keeps it.
  const { month, setMonth } = useMonth();
  const [loading, setLoading] = useState(true);
  // Tabs stay mounted, but every focus re-ran load() with a full-screen
  // LoadingView, which unmounted the list and reset the scroll to the top.
  // Only the first load shows the loading screen; later focuses refresh
  // silently in the background and the tab stays where you left it.
  const hasLoaded = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [openItems, setOpenItems] = useState<OpenItem[]>([]);
  const [noMonth, setNoMonth] = useState(false);
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [parking, setParking] = useState(false);
  const [parkDesc, setParkDesc] = useState('');
  const [parkAmount, setParkAmount] = useState('');
  const [parkDate, setParkDate] = useState(todayIso());
  const [parkBusy, setParkBusy] = useState(false);
  // Which parked charge is one tap into a two-tap delete (same idiom as the
  // transaction detail sheet's confirm delete).
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!householdId) return;
    if (!hasLoaded.current) setLoading(true);
    setError(null);
    setConfirmDeleteItemId(null);
    const { data: m, error: mErr } = await getMonth(householdId, month);
    if (mErr) {
      setError(mErr);
      hasLoaded.current = true;
      setLoading(false);
      return;
    }
    const [labelsRes, accountsRes, openRes] = await Promise.all([
      listLabels(householdId),
      listAccounts(householdId),
      listOpenItems(householdId),
    ]);
    setLabels(labelsRes.data ?? []);
    setAccounts(accountsRes.data ?? []);
    setOpenItems(openRes.data ?? []);
    if (labelsRes.error) setError(labelsRes.error);
    if (!m) {
      setNoMonth(true);
      setTransactions([]);
      hasLoaded.current = true;
      setLoading(false);
      return;
    }
    setNoMonth(false);
    const { data, error: txErr } = await listTransactions(householdId, m.id);
    if (txErr) setError(txErr);
    setTransactions(data ?? []);
    hasLoaded.current = true;
    setLoading(false);
  }, [householdId, month]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const parkItem = async () => {
    if (!householdId || !parkDesc.trim() || parkBusy) return;
    setParkBusy(true);
    const cents = dollarsToCents(parkAmount);
    const { error: err } = await supabase.from('open_items').insert({
      household_id: householdId,
      description: parkDesc.trim(),
      amount_cents: cents,
      item_date: parkDate,
      source: 'manual',
      status: 'open',
    });
    if (err) {
      setError(err.message);
      setParkBusy(false);
      return;
    }
    await logAudit('open_item.parked', 'open_items', null, { description: parkDesc.trim(), amount_cents: cents }).catch(() => undefined);
    setParkDesc('');
    setParkAmount('');
    setParking(false);
    setParkBusy(false);
    load();
  };

  // "Receipt in" does NOT resolve the charge — it opens the Add sheet
  // pre-filled from the parked charge so the receipt can be split into
  // labelled rows. The charge only closes once its full amount is split
  // (see AddTransactionScreen). Resolving here used to make the charge
  // vanish with no labelled rows ever created.
  const splitItem = (item: OpenItem) => {
    navigation.navigate('AddTransaction', {
      openItemId: item.id,
      openItemDescription: item.description,
      openItemAmountCents: item.amount_cents ?? undefined,
      openItemDate: item.item_date ?? undefined,
    });
  };

  // Delete a parked charge outright (it was never logged, so there is no
  // transaction to keep). Two taps: × arms the confirm, "Delete?" does it.
  // The audit log keeps the record, same as a deleted transaction.
  const deleteItem = async (item: OpenItem) => {
    const { error: err } = await supabase.from('open_items').delete().eq('id', item.id);
    if (err) {
      setError(err.message);
      return;
    }
    await logAudit('open_item.deleted', 'open_items', item.id, {
      description: item.description,
      amount_cents: item.amount_cents,
    }).catch(() => undefined);
    setConfirmDeleteItemId(null);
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

  const groups = new Map<string, Transaction[]>();
  for (const t of transactions) {
    const list = groups.get(t.txn_date) ?? [];
    list.push(t);
    groups.set(t.txn_date, list);
  }
  const sortedDates = [...groups.keys()].sort().reverse();

  return (
    <ScrollView
      style={{ backgroundColor: tokens.bg }}
      contentContainerStyle={styles.container}
    >
      <ScreenHeader title="Activity" />
      <View style={styles.subHeader}>
        <MonthSwitcher
          label={formatMonth(month)}
          onPrev={() => setMonth((m) => shiftMonth(m, -1))}
          onNext={() => setMonth((m) => shiftMonth(m, 1))}
        />
      </View>
      <ErrorText message={error} />

      {openItems.length > 0 ? (
        <Card>
          <CardTitle
            title="Open items"
            right="waiting on a receipt"
            info="Parked charges stay unlabeled until the receipt shows up — then split them into labelled rows from the Add sheet. Never park a charge in a catch-all label."
          />
          {openItems.map((item, i) => (
            <View
              key={item.id}
              style={[
                styles.openRow,
                i > 0 ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null,
              ]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.callout, { color: tokens.ink, fontWeight: '600' }]} numberOfLines={1}>
                  {item.description}
                </Text>
                <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]}>
                  {item.item_date ? formatDate(item.item_date, dateFormat) : 'No date'}
                  {item.source ? ` · ${item.source}` : ''}
                </Text>
              </View>
              <Text style={[type.callout, tabular, { color: tokens.ink, fontWeight: '600' }]}>
                {item.amount_cents != null ? formatMoney(item.amount_cents, currency) : '—'}
              </Text>
              <SmallButton label="Receipt in" variant="tinted" onPress={() => splitItem(item)} />
              {confirmDeleteItemId === item.id ? (
                <SmallButton label="Delete?" variant="dangerTinted" onPress={() => deleteItem(item)} />
              ) : (
                <IconButton
                  icon="close"
                  label={`Delete ${item.description}`}
                  onPress={() => setConfirmDeleteItemId(item.id)}
                  color={tokens.ink2}
                />
              )}
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <CardTitle title="Park a charge" />
        {parking ? (
          <>
            <View style={{ gap: space.sm }}>
              <TextField placeholder="Store or description" value={parkDesc} onChangeText={setParkDesc} />
              <TextField
                amount
                placeholder="Amount (e.g. 42.50)"
                value={parkAmount}
                onChangeText={setParkAmount}
                keyboardType="decimal-pad"
              />
              <TextField placeholder="Date (YYYY-MM-DD)" value={parkDate} onChangeText={setParkDate} />
            </View>
            <PrimaryButton label={parkBusy ? 'Parking…' : 'Park it'} disabled={!parkDesc.trim() || parkBusy} onPress={parkItem} />
            <TextLink label="Cancel" align="center" color={tokens.ink2} onPress={() => setParking(false)} />
          </>
        ) : (
          <TextLink label="+ Park a charge while you wait on the receipt" onPress={() => setParking(true)} />
        )}
      </Card>

      <Card>
        <RowButton
          title="Reimbursement Log"
          subtitle="Gross amounts, for taxes — refunds never appear here"
          onPress={() => navigation.navigate('ReimbursementLog')}
        />
      </Card>

      {noMonth ? (
        <Card>
          <EmptyState title="Nothing logged this month" body="No month row exists yet. Add a projected income source on the Plan tab, or log your first transaction." />
        </Card>
      ) : transactions.length === 0 ? (
        <Card>
          <EmptyState title="No transactions yet" body="Tap + to log your first transaction for this month." />
        </Card>
      ) : (
        sortedDates.map((date) => (
          <View key={date}>
            <Text style={[styles.dateHeader, { color: tokens.ink2 }]}>{formatDate(date, dateFormat)}</Text>
            <View
              style={[
                styles.group,
                { backgroundColor: tokens.surface, borderColor: tokens.line, shadowColor: tokens.ink },
              ]}
            >
              {groups.get(date)!.map((t, i) => (
                <TransactionRow
                  key={t.id}
                  t={t}
                  currency={currency}
                  separator={i > 0}
                  onPress={() => setSelected(t)}
                />
              ))}
            </View>
          </View>
        ))
      )}

      <TransactionSheet
        transaction={selected}
        labels={labels}
        accounts={accounts}
        currency={currency}
        dateFormat={dateFormat}
        onClose={() => setSelected(null)}
        onSaved={() => {
          setSelected(null);
          load();
        }}
      />
    </ScrollView>
  );
}

function TransactionRow({
  t,
  currency,
  separator,
  onPress,
}: {
  t: Transaction;
  currency: Parameters<typeof formatMoney>[1];
  separator?: boolean;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  const label = t.label;
  const negative = t.amount_cents < 0;
  const tags = [
    ...(negative ? [{ text: 'Negative', bg: tokens.dangerSoft, fg: tokens.danger }] : []),
    ...(t.kind !== 'standard' ? [{ text: t.kind, bg: tokens.surface2, fg: tokens.ink2 }] : []),
  ];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? tokens.surface2 : 'transparent' },
      ]}
    >
      {separator ? <View style={[styles.rowSeparator, { backgroundColor: tokens.line }]} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.callout, { color: tokens.ink, fontWeight: '600' }]} numberOfLines={1}>
          {t.merchant || t.description}
        </Text>
        <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]} numberOfLines={1}>
          {[label?.label, t.account?.name].filter(Boolean).join(' · ') || 'No label'}
        </Text>
        {tags.length > 0 ? (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
            {tags.map((tag) => (
              <Text key={tag.text} style={[styles.tag, { backgroundColor: tag.bg, color: tag.fg }]}>
                {tag.text}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
      <Text
        style={[
          type.callout,
          tabular,
          { color: negative ? tokens.danger : tokens.ink, fontWeight: '600' },
        ]}
      >
        {formatMoney(t.amount_cents, currency)}
      </Text>
    </Pressable>
  );
}

function TransactionSheet({
  transaction,
  labels,
  accounts,
  currency,
  dateFormat,
  onClose,
  onSaved,
}: {
  transaction: Transaction | null;
  labels: Label[];
  accounts: Account[];
  currency: Parameters<typeof formatMoney>[1];
  dateFormat: Parameters<typeof formatDate>[1];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { tokens } = useTheme();
  const [description, setDescription] = useState('');
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [labelId, setLabelId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset the form whenever a different transaction is opened.
  const [openedId, setOpenedId] = useState<string | null>(null);
  if (transaction && transaction.id !== openedId) {
    setOpenedId(transaction.id);
    setDescription(transaction.description);
    setMerchant(transaction.merchant ?? '');
    setAmount((Math.abs(transaction.amount_cents) / 100).toFixed(2));
    setDate(transaction.txn_date);
    setLabelId(transaction.label_id);
    setAccountId(transaction.account_id ?? '');
    setError(null);
  }
  if (!transaction && openedId !== null) setOpenedId(null);

  if (!transaction) return null;

  const save = async () => {
    const cents = dollarsToCents(amount);
    if (cents == null || cents <= 0 || !labelId) {
      setError('Enter an amount above zero and pick a label.');
      return;
    }
    const signed = transaction.amount_cents < 0 ? -cents : cents;
    setBusy(true);
    setError(null);
    const patch: Record<string, unknown> = {
      description: description.trim() || transaction.description,
      merchant: merchant.trim() || null,
      amount_cents: signed,
      txn_date: date || transaction.txn_date,
      label_id: labelId,
      account_id: accountId || null,
    };
    const res = await updateTransaction(transaction.id, patch);
    const err = resultError(res);
    if (err) {
      setError(err);
      setBusy(false);
      return;
    }
    await logAudit('transaction.updated', 'transactions', transaction.id, {
      description: patch.description,
      amount_cents: signed,
    }).catch(() => undefined);
    setBusy(false);
    onSaved();
  };

  const remove = async () => {
    setBusy(true);
    const res = await deleteTransaction(transaction.id);
    const err = resultError(res);
    if (err) {
      setError(err);
      setBusy(false);
      return;
    }
    await logAudit('transaction.deleted', 'transactions', transaction.id, {
      description: transaction.description,
      amount_cents: transaction.amount_cents,
    }).catch(() => undefined);
    setBusy(false);
    onSaved();
  };

  return (
    <Modal visible={!!transaction} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />
        <View style={[styles.sheet, { backgroundColor: tokens.bg }]}>
          <View style={[styles.grabber, { backgroundColor: tokens.ink3 }]} />
          <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.title2, { color: tokens.ink }]}>Transaction</Text>
                <Text style={[type.footnote, tabular, { color: tokens.ink2, marginTop: 2 }]}>
                  {formatDate(transaction.txn_date, dateFormat)} · {transaction.label?.label ?? 'No label'} ·{' '}
                  {formatMoney(transaction.amount_cents, currency)}
                </Text>
              </View>
              <IconButton icon="close-circle" label="Close" onPress={onClose} color={tokens.ink3} />
            </View>
        {transaction.amount_cents < 0 ? (
          <InfoTip
            label="What does Negative mean?"
            text="Negative — Reimbursement, Refund, or Cash back on an expense label; Repayment on an income label."
          />
        ) : null}

        <FieldLabel>Description</FieldLabel>
        <TextField value={description} onChangeText={setDescription} />
        <FieldLabel>Merchant</FieldLabel>
        <TextField value={merchant} onChangeText={setMerchant} />
        <FieldLabel>Amount (absolute value; the +/− stays as logged)</FieldLabel>
        <TextField amount value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <FieldLabel>Date (YYYY-MM-DD)</FieldLabel>
        <TextField value={date} onChangeText={setDate} />

        <FieldLabel>Label</FieldLabel>
        <View style={[styles.pickGroup, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          {labels
            .filter((l) => l.is_active)
            .map((l, i) => (
              <Pressable
                key={l.id}
                onPress={() => setLabelId(l.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: labelId === l.id }}
                style={({ pressed }) => [
                  styles.pick,
                  { backgroundColor: pressed ? tokens.surface2 : 'transparent' },
                ]}
              >
                {i > 0 ? <View style={[styles.rowSeparator, { backgroundColor: tokens.line }]} /> : null}
                <Text
                  style={[
                    type.callout,
                    { color: labelId === l.id ? tokens.brand : tokens.ink, flex: 1, fontWeight: '600' },
                  ]}
                  numberOfLines={1}
                >
                  {l.label} · {l.section}
                </Text>
                {labelId === l.id ? <Ionicons name="checkmark" size={20} color={tokens.brand} /> : null}
              </Pressable>
            ))}
        </View>

        <FieldLabel>Account</FieldLabel>
        <View style={[styles.pickGroup, { backgroundColor: tokens.surface, borderColor: tokens.line }]}>
          {accounts
            .filter((a) => a.is_active)
            .map((a, i) => (
              <Pressable
                key={a.id}
                onPress={() => setAccountId(a.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: accountId === a.id }}
                style={({ pressed }) => [
                  styles.pick,
                  { backgroundColor: pressed ? tokens.surface2 : 'transparent' },
                ]}
              >
                {i > 0 ? <View style={[styles.rowSeparator, { backgroundColor: tokens.line }]} /> : null}
                <Text
                  style={[
                    type.callout,
                    { color: accountId === a.id ? tokens.brand : tokens.ink, flex: 1, fontWeight: '600' },
                  ]}
                  numberOfLines={1}
                >
                  {a.name}
                  {a.last_four ? ` ··${a.last_four}` : ''}
                </Text>
                {accountId === a.id ? <Ionicons name="checkmark" size={20} color={tokens.brand} /> : null}
              </Pressable>
            ))}
        </View>

        <ErrorText message={error} />
        <PrimaryButton label={busy ? 'Saving…' : 'Save changes'} disabled={busy} onPress={save} />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: space.sm }}>
          <OverflowMenu
            items={[
              {
                label: 'Delete transaction',
                danger: true,
                confirm: 'Tap again to confirm delete',
                onPress: remove,
              },
            ]}
          />
        </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Bottom padding clears the floating material tab bar.
  container: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 112 },
  dateHeader: {
    ...type.footnote,
    fontWeight: '600',
    letterSpacing: 0.4,
    marginLeft: space.lg,
    marginTop: space.xxl,
    marginBottom: space.sm,
    textTransform: 'uppercase',
  },
  grabber: {
    alignSelf: 'center',
    borderRadius: 3,
    height: 5,
    marginTop: space.sm,
    opacity: 0.5,
    width: 36,
  },
  group: {
    borderRadius: radius.card,
    borderWidth: hairline,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  openRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.sm,
    minHeight: 44,
    paddingVertical: space.md,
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
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.md,
    minHeight: 44,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    position: 'relative',
  },
  rowSeparator: {
    height: hairline,
    left: space.lg,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  sheetBackdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetContent: { padding: space.lg, paddingBottom: space.xxxl },
  sheetHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: space.md,
    justifyContent: 'space-between',
  },
  subHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: space.xs,
  },
  tag: {
    ...type.caption2,
    borderRadius: radius.tag,
    fontWeight: '700',
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
});
