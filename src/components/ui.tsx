/**
 * Shared screen UI — cards, bars, controls. All colors come from the theme
 * tokens; nothing here hardcodes a household, label, or dollar amount.
 *
 * Amounts use tabular figures (fontVariant: ['tabular-nums']) so columns
 * of money line up — the same variant is on the amount styles in each screen.
 */
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { ActivityIndicator, Dimensions, Modal, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.line }, style]}>
      {children}
    </View>
  );
}

export function CardTitle({ title, right, info }: { title: string; right?: string; info?: string }) {
  const { tokens } = useTheme();
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <View>
      <View style={styles.cardTitle}>
        <View style={{ alignItems: 'center', flex: 1, flexDirection: 'row', gap: 6, minWidth: 0 }}>
          <Text style={[styles.cardTitleText, { color: tokens.ink }]}>{title}</Text>
          {info ? (
            <InfoIconButton open={infoOpen} onToggle={() => setInfoOpen((o) => !o)} onHover={setInfoOpen} />
          ) : null}
        </View>
        {right ? <Text style={{ color: tokens.ink2, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{right}</Text> : null}
      </View>
      {info && infoOpen ? <InfoText text={info} /> : null}
    </View>
  );
}

/** The ⓘ mark itself (pure visuals); wrapped in a Pressable by InfoIconButton. */
function InfoIconMark({ open }: { open: boolean }) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: open ? tokens.ink3 : 'transparent',
        borderColor: tokens.ink3,
        borderRadius: 9,
        borderWidth: 1.5,
        height: 18,
        width: 18,
      }}
    >
      <Text style={{ color: open ? tokens.surface : tokens.ink3, fontSize: 11, fontWeight: '800' }}>i</Text>
    </View>
  );
}

/** Small ⓘ button that reveals an explanation. Internal helper for InfoTip, CardTitle and InfoLabel. */
function InfoIconButton({
  open,
  onToggle,
  onHover,
}: {
  open: boolean;
  onToggle: () => void;
  onHover?: (hovering: boolean) => void;
}) {
  // On a mouse, a click fires hover-in just before the press; without this
  // guard the hover opens the tip and the press immediately toggles it shut,
  // so the first click appears to do nothing. A press within 400ms of a
  // hover-in is the same gesture — let the hover's open stand.
  const hoverAt = useRef(0);
  return (
    <Pressable
      onPress={() => {
        if (Date.now() - hoverAt.current > 400) onToggle();
      }}
      onHoverIn={() => {
        hoverAt.current = Date.now();
        onHover?.(true);
      }}
      onHoverOut={() => onHover?.(false)}
      hitSlop={8}
      accessibilityLabel={open ? 'Hide explanation' : 'Show explanation'}
      accessibilityRole="button"
    >
      <InfoIconMark open={open} />
    </Pressable>
  );
}

/** The explanation text revealed by an info icon. */
function InfoText({ text }: { text: string }) {
  const { tokens } = useTheme();
  return <Text style={{ color: tokens.ink2, fontSize: 13, lineHeight: 18, marginTop: 2 }}>{text}</Text>;
}

/**
 * Standalone info row: a small ⓘ plus a short label. Tap (or hover on web)
 * reveals the explanation below the row. Use for mid-section explanations
 * that used to sit inline as small text.
 */
export function InfoTip({ text, label = 'How this works' }: { text: string; label?: string }) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  // See InfoIconButton: a mouse click fires hover-in just before the press,
  // so a press within 400ms of a hover-in is the same gesture — ignore it
  // and let the hover's open stand.
  const hoverAt = useRef(0);
  return (
    <View>
      <Pressable
        onPress={() => {
          if (Date.now() - hoverAt.current > 400) setOpen((o) => !o);
        }}
        onHoverIn={() => {
          hoverAt.current = Date.now();
          setOpen(true);
        }}
        onHoverOut={() => setOpen(false)}
        hitSlop={8}
        accessibilityLabel={label}
        accessibilityRole="button"
        style={{ alignItems: 'center', alignSelf: 'flex-start', flexDirection: 'row', gap: 6, paddingVertical: 4 }}
      >
        <InfoIconMark open={open} />
        <Text style={{ color: tokens.ink3, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
      </Pressable>
      {open ? <InfoText text={text} /> : null}
    </View>
  );
}

/**
 * A field-label heading (e.g. "Rename bucket") with an ⓘ beside it; the
 * explanation shows below when the icon is tapped (or hovered on web).
 */
export function InfoLabel({ label, info }: { label: string; info: string }) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 14 }}>
        <Text style={{ color: tokens.ink2, fontSize: 13, fontWeight: '700' }}>{label}</Text>
        <InfoIconButton open={open} onToggle={() => setOpen((o) => !o)} onHover={setOpen} />
      </View>
      {open ? <InfoText text={info} /> : null}
    </View>
  );
}

export type OverflowMenuItem = {
  label: string;
  danger?: boolean;
  /** When set, the first tap arms the item (label becomes this) and the second tap runs onPress. */
  confirm?: string;
  onPress: () => void;
};

