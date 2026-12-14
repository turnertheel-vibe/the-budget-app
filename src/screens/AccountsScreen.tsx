/**
 * Accounts & statement names (spec §2.8).
 * Account list (name, last 4, type, note) with add/edit/remove; descriptor
 * mappings (statement text → resolves to) with add/remove. Mappings are
 * what the twice-monthly statements reconciliation flow matches against.
 */
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../theme';
import { hairline, space, type as typeScale } from '../design';
import { listAccounts, listDescriptorMappings } from '../lib/queries';
import {
  deleteDescriptorMapping,
  insertAccount,
  insertDescriptorMapping,
  updateAccount,
} from '../lib/reference';
import { resultError, useHousehold } from '../components/useBudget';
import { Card, CardTitle, EmptyState, ErrorText, FieldLabel, LoadingView, OverflowMenu, PrimaryButton, SegControl, SmallButton, TextField, TextLink } from '../components/ui';
import type { Account, AccountType, DescriptorMapping } from '../lib/types';

export function AccountsScreen() {
  const { tokens } = useTheme();
  const { householdId, loading: hhLoading, error: hhError } = useHousehold();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [mappings, setMappings] = useState<DescriptorMapping[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [lastFour, setLastFour] = useState('');
  const [type, setType] = useState<AccountType>('credit');
  const [notes, setNotes] = useState('');
  const [editing, setEditing] = useState<Account | null>(null);
  const [editName, setEditName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [addingMapping, setAddingMapping] = useState(false);
  const [statementText, setStatementText] = useState('');
  const [resolvesTo, setResolvesTo] = useState('');

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    const [aRes, mRes] = await Promise.all([listAccounts(householdId), listDescriptorMappings(householdId)]);
    if (aRes.error) setError(aRes.error);
    if (mRes.error) setError(mRes.error);
    setAccounts(aRes.data ?? []);
    setMappings(mRes.data ?? []);
    setLoading(false);
  }, [householdId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const addAccount = async () => {
    if (!householdId || !name.trim()) {
      setError('Account name is required.');
      return;
    }
    const res = await insertAccount({
      name: name.trim(),
      lastFour: lastFour.trim() || null,
      accountType: type,
      notes: notes.trim() || null,
      householdId,
    });
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    setName('');
    setLastFour('');
    setNotes('');
    setAdding(false);
    load();
  };

  const saveEdit = async () => {
    if (!editing || !editName.trim()) return;
    const res = await updateAccount(editing.id, { name: editName.trim(), notes: editNotes.trim() || null }, householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    setEditing(null);
    load();
  };

  const removeAccount = async (a: Account) => {
    // Deactivate, never hard-delete — history keeps resolving.
    const res = await updateAccount(a.id, { isActive: false }, householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    load();
  };

  const restoreAccount = async (a: Account) => {
    const res = await updateAccount(a.id, { isActive: true }, householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    load();
  };

  const addMapping = async () => {
    if (!householdId || !statementText.trim() || !resolvesTo.trim()) {
      setError('Statement text and what it resolves to are both required.');
      return;
    }
    const res = await insertDescriptorMapping(statementText.trim(), resolvesTo.trim(), householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    setStatementText('');
    setResolvesTo('');
    setAddingMapping(false);
    load();
  };

  const removeMapping = async (m: DescriptorMapping) => {
    const res = await deleteDescriptorMapping(m.id, householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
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
    <ScrollView style={{ backgroundColor: tokens.bg }} contentContainerStyle={styles.container}>
      <ErrorText message={error} />

      <Card>
        <CardTitle title="Accounts" />
        {accounts.length === 0 ? (
          <EmptyState title="No accounts yet" body="Add the accounts statements come from." />
        ) : (
          accounts.map((a, i) => (
            <View
              key={a.id}
              style={[
                styles.row,
                i > 0 ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null,
              ]}
            >
              {editing?.id === a.id ? (
                <View style={{ flex: 1 }}>
                  <View style={{ gap: space.sm }}>
                    <TextField value={editName} onChangeText={setEditName} />
                    <TextField value={editNotes} onChangeText={setEditNotes} placeholder="Note" />
                  </View>
                  <View style={styles.rowActions}>
                    <SmallButton label="Save" variant="filled" onPress={saveEdit} />
                    <SmallButton label="Cancel" variant="neutral" onPress={() => setEditing(null)} />
                  </View>
                </View>
              ) : (
                <>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={[typeScale.callout, { color: a.is_active ? tokens.ink : tokens.ink3, fontWeight: '600' }]}
                      numberOfLines={1}
                    >
                      {a.name}
                      {a.last_four ? ` ··${a.last_four}` : ''}
                      {!a.is_active ? ' · removed' : ''}
                    </Text>
                    <Text style={[typeScale.footnote, { color: tokens.ink2, marginTop: 1 }]} numberOfLines={1}>
                      {a.account_type === 'credit' ? 'Credit' : 'Debit'}
                      {a.notes ? ` · ${a.notes}` : ''}
                    </Text>
                  </View>
                  <SmallButton
                    label="Edit"
                    variant="tinted"
                    onPress={() => {
                      setEditing(a);
                      setEditName(a.name);
                      setEditNotes(a.notes ?? '');
                    }}
                  />
                  {a.is_active ? (
                    <OverflowMenu items={[{ label: 'Remove account', danger: true, onPress: () => removeAccount(a) }]} />
                  ) : (
                    <SmallButton label="Restore" variant="tinted" onPress={() => restoreAccount(a)} />
                  )}
                </>
              )}
            </View>
          ))
        )}
        {adding ? (
          <View style={{ marginTop: space.md }}>
            <View style={{ gap: space.sm }}>
              <TextField placeholder="Account name" value={name} onChangeText={setName} />
              <TextField
                amount
                placeholder="Last 4 digits (optional)"
                value={lastFour}
                onChangeText={(v) => setLastFour(v.replace(/[^0-9]/g, '').slice(0, 4))}
                keyboardType="number-pad"
              />
            </View>
            <FieldLabel>Type</FieldLabel>
            <SegControl options={['credit', 'debit'] as const} value={type} onChange={setType} />
            <View style={{ marginTop: space.md }}>
              <TextField placeholder="Note (optional)" value={notes} onChangeText={setNotes} />
            </View>
            <PrimaryButton label="Add account" disabled={!name.trim()} onPress={addAccount} />
            <TextLink label="Cancel" align="center" color={tokens.ink2} onPress={() => setAdding(false)} />
          </View>
        ) : (
          <TextLink label="+ Add account" onPress={() => setAdding(true)} />
        )}
      </Card>

      <Card>
        <CardTitle
          title="Descriptor mappings"
          info="When a bank statement shows text like the left, the app resolves it to the right — this is what the twice-monthly statements reconciliation matches against."
        />
        {mappings.length === 0 ? (
          <Text style={[typeScale.footnote, { color: tokens.ink2, marginTop: space.sm }]}>No mappings yet.</Text>
        ) : (
          mappings.map((m, i) => (
            <View
              key={m.id}
              style={[
                styles.row,
                i > 0 ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null,
              ]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[typeScale.callout, { color: tokens.ink, fontWeight: '600' }]} numberOfLines={1}>
                  {m.statement_text}
                </Text>
                <Text style={[typeScale.footnote, { color: tokens.ink2, marginTop: 1 }]} numberOfLines={1}>
                  → {m.resolved_name}
                </Text>
              </View>
              <OverflowMenu items={[{ label: 'Remove mapping', danger: true, onPress: () => removeMapping(m) }]} />
            </View>
          ))
        )}
        {addingMapping ? (
          <View style={{ marginTop: space.md }}>
            <View style={{ gap: space.sm }}>
              <TextField
                placeholder="Statement text (as it appears on the statement)"
                value={statementText}
                onChangeText={setStatementText}
              />
              <TextField
                placeholder="Resolves to (merchant or label)"
                value={resolvesTo}
                onChangeText={setResolvesTo}
              />
            </View>
            <PrimaryButton
              label="Add mapping"
              disabled={!statementText.trim() || !resolvesTo.trim()}
              onPress={addMapping}
            />
            <TextLink label="Cancel" align="center" color={tokens.ink2} onPress={() => setAddingMapping(false)} />
          </View>
        ) : (
          <TextLink label="+ Add mapping" onPress={() => setAddingMapping(true)} />
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxxl },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.sm,
    minHeight: 44,
    paddingVertical: space.md,
  },
  rowActions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
});
