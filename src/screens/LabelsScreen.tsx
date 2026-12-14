/**
 * Labels — Chart of accounts (spec §2.8).
 * Add / rename / retire labels. Retire deactivates, never hard-deletes, so
 * history keeps resolving. Retired labels leave pickers but stay on old rows.
 * New Expense labels ask Needs/Wants (default Wants, v3 D3).
 */
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../theme';
import { hairline, radius, space, type } from '../design';
import { supabase } from '../lib/supabase';
import { listLabels } from '../lib/queries';
import { logAudit } from '../lib/queries';
import { insertLabel, renameLabel, retireLabel } from '../lib/reference';
import { resultError, useHousehold } from '../components/useBudget';
import { Card, CardTitle, Chip, EmptyState, ErrorText, FieldLabel, InfoTip, LoadingView, OverflowMenu, PrimaryButton, SearchField, SegControl, SmallButton, TextField, TextLink } from '../components/ui';
import type { Label, LabelSection, NeedsWants } from '../lib/types';

const SECTIONS: LabelSection[] = ['Expense', 'Income', 'Savings', 'Rewards'];

export function LabelsScreen() {
  const { tokens } = useTheme();
  const { householdId, loading: hhLoading, error: hhError } = useHousehold();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [labels, setLabels] = useState<Label[]>([]);
  const [search, setSearch] = useState('');
  const [sectionFilter, setSectionFilter] = useState<'All' | LabelSection>('All');
  const [showRetired, setShowRetired] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [section, setSection] = useState<LabelSection>('Expense');
  const [needsWants, setNeedsWants] = useState<NeedsWants>('Wants');
  const [editing, setEditing] = useState<Label | null>(null);
  const [editName, setEditName] = useState('');

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    const { data, error: err } = await listLabels(householdId);
    if (err) setError(err);
    setLabels(data ?? []);
    setLoading(false);
  }, [householdId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return labels.filter((l) => {
      if (!showRetired && !l.is_active) return false;
      if (sectionFilter !== 'All' && l.section !== sectionFilter) return false;
      if (q && !l.label.toLowerCase().includes(q) && !l.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [labels, search, sectionFilter, showRetired]);

  const addLabel = async () => {
    if (!householdId || !name.trim() || !category.trim()) {
      setError('Name and category are both required.');
      return;
    }
    const res = await insertLabel({
      label: name.trim(),
      category: category.trim(),
      section,
      needsWants: section === 'Expense' ? needsWants : null,
      householdId,
    });
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    setName('');
    setCategory('');
    setAdding(false);
    load();
  };

  const saveRename = async () => {
    // The data layer renames by name only; the category stays as created.
    if (!editing || !editName.trim()) return;
    const res = await renameLabel(editing.id, editName.trim(), householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    setEditing(null);
    load();
  };

  const retire = async (l: Label) => {
    const res = await retireLabel(l.id, householdId);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    load();
  };

  const restore = async (l: Label) => {
    // No data-layer restore yet — reactivation is a plain update.
    const { error: err } = await supabase.from('labels').update({ is_active: true }).eq('id', l.id);
    if (err) {
      setError(err.message);
      return;
    }
    await logAudit('label.restored', 'labels', l.id, { label: l.label }).catch(() => undefined);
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
      <InfoTip label="How labels work" text="Labels are user-editable reference data, never hardcoded." />
      <ErrorText message={error} />

      <SearchField placeholder="Search labels" value={search} onChangeText={setSearch} />
      <View style={styles.chipRow}>
        {(['All', ...SECTIONS] as const).map((s) => (
          <Chip key={s} label={s} selected={sectionFilter === s} onPress={() => setSectionFilter(s)} />
        ))}
        <Chip label="Retired" selected={showRetired} onPress={() => setShowRetired(!showRetired)} />
      </View>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState title="No labels match" body="Try a different search or section, or add a label below." />
        </Card>
      ) : (
        <View style={[styles.group, { backgroundColor: tokens.surface, borderColor: tokens.line, shadowColor: tokens.ink }]}>
          {filtered.map((l, i) => (
            <View
              key={l.id}
              style={[
                styles.row,
                i > 0 ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null,
              ]}
            >
              {editing?.id === l.id ? (
                <View style={{ flex: 1 }}>
                  <TextField value={editName} onChangeText={setEditName} />
                  <InfoTip
                    label="About renaming"
                    text={`Category stays “${editing.category}” — renaming changes the name only.`}
                  />
                  <View style={styles.rowActions}>
                    <SmallButton label="Save" variant="filled" onPress={saveRename} />
                    <SmallButton label="Cancel" variant="neutral" onPress={() => setEditing(null)} />
                  </View>
                </View>
              ) : (
                <>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={[type.callout, { color: l.is_active ? tokens.ink : tokens.ink3, fontWeight: '600' }]}
                      numberOfLines={1}
                    >
                      {l.label}
                      {!l.is_active ? ' · retired' : ''}
                    </Text>
                    <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]} numberOfLines={1}>
                      {l.category} · {l.section}
                      {l.needs_wants ? ` · ${l.needs_wants}` : ''}
                    </Text>
                  </View>
                  <SmallButton
                    label="Rename"
                    variant="tinted"
                    onPress={() => {
                      setEditing(l);
                      setEditName(l.label);
                    }}
                  />
                  {l.is_active ? (
                    <OverflowMenu items={[{ label: 'Retire label', danger: true, onPress: () => retire(l) }]} />
                  ) : (
                    <SmallButton label="Restore" variant="tinted" onPress={() => restore(l)} />
                  )}
                </>
              )}
            </View>
          ))}
        </View>
      )}

      <Card>
        <CardTitle
          title="Add a label"
          info="Retiring a label never deletes it — old transactions keep resolving to it, and it leaves the pickers."
        />
        {adding ? (
          <>
            <View style={{ gap: space.sm }}>
              <TextField placeholder="Label name" value={name} onChangeText={setName} />
              <TextField placeholder="Category" value={category} onChangeText={setCategory} />
            </View>
            <FieldLabel>Section</FieldLabel>
            <SegControl options={SECTIONS} value={section} onChange={setSection} />
            {section === 'Expense' ? (
              <>
                <FieldLabel>Needs or Wants?</FieldLabel>
                <SegControl
                  options={['Needs', 'Wants'] as const}
                  value={needsWants}
                  onChange={setNeedsWants}
                />
              </>
            ) : null}
            <PrimaryButton label="Add label" disabled={!name.trim() || !category.trim()} onPress={addLabel} />
            <TextLink label="Cancel" align="center" color={tokens.ink2} onPress={() => setAdding(false)} />
          </>
        ) : (
          <TextLink label="+ Add a label" onPress={() => setAdding(true)} />
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  container: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xxxl },
  group: {
    borderRadius: radius.card,
    borderWidth: hairline,
    marginTop: space.lg,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.sm,
    minHeight: 44,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  rowActions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
});