/**
 * A ••• button that drops down a small menu. Destructive actions live here
 * instead of as exposed buttons, so a mis-tap near a submit button can't
 * frustrate the user.
 *
 * The panel renders in a transparent Modal, positioned from the button's
 * measured window position — NOT as an absolutely positioned child of the
 * button. An in-flow panel is trapped by its parent's stacking order: on
 * the phone the Savings bucket menu dropped behind the move in/out box
 * below it, because that box is a later sibling of the button's row and
 * paints above it no matter how high the panel's own zIndex is. A Modal
 * sits above the whole screen, so the menu floats over whatever is below
 * the button, on every screen that uses it. The panel flips upward when
 * there isn't room below the button (e.g. the Activity sheet's menu near
 * the bottom of the screen).
 */
export function OverflowMenu({ items, label = 'More actions' }: { items: OverflowMenuItem[]; label?: string }) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const triggerRef = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const close = () => {
    setOpen(false);
    setArmed(null);
  };
  const toggle = () => {
    if (open) {
      close();
      return;
    }
    const node = triggerRef.current as unknown as { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        // A 0-size measure means layout isn't ready; fall back to a fixed spot.
        setAnchor(width > 0 && height > 0 ? { x, y, width, height } : null);
        setOpen(true);
      });
    } else {
      setAnchor(null);
      setOpen(true);
    }
  };
  const windowSize = Dimensions.get('window');
  // Each menu row is ~45px tall; estimate the panel height to decide whether
  // to drop down or flip up.
  const estHeight = items.length * 45 + 2;
  const flipUp = anchor != null && anchor.y + anchor.height + 4 + estHeight > windowSize.height;
  const panelStyle = anchor
    ? flipUp
      ? { bottom: windowSize.height - anchor.y + 4, right: windowSize.width - (anchor.x + anchor.width) }
      : { top: anchor.y + anchor.height + 4, right: windowSize.width - (anchor.x + anchor.width) }
    : { top: 120, right: 16 };
  return (
    <View ref={triggerRef} style={{ position: 'relative' }}>
      <Pressable
        onPress={toggle}
        hitSlop={8}
        accessibilityLabel={label}
        accessibilityRole="button"
        style={{ paddingHorizontal: 8, paddingVertical: 4 }}
      >
        <Text style={{ color: tokens.ink2, fontSize: 18, fontWeight: '800', letterSpacing: 2 }}>•••</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="none" onRequestClose={close}>
        <View style={{ flex: 1 }}>
          <Pressable
            onPress={close}
            accessibilityLabel="Close menu"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <View
            style={{
              position: 'absolute',
              ...panelStyle,
              minWidth: 200,
              backgroundColor: tokens.surface,
              borderColor: tokens.line,
              borderWidth: 1,
              borderRadius: 12,
              overflow: 'hidden',
              shadowColor: '#000000',
              shadowOpacity: 0.15,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 4 },
              elevation: 8,
            }}
          >
            {items.map((item, i) => {
              const isArmed = armed === item.label;
              return (
                <Pressable
                  key={item.label}
                  onPress={() => {
                    if (item.confirm && !isArmed) {
                      setArmed(item.label);
                      return;
                    }
                    close();
                    item.onPress();
                  }}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    ...(i > 0 ? { borderTopWidth: 1, borderTopColor: tokens.line } : null),
                  }}
                >
                  <Text style={{ color: item.danger ? tokens.danger : tokens.ink, fontSize: 14, fontWeight: '700' }}>
                    {isArmed && item.confirm ? item.confirm : item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </View>
  );
}

export function SectionTitle({ title }: { title: string }) {
  const { tokens } = useTheme();
  return <Text style={[styles.sectionTitle, { color: tokens.ink2 }]}>{title}</Text>;
}

/** Thin progress bar (0–1 fill), with an optional pace tick at `pace` (0–1). */
export function Bar({
  fill,
  color,
  pace,
  height = 8,
}: {
  fill: number;
  color: string;
  pace?: number;
  height?: number;
}) {
  const { tokens } = useTheme();
  const clamped = Math.max(0, Math.min(1, fill));
  return (
    <View style={[styles.barTrack, { backgroundColor: tokens.surface2, height }]}>
      <View style={{ width: `${clamped * 100}%`, height: '100%', backgroundColor: color, borderRadius: 99 }} />
      {pace !== undefined && pace >= 0 && pace <= 1 ? (
        <View style={[styles.paceTick, { left: `${pace * 100}%`, backgroundColor: tokens.ink }]} />
      ) : null}
    </View>
  );
}

/** Stacked Needs / Wants / Savings / Unallocated bar. Segments: {value, color}. */
export function SplitBar({ segments }: { segments: { value: number; color: string }[] }) {
  const { tokens } = useTheme();
  const total = segments.reduce((s, x) => s + x.value, 0);
  return (
    <View style={[styles.barTrack, { backgroundColor: tokens.surface2, height: 12 }]}>
      {total > 0
        ? segments
            .filter((s) => s.value > 0)
            .map((s, i) => (
              <View
                key={i}
                style={{ width: `${(s.value / total) * 100}%`, height: '100%', backgroundColor: s.color }}
              />
            ))
        : null}
      {total < 100 ? (
        <View style={{ width: `${100 - total}%`, height: '100%', backgroundColor: tokens.unallocated }} />
      ) : null}
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const { tokens } = useTheme();
  const bg = disabled ? tokens.unallocated : danger ? tokens.danger : tokens.brand;
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={[styles.primaryButton, { backgroundColor: bg }]}
    >
      <Text style={[styles.primaryButtonText, { color: tokens.brandInk }]}>{label}</Text>
    </Pressable>
  );
}

export function SegControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.seg, { backgroundColor: tokens.surface2 }]}>
      {options.map((o) => (
        <Pressable
          key={o}
          onPress={() => onChange(o)}
          style={[styles.segButton, value === o && { backgroundColor: tokens.surface }]}
        >
          <Text style={{ color: value === o ? tokens.ink : tokens.ink2, fontWeight: '600', fontSize: 13 }}>
            {o}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function RowButton({
  title,
  subtitle,
  right,
  onPress,
  danger,
}: {
  title: string;
  subtitle?: string;
  right?: string;
  onPress?: () => void;
  danger?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.rowButton}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.rowTitle, { color: danger ? tokens.danger : tokens.ink }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={{ color: tokens.ink3, fontSize: 12.5, marginTop: 2 }} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? (
        <Text style={{ color: tokens.ink, fontSize: 14, fontWeight: '600', marginLeft: 8, fontVariant: ['tabular-nums'] }}>{right}</Text>
      ) : null}
      {onPress ? <Text style={{ color: tokens.ink3, fontSize: 16, marginLeft: 6 }}>›</Text> : null}
    </Pressable>
  );
}

export function LoadingView({ label = 'Loading…' }: { label?: string }) {
  const { tokens } = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={tokens.brand} />
      <Text style={{ color: tokens.ink2, marginTop: 12 }}>{label}</Text>
    </View>
  );
}

