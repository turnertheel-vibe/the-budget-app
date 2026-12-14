/**
 * Reimbursement Log — a view over transactions, not a separate entry point
 * (spec §2.8). Gross reimbursement amounts, for taxes. Refunds and
 * income-label negatives (repayments) never appear here.
 */
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../theme';
import { hairline, space, tabular, type } from '../design';
import { formatDate, formatMoney } from '../lib/money';
import { listLabels, listReimbursements } from '../lib/queries';
import { useHousehold } from '../components/useBudget';
import { Card, CardTitle, EmptyState, ErrorText, InfoTip, LoadingView } from '../components/ui';
import type { Label, ReimbursementLogEntry } from '../lib/types';

export function ReimbursementLogScreen() {
  const { tokens } = useTheme();
  const { householdId, currency, dateFormat, loading: hhLoading, error: hhError } = useHousehold();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<ReimbursementLogEntry[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    const [rRes, lRes] = await Promise.all([listReimbursements(householdId), listLabels(householdId)]);
    if (rRes.error) setError(rRes.error);
    if (lRes.error) setError(lRes.error);
    setEntries(rRes.data ?? []);
    setLabels(lRes.data ?? []);
    setLoading(false);
  }, [householdId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (hhLoading || loading) return <LoadingView />;
  if (hhError || !householdId) {
    return (
      <View style={[styles.container, { backgroundColor: tokens.bg }]}>
        <ErrorText message={hhError ?? 'No household found.'} />
      </View>
    );
  }

  const total = entries.reduce((s, e) => s + e.gross_amount_cents, 0);
  const labelName = (id: string | null) => labels.find((l) => l.id === id)?.label ?? '—';

  return (
    <ScrollView style={{ backgroundColor: tokens.bg }} contentContainerStyle={styles.container}>
      <InfoTip
        label="How the log works"
        text="Gross amounts, for taxes. A reimbursement is logged as a negative entry on the label it offsets — use the +/− toggle in the Add sheet. Refunds never appear here."
      />
      <ErrorText message={error} />

      <Card>
        <CardTitle title="Total reimbursed" right={formatMoney(total, currency)} />
        {entries.length === 0 ? (
          <EmptyState title="No reimbursements yet" body="When someone pays you back, log it as a negative entry on the label it offsets with a note starting REIMB." />
        ) : (
          entries.map((e, i) => (
            <View
              key={e.id}
              style={[
                styles.row,
                i > 0 ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null,
              ]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.callout, { color: tokens.ink, fontWeight: '600' }]} numberOfLines={1}>
                  {e.description}
                </Text>
                <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]}>
                  {formatDate(e.date_received, dateFormat)}
                  {e.paid_by ? ` · Paid by ${e.paid_by}` : ''}
                  {e.offsets_label_id ? ` · Offsets ${labelName(e.offsets_label_id)}` : ''}
                </Text>
                {e.source_link ? (
                  <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]} numberOfLines={1}>
                    Source: {e.source_link}
                  </Text>
                ) : null}
                {e.notes ? (
                  <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]} numberOfLines={2}>
                    {e.notes}
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end', marginLeft: space.md }}>
                <Text style={[type.callout, tabular, { color: tokens.ink, fontWeight: '600' }]}>
                  {formatMoney(e.gross_amount_cents, currency)}
                </Text>
                <Text
                  style={[
                    type.caption,
                    {
                      color: e.status === 'resolved' ? tokens.brand : tokens.wants,
                      fontWeight: '700',
                      marginTop: 2,
                    },
                  ]}
                >
                  {e.status === 'resolved' ? 'Resolved' : 'Open'}
                </Text>
              </View>
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxxl },
  row: {
    flexDirection: 'row',
    gap: space.sm,
    minHeight: 44,
    paddingVertical: space.md,
  },
});
