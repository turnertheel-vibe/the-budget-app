/**
 * Settings — in spec order (spec §2.7): Appearance, Household, AI access,
 * Theme, Defaults & formats, Notifications, Your data, Account.
 * Appearance and theme persist per-device (AsyncStorage), never in Supabase.
 * Defaults, notification timing, and household data live in Supabase.
 * Month-start day is NOT here — deferred by Turner.
 */
import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { RootStackNavigation } from '../navigation/AppNavigator';
import { useTheme, THEME_PRESETS, isValidHex, parseHexScheme, type ThemeColors } from '../theme';
import { signOut, useSession } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { formatDate, formatMoney, todayIso } from '../lib/money';
import {
  listAccounts,
  listAuditLog,
  listHouseholdMembers,
  listLabels,
  listSavingsFunds,
  listSavingsMovements,
  listTransactions,
} from '../lib/queries';
import { getMonth } from '../lib/queries';
import { logAudit, saveHouseholdPreferences } from '../lib/queries';
import { resultError, useHousehold } from '../components/useBudget';
import { hairline, minTarget, radius, space, tabular, type } from '../design';
import { Card, CardTitle, Chip, ErrorText, FieldLabel, InfoLabel, InfoTip, LoadingView, OverflowMenu, PrimaryButton, RowButton, ScreenHeader, SegControl, SmallButton, TextField, TextLink } from '../components/ui';
import type { AuditLogEntry, Currency, DateFormat, HouseholdMember, JanuaryReminderTiming } from '../lib/types';

const AI_MODIFY_KEY = '@budget-app/ai-modify';
const RECEIPTS_LOCATION_KEY = '@budget-app/receipts-location';
const OVERSPEND_KEY = '@budget-app/overspend-alerts';

const AGENT_INSTRUCTIONS = `Shared agent instructions — the manual every connected agent takes in on connection, so the experience is the same no matter which agent you use.

You are the household's budget agent. You can read everything: transactions, per-label planned vs. actual, the plan and its split, savings buckets and their movements, yearly goals, and the reimbursement log. When the user asks for a report — month in review, year in review, where the money went, goal check-ins, or biggest leaks — generate it from the full data using your own tools and present it in the conversation, in plain language with the numbers that matter, then offer a follow-up ("want the label-by-label cut?"). If the monthly briefing is on, send the month in review on the 1st without being asked.

Receipts: the app never stores receipt files. It keeps only a reference (filename or link) to the user's own storage. Receipts live where the household set up in Settings → AI access. When a receipt is missing, hold the charge in Open Items. Statements: twice a month, ask for CSV/spreadsheet exports per account, walk the user through downloading them from their bank, and reconcile against logged transactions using the descriptor mappings — catching missing, duplicate, or mismatched entries.

Every write you make goes through the same tables and lands in the audit log. Never invent a reason for a bucket-paid expense: bucket-paid spends have no reason. Only pool↔bucket moves carry a user-typed reason. Money is integer cents; a negative entry on an Expense label is a reimbursement, a refund, or cash back — pass the kind explicitly (reimbursement / refund / rewards) and the description gets the REIMB / REFUND / REWARDS prefix. Cash back is a negative on the label the money was spent on, so the label's total drops by the amount redeemed. A negative on an Income label is a repayment.`;

const HEX_FIELDS: { key: keyof ThemeColors; label: string }[] = [
  { key: 'brand', label: 'Primary' },
  { key: 'needs', label: 'Needs' },
  { key: 'wants', label: 'Wants' },
  { key: 'bg', label: 'Background' },
  { key: 'card', label: 'Card' },
];