/**
 * Pull-to-refresh for the tab screens. The app pinned to the iPhone Home
 * Screen runs in standalone web-app mode, which has no refresh button and
 * no browser pull-to-refresh, so the tabs offer it themselves.
 *
 * This is the platform RefreshControl, not a custom gesture: on iOS it only
 * fires after a deliberate pull past its threshold, so a short accidental
 * bounce can't trigger it — that built-in resistance is the point.
 *
 * A pull reloads the whole page on web, which fetches the latest deployed
 * bundle. The user stays signed in across a reload (the Supabase session
 * persists in storage), so a reload is safe. The spinner is momentary by
 * nature — the page unloads right after the pull fires. (Off the web there
 * is no page to reload, so the control just settles.)
 */
export function PageRefreshControl() {
  const { tokens } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <RefreshControl
      refreshing={refreshing}
      tintColor={tokens.brand}
      colors={[tokens.brand]}
      onRefresh={() => {
        setRefreshing(true);
        if (typeof window !== 'undefined' && window.location?.reload) {
          window.location.reload();
        } else {
          setRefreshing(false);
        }
      }}
    />
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  const { tokens } = useTheme();
  return (
    <View style={styles.empty}>
      <Text style={[styles.emptyTitle, { color: tokens.ink }]}>{title}</Text>
      {body ? <Text style={{ color: tokens.ink2, fontSize: 13.5, lineHeight: 19, marginTop: 6 }}>{body}</Text> : null}
    </View>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  const { tokens } = useTheme();
  if (!message) return null;
  return <Text style={{ color: tokens.danger, fontSize: 13.5, lineHeight: 19, marginTop: 8 }}>{message}</Text>;
}

const styles = StyleSheet.create({
  barTrack: { borderRadius: 99, flexDirection: 'row', overflow: 'hidden', position: 'relative' },
  card: { borderRadius: 16, borderWidth: 1, marginTop: 12, padding: 16 },
  cardTitle: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  cardTitleText: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 },
  empty: { alignItems: 'center', paddingVertical: 20 },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  paceTick: { bottom: -3, position: 'absolute', top: -3, width: 2.5, borderRadius: 2, opacity: 0.55 },
  primaryButton: { alignItems: 'center', borderRadius: 12, marginTop: 14, paddingVertical: 13 },
  primaryButtonText: { fontSize: 15, fontWeight: '700' },
  rowButton: { alignItems: 'center', flexDirection: 'row', paddingVertical: 10 },
  rowTitle: { fontSize: 14.5, fontWeight: '600' },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginTop: 20, textTransform: 'uppercase' },
  seg: { borderRadius: 10, flexDirection: 'row', padding: 3 },
  segButton: { alignItems: 'center', borderRadius: 8, flex: 1, paddingHorizontal: 14, paddingVertical: 8 },
});