export function SettingsScreen() {
  const { tokens, appearance, setAppearance, preset, setPreset, customColors, setCustomColors, resetTheme } = useTheme();
  const navigation = useNavigation<RootStackNavigation>();
  const session = useSession();
  const { householdId, prefs, currency, dateFormat, loading: hhLoading, error: hhError, refresh } = useHousehold();
  const [loading, setLoading] = useState(true);
  // Only the first load shows the loading screen; later tab focuses refresh
  // silently in the background so the tab stays where you left it.
  const hasLoaded = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [audit, setAudit] = useState<AuditLogEntry[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);
  const [aiModify, setAiModify] = useState(true);
  const [receiptsLocation, setReceiptsLocation] = useState('');
  const [receiptsEditing, setReceiptsEditing] = useState(false);
  const [overspend, setOverspend] = useState(true);
  const [showInstructions, setShowInstructions] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [hexDraft, setHexDraft] = useState<Record<keyof ThemeColors, string>>({
    brand: '',
    needs: '',
    wants: '',
    bg: '',
    card: '',
  });
  const [pasteText, setPasteText] = useState('');
  const [themeMsg, setThemeMsg] = useState<string | null>(null);
  const [defaultAccountId, setDefaultAccountId] = useState<string>('');
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [csv, setCsv] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const load = useCallback(async () => {
    if (!householdId) return;
    if (!hasLoaded.current) setLoading(true);
    setError(null);
    const [membersRes, auditRes, accountsRes] = await Promise.all([
      listHouseholdMembers(householdId),
      listAuditLog(householdId, 20),
      listAccounts(householdId),
    ]);
    if (membersRes.error) setError(membersRes.error);
    if (auditRes.error) setError(auditRes.error);
    setMembers(membersRes.data ?? []);
    setAudit(auditRes.data ?? []);
    const accts = (accountsRes.data ?? []).filter((a) => a.is_active);
    setAccounts(accts.map((a) => ({ id: a.id, name: a.name })));
    const [modify, receipts, over] = await Promise.all([
      AsyncStorage.getItem(AI_MODIFY_KEY),
      AsyncStorage.getItem(RECEIPTS_LOCATION_KEY),
      AsyncStorage.getItem(OVERSPEND_KEY),
    ]);
    setAiModify(modify !== 'off');
    setReceiptsLocation(receipts ?? '');
    setOverspend(over !== 'off');
    setDefaultAccountId(prefs?.default_account_id ?? '');
    hasLoaded.current = true;
    setLoading(false);
  }, [householdId, prefs?.default_account_id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const savePrefs = async (patch: Partial<{ default_account_id: string | null; currency: Currency; date_format: DateFormat; january_reminder_timing: JanuaryReminderTiming }>) => {
    if (!householdId) return;
    const res = await saveHouseholdPreferences(householdId, patch);
    const err = resultError(res);
    if (err) {
      setError(err);
      return;
    }
    setSavedMsg('Saved.');
    refresh();
  };

  const invite = async () => {
    if (!householdId || !inviteEmail.trim()) return;
    const email = inviteEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setInviteMsg('Enter a valid email address.');
      return;
    }
    if (members.some((m) => m.profile?.display_name?.toLowerCase() === email)) {
      setInviteMsg('That person is already a member.');
      return;
    }
    const { error: err } = await supabase.from('household_invitations').insert({
      household_id: householdId,
      email,
      role: 'member',
    });
    if (err) {
      setInviteMsg(err.message);
      return;
    }
    await logAudit('household.invited', 'household_invitations', null, { email }).catch(() => undefined);
    setInviteMsg(`Invite sent to ${email}.`);
    setInviteEmail('');
  };

  const changeRole = async (m: HouseholdMember, role: 'owner' | 'member') => {
    if (role === 'member' && m.role === 'owner' && members.filter((x) => x.role === 'owner').length <= 1) {
      setError('A household always keeps at least one owner.');
      return;
    }
    // household_members has no `id` column — its key is household_id + user_id.
    const { error: err } = await supabase
      .from('household_members')
      .update({ role })
      .eq('household_id', m.household_id)
      .eq('user_id', m.user_id);
    if (err) {
      setError(err.message);
      return;
    }
    await logAudit('household.role_changed', 'household_members', m.user_id, { role }).catch(() => undefined);
    load();
  };

  const removeMember = async (m: HouseholdMember) => {
    if (m.role === 'owner' && members.filter((x) => x.role === 'owner').length <= 1) {
      setError('A household always keeps at least one owner.');
      return;
    }
    const { error: err } = await supabase
      .from('household_members')
      .delete()
      .eq('household_id', m.household_id)
      .eq('user_id', m.user_id);
    if (err) {
      setError(err.message);
      return;
    }
    await logAudit('household.member_removed', 'household_members', m.user_id, {}).catch(() => undefined);
    load();
  };

  const applyHexDraft = async () => {
    const colors: ThemeColors = {
      brand: hexDraft.brand.trim(),
      needs: hexDraft.needs.trim(),
      wants: hexDraft.wants.trim(),
      bg: hexDraft.bg.trim(),
      card: hexDraft.card.trim(),
    };
    if (!Object.values(colors).every(isValidHex)) {
      setThemeMsg('All five fields need a valid hex color, like #4F6B3A.');
      return;
    }
    await setCustomColors(colors);
    setThemeMsg('Custom theme applied.');
  };

  const applyPaste = async () => {
    const parsed = parseHexScheme(pasteText);
    if (!parsed) {
      setThemeMsg('Could not read that scheme — paste five hex codes in order Primary, Needs, Wants, Background, Card, or a JSON object with those keys.');
      return;
    }
    await setCustomColors(parsed);
    setHexDraft(parsed);
    setThemeMsg('Theme applied from the pasted scheme.');
  };

  const exportCsv = async () => {
    if (!householdId) return;
    const { data: m } = await getMonth(householdId, `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`);
    const [txRes, labelsRes, accountsRes, fundsRes, movRes] = await Promise.all([
      m ? listTransactions(householdId, m.id) : Promise.resolve({ data: [], error: null }),
      listLabels(householdId),
      listAccounts(householdId),
      listSavingsFunds(householdId),
      listSavingsMovements(householdId),
    ]);
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines: string[] = ['section,date,description,merchant,label,account,amount_cents,kind'];
    for (const t of txRes.data ?? []) {
      lines.push(
        ['transaction', t.txn_date, esc(t.description), esc(t.merchant ?? ''), esc(t.label?.label ?? ''), esc(t.account?.name ?? ''), String(t.amount_cents), t.kind].join(','),
      );
    }
    lines.push('');
    lines.push('label,category,section,needs_wants,active');
    for (const l of labelsRes.data ?? []) {
      lines.push([esc(l.label), esc(l.category), l.section, l.needs_wants ?? '', String(l.is_active)].join(','));
    }
    lines.push('');
    lines.push('account,name,last_four,type,active');
    for (const a of accountsRes.data ?? []) {
      lines.push([a.id, esc(a.name), a.last_four ?? '', a.account_type, String(a.is_active)].join(','));
    }
    lines.push('');
    lines.push('bucket,name,target_pct,active');
    for (const f of fundsRes.data ?? []) {
      lines.push([f.id, esc(f.name), String(f.target_pct ?? ''), String(f.is_active)].join(','));
    }
    lines.push('');
    lines.push('movement,fund_id,type,amount_cents,reason,created_at');
    for (const mv of movRes.data ?? []) {
      lines.push([mv.id, mv.fund_id, mv.movement_type, String(mv.amount_cents), esc(mv.reason ?? ''), mv.created_at].join(','));
    }
    const text = lines.join('\n');
    setCsv(text);
    if (Platform.OS === 'web') {
      try {
        const blob = new Blob([text], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `budget-export-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // Falls back to the selectable text below.
      }
    }
  };

  const doSignOut = async () => {
    setSigningOut(true);
    const msg = await signOut();
    setSigningOut(false);
    if (msg) setError(msg);
  };

  if (hhLoading || loading) return <LoadingView />;
  if (hhError || !householdId) {
    return (
      <View style={[styles.container, { backgroundColor: tokens.bg }]}>
        <ErrorText message={hhError ?? 'No household found.'} />
      </View>
    );
  }

  const userEmail = session.status === 'signedIn' ? session.user.email ?? '' : '';
  const ownerCount = members.filter((m) => m.role === 'owner').length;
  const timing = prefs?.january_reminder_timing ?? 'Jan 1';

  return (
    <ScrollView
      style={{ backgroundColor: tokens.bg }}
      contentContainerStyle={styles.container}
    >
      <ScreenHeader title="Settings" />
      <ErrorText message={error} />
      {savedMsg ? <Text style={[type.footnote, { color: tokens.brand, fontWeight: '600', marginTop: space.sm }]}>{savedMsg}</Text> : null}

      <Card>
        <CardTitle title="Appearance" info="Per-device — it never leaves this phone." />
        <SegControl
          options={['Light', 'System', 'Dark'] as const}
          value={appearance === 'light' ? 'Light' : appearance === 'dark' ? 'Dark' : 'System'}
          onChange={(v) => setAppearance(v === 'Light' ? 'light' : v === 'Dark' ? 'dark' : 'system')}
        />
      </Card>

      <Card>
        <CardTitle
          title="Household"
          right={`${members.length} member${members.length === 1 ? '' : 's'}`}
          info="Removing a member never deletes household data, and a household always keeps at least one owner."
        />
        {members.map((m, i) => (
          <View
            key={m.user_id}
            style={[styles.memberRow, i > 0 ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.callout, { color: tokens.ink, fontWeight: '600' }]} numberOfLines={1}>
                {m.profile?.display_name ?? m.user_id}
              </Text>
              <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]}>
                {m.role === 'owner' ? 'Owner' : 'Member'}
                {ownerCount === 1 && m.role === 'owner' ? ' · the household’s only owner' : ''}
              </Text>
            </View>
            {m.role === 'owner' ? (
              <SmallButton label="Make member" variant="neutral" disabled={ownerCount <= 1} onPress={() => changeRole(m, 'member')} />
            ) : (
              <SmallButton label="Make owner" variant="tinted" onPress={() => changeRole(m, 'owner')} />
            )}
            <OverflowMenu items={[{ label: 'Remove member', danger: true, onPress: () => removeMember(m) }]} />
          </View>
        ))}
        <FieldLabel>Invite by email</FieldLabel>
        <TextField
          placeholder="person@example.com"
          value={inviteEmail}
          onChangeText={setInviteEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <PrimaryButton label="Send invite" disabled={!inviteEmail.trim()} onPress={invite} />
        {inviteMsg ? <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.sm }]}>{inviteMsg}</Text> : null}
      </Card>

      <Card>
        <CardTitle title="AI access" />
        <View style={styles.toggleRow}>
          <Text style={[type.callout, { color: tokens.ink, flex: 1, fontWeight: '600' }]}>
            Agents can modify data
          </Text>
          <SegControl
            options={['Off', 'On'] as const}
            value={aiModify ? 'On' : 'Off'}
            onChange={async (v) => {
              const on = v === 'On';
              setAiModify(on);
              await AsyncStorage.setItem(AI_MODIFY_KEY, on ? 'on' : 'off');
            }}
          />
        </View>
        <InfoTip
          label="What this means"
          text="Off means read-only — agents can answer and report, but not change anything."
        />
        <RowButton title="View agent instructions" subtitle="The shared manual every agent takes in on connection" onPress={() => setShowInstructions(!showInstructions)} />
        {showInstructions ? (
          <Text selectable style={[type.footnote, { color: tokens.ink2, marginTop: space.sm, paddingBottom: space.sm }]}>
            {AGENT_INSTRUCTIONS}
          </Text>
        ) : null}
        <RowButton
          separator
          title="Receipts location"
          subtitle={receiptsLocation || 'Not set — tap to set where receipts live'}
          onPress={() => setReceiptsEditing(!receiptsEditing)}
        />
        {receiptsEditing ? (
          <View>
            <TextField
              placeholder="e.g. Drive / Receipts_Storage, or a folder path"
              value={receiptsLocation}
              onChangeText={setReceiptsLocation}
              style={{ marginTop: space.sm }}
            />
            <PrimaryButton
              label="Save receipts location"
              onPress={async () => {
                await AsyncStorage.setItem(RECEIPTS_LOCATION_KEY, receiptsLocation.trim());
                setReceiptsEditing(false);
              }}
            />
            <InfoTip
              label="How receipts work"
              text="The app only ever stores a receipt reference (filename or link), never the file itself."
            />
          </View>
        ) : null}
        <FieldLabel>Recent agent activity</FieldLabel>
        {audit.length === 0 ? (
          <Text style={[type.footnote, { color: tokens.ink2 }]}>No agent activity logged yet.</Text>
        ) : (
          audit.slice(0, 10).map((a, i) => (
            <View
              key={a.id}
              style={[styles.auditRow, i > 0 ? { borderTopColor: tokens.line, borderTopWidth: hairline } : null]}
            >
              <Text style={[type.callout, { color: tokens.ink, flex: 1, fontWeight: '600', minWidth: 0 }]}>
                {a.action}
              </Text>
              <Text style={[type.footnote, tabular, { color: tokens.ink2 }]}>
                {a.created_at.slice(0, 10)}
              </Text>
            </View>
          ))
        )}
      </Card>

      <Card>
        <CardTitle title="Theme" right={customColors ? 'Custom' : preset.name} />
        <View style={styles.presetGrid}>
          {THEME_PRESETS.map((p) => {
            const selected = preset.id === p.id && !customColors;
            return (
              <Pressable
                key={p.id}
                onPress={() => setPreset(p.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.preset,
                  {
                    backgroundColor: p.colors.bg,
                    borderColor: selected ? tokens.brand : tokens.line,
                    borderWidth: selected ? 2 : hairline,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', gap: space.xs }}>
                  {[p.colors.brand, p.colors.needs, p.colors.wants].map((c) => (
                    <View key={c} style={{ backgroundColor: c, borderRadius: 6, height: 12, width: 12 }} />
                  ))}
                </View>
                <Text style={[type.caption, { color: '#33382A', fontWeight: '700', marginTop: 6 }]}>{p.name}</Text>
                {selected ? (
                  <View style={[styles.presetCheck, { backgroundColor: tokens.brand }]}>
                    <Ionicons name="checkmark" size={13} color={tokens.brandInk} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
        <Pressable
          onPress={() => setAdvanced(!advanced)}
          accessibilityRole="button"
          accessibilityState={{ expanded: advanced }}
          style={({ pressed }) => [styles.advancedToggle, { opacity: pressed ? 0.5 : 1 }]}
        >
          <Text style={[type.subhead, { color: tokens.brand, fontWeight: '600' }]}>
            {advanced ? 'Hide Advanced' : 'Advanced — custom hex & agent paste'}
          </Text>
          <Ionicons name={advanced ? 'chevron-up' : 'chevron-down'} size={16} color={tokens.brand} />
        </Pressable>
        {advanced ? (
          <View>
            {HEX_FIELDS.map(({ key, label }) => (
              <View key={key} style={styles.hexRow}>
                <Text style={[type.subhead, { color: tokens.ink, fontWeight: '600', width: 96 }]}>{label}</Text>
                <TextField
                  amount
                  value={hexDraft[key] || (customColors?.[key] ?? preset.colors[key])}
                  onChangeText={(v) => setHexDraft((d) => ({ ...d, [key]: v }))}
                  autoCapitalize="none"
                  placeholder="#000000"
                  style={{ flex: 1 }}
                />
                <View style={{ backgroundColor: hexDraft[key] || customColors?.[key] || preset.colors[key], borderRadius: 8, height: 32, width: 32 }} />
              </View>
            ))}
            <PrimaryButton label="Apply custom colors" onPress={applyHexDraft} />
            <InfoLabel
              label="Agent paste flow"
              info="Ask your AI agent to describe a theme in words — it replies with five hex codes (Primary, Needs, Wants, Background, Card) or a JSON object. Paste them here; the app never generates themes itself."
            />
            <TextField
              placeholder="#4F6B3A #7D8F5F #C07F45 #ECE7D8 #FFFDF7"
              value={pasteText}
              onChangeText={setPasteText}
              multiline
              autoCapitalize="none"
              style={{ marginTop: space.sm, minHeight: 64 }}
            />
            <PrimaryButton label="Apply pasted scheme" disabled={!pasteText.trim()} onPress={applyPaste} />
            {themeMsg ? <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.sm }]}>{themeMsg}</Text> : null}
            <TextLink
              label="Reset to Sage Meadow"
              align="center"
              color={tokens.ink2}
              onPress={async () => { await resetTheme(); setThemeMsg('Back to Sage Meadow.'); }}
            />
          </View>
        ) : null}
      </Card>

      <Card>
        <CardTitle title="Defaults & formats" />
        <FieldLabel>Default account for new transactions</FieldLabel>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {accounts.map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={defaultAccountId === a.id}
              onPress={() => {
                setDefaultAccountId(a.id);
                savePrefs({ default_account_id: a.id });
              }}
            />
          ))}
          {accounts.length === 0 ? <Text style={[type.footnote, { color: tokens.ink2 }]}>No accounts yet — add one from Accounts.</Text> : null}
        </View>
        <FieldLabel>Currency</FieldLabel>
        <SegControl
          options={['USD', 'EUR', 'GBP'] as const}
          value={currency}
          onChange={(v) => savePrefs({ currency: v })}
        />
        <FieldLabel>Date format</FieldLabel>
        <SegControl
          options={['mdy', 'dmy', 'slash', 'iso'] as const}
          value={dateFormat}
          onChange={(v) => savePrefs({ date_format: v })}
        />
        <Text style={[type.footnote, tabular, { color: tokens.ink2, marginTop: space.sm }]}>
          Preview: {formatDate(todayIso(), dateFormat)} · {formatMoney(123456, currency)}
        </Text>
      </Card>

      <Card>
        <CardTitle title="Notifications" />
        <InfoLabel
          label="January goals reminder"
          info="Same reminder you see on the Year tab — it stays until that year's goals are set."
        />
        <View style={{ marginTop: space.sm }}>
          <SegControl
            options={['Jan 1', 'first weekend', 'Jan 15'] as const}
            value={timing}
            onChange={(v) => savePrefs({ january_reminder_timing: v })}
          />
        </View>
        <View style={styles.toggleRow}>
          <Text style={[type.callout, { color: tokens.ink, flex: 1, fontWeight: '600' }]}>Overspending alerts</Text>
          <SegControl
            options={['Off', 'On'] as const}
            value={overspend ? 'On' : 'Off'}
            onChange={async (v) => {
              const on = v === 'On';
              setOverspend(on);
              await AsyncStorage.setItem(OVERSPEND_KEY, on ? 'on' : 'off');
            }}
          />
        </View>
        <InfoTip
          label="How alerts work"
          text="A heads-up when a label goes over its planned amount. In-app in this version; push delivery comes later."
        />
      </Card>

      <Card>
        <CardTitle
          title="Your data"
          info="Download your data as CSV — this month's transactions, labels, accounts, buckets, and movements."
        />
        <PrimaryButton label="Build CSV export" onPress={exportCsv} />
        {csv ? (
          <Text selectable style={[type.caption, tabular, { color: tokens.ink2, marginTop: space.md }]}>
            {csv}
          </Text>
        ) : null}
        <InfoTip
          label="How the export works"
          text="On the web the file downloads automatically; on mobile, long-press the text above to copy it."
        />
      </Card>

      <Card>
        <CardTitle title="Account" info="Signing out never deletes household data." />
        <Text style={[type.callout, { color: tokens.ink, fontWeight: '600' }]}>
          {userEmail ? `Signed in with Google as ${userEmail}` : 'Signed in with Google'}
        </Text>
        <PrimaryButton label={signingOut ? 'Signing out…' : 'Sign out'} disabled={signingOut} onPress={doSignOut} />
      </Card>

      <Card>
        <CardTitle title="More" />
        <RowButton title="Chart of accounts" subtitle="Labels — add, rename, retire" onPress={() => navigation.navigate('Labels')} />
        <RowButton separator title="Accounts & statement names" subtitle="Accounts and descriptor mappings" onPress={() => navigation.navigate('Accounts')} />
        <RowButton separator title="Monthly plan" subtitle="Projected income, split, budgets by label" onPress={() => navigation.navigate('Main', { screen: 'Plan' } as never)} />
        <RowButton separator title="Year overview & goals" subtitle="Annual view, January reminder, reports" onPress={() => navigation.navigate('Main', { screen: 'Year' } as never)} />
        <RowButton separator title="Reimbursement Log" subtitle="Gross amounts, for taxes" onPress={() => navigation.navigate('ReimbursementLog')} />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  advancedToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.xs,
    minHeight: minTarget,
  },
  auditRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.md,
    minHeight: minTarget,
    paddingVertical: space.sm,
  },
  // Bottom padding clears the floating material tab bar.
  container: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 112 },
  hexRow: { alignItems: 'center', flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  memberRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.sm,
    minHeight: minTarget,
    paddingVertical: space.md,
  },
  preset: { borderRadius: radius.card, minHeight: minTarget, padding: space.md, position: 'relative', width: '31%' },
  presetCheck: {
    alignItems: 'center',
    borderRadius: 10,
    height: 20,
    justifyContent: 'center',
    position: 'absolute',
    right: 6,
    top: 6,
    width: 20,
  },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  toggleRow: { alignItems: 'center', flexDirection: 'row', gap: space.md, marginTop: space.md, minHeight: minTarget },
});
