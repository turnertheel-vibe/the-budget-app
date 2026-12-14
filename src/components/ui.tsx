/**
 * Shared screen UI — cards, bars, controls. All colors come from the theme
 * tokens; all sizes from the design tokens (src/design.ts): Apple's type
 * scale, 8pt spacing, hairline separators, 44pt tap targets, spring-like
 * press feedback. Nothing here hardcodes a household, label, or amount.
 *
 * Amounts use tabular figures (fontVariant: ['tabular-nums']) so columns
 * of money line up — the same variant is on the amount styles in each screen.
 */
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { PressableProps, TextInputProps, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { barDuration, hairline, pressScale, radius, reducedMotion, space, tabular, type } from '../design';

/**
 * A Pressable with Apple's press feedback: filled controls settle slightly
 * under the finger (spring scale), plain ones dim. Reduced-motion users
 * get the dim only.
 */
export function PressableScale({
  children,
  style,
  dimOnly,
  ...rest
}: PressableProps & { children: ReactNode; style?: ViewStyle | ViewStyle[]; dimOnly?: boolean }) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const animate = (toScale: number, toOpacity: number) => {
    if (reducedMotion || dimOnly) {
      Animated.timing(opacity, { toValue: toOpacity, duration: 120, useNativeDriver: true }).start();
      return;
    }
    Animated.spring(scale, { toValue: toScale, friction: 7, tension: 300, useNativeDriver: true }).start();
    Animated.timing(opacity, { toValue: toOpacity, duration: 120, useNativeDriver: true }).start();
  };
  return (
    <Pressable
      {...rest}
      onPressIn={(e) => {
        animate(pressScale, dimOnly ? 0.6 : 0.92);
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        animate(1, 1);
        rest.onPressOut?.(e);
      }}
    >
      <Animated.View style={[style, { transform: [{ scale }], opacity }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.surface,
          borderColor: tokens.line,
          shadowColor: tokens.ink,
        },
        style,
      ]}
    >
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
        <View style={{ alignItems: 'center', flex: 1, flexDirection: 'row', gap: 2, minWidth: 0 }}>
          <Text style={[type.headline, { color: tokens.ink, fontWeight: '700' }]}>{title}</Text>
          {info ? (
            <InfoIconButton open={infoOpen} onToggle={() => setInfoOpen((o) => !o)} onHover={setInfoOpen} />
          ) : null}
        </View>
        {right ? (
          <Text style={[type.subhead, tabular, { color: tokens.ink2, fontWeight: '600' }]}>{right}</Text>
        ) : null}
      </View>
      {info && infoOpen ? <InfoText text={info} /> : null}
    </View>
  );
}

/** The ⓘ mark itself (pure visuals); wrapped in a Pressable by InfoIconButton. */
function InfoIconMark({ open }: { open: boolean }) {
  const { tokens } = useTheme();
  return (
    <Ionicons
      name={open ? 'information-circle' : 'information-circle-outline'}
      size={20}
      color={tokens.ink3}
    />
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
      hitSlop={12}
      accessibilityLabel={open ? 'Hide explanation' : 'Show explanation'}
      accessibilityRole="button"
      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, padding: 2 })}
    >
      <InfoIconMark open={open} />
    </Pressable>
  );
}

/** The explanation text revealed by an info icon. */
function InfoText({ text }: { text: string }) {
  const { tokens } = useTheme();
  return <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.xs }]}>{text}</Text>;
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
        hitSlop={{ top: 6, bottom: 6 }}
        accessibilityLabel={label}
        accessibilityRole="button"
        style={({ pressed }) => ({
          alignItems: 'center',
          alignSelf: 'flex-start',
          flexDirection: 'row',
          gap: 6,
          minHeight: 32,
          opacity: pressed ? 0.5 : 1,
          paddingVertical: space.xs,
        })}
      >
        <InfoIconMark open={open} />
        <Text style={[type.footnote, { color: tokens.ink3, fontWeight: '600' }]}>{label}</Text>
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
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 2, marginTop: space.lg, marginBottom: 2 }}>
        <Text style={[type.footnote, { color: tokens.ink2, fontWeight: '600' }]}>{label}</Text>
        <InfoIconButton open={open} onToggle={() => setOpen((o) => !o)} onHover={setOpen} />
      </View>
      {open ? <InfoText text={info} /> : null}
    </View>
  );
}

/** Stacked form label (Apple footnote, secondary). Field follows below. */
export function FieldLabel({ children }: { children: string }) {
  const { tokens } = useTheme();
  return (
    <Text style={[type.footnote, { color: tokens.ink2, fontWeight: '600', marginTop: space.lg, marginBottom: 6 }]}>
      {children}
    </Text>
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
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (open) {
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: reducedMotion ? 0 : 160,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
  }, [open, anim]);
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
  // Each menu row is 44 tall; estimate the panel height to decide whether
  // to drop down or flip up.
  const estHeight = items.length * 44 + 2;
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
        hitSlop={6}
        accessibilityLabel={label}
        accessibilityRole="button"
        style={({ pressed }) => ({
          alignItems: 'center',
          height: 36,
          justifyContent: 'center',
          opacity: pressed ? 0.5 : 1,
          width: 36,
        })}
      >
        <Ionicons name="ellipsis-horizontal" size={22} color={tokens.ink2} />
      </Pressable>
      <Modal visible={open} transparent animationType="none" onRequestClose={close}>
        <View style={{ flex: 1 }}>
          <Pressable
            onPress={close}
            accessibilityLabel="Close menu"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <Animated.View
            style={{
              position: 'absolute',
              ...panelStyle,
              minWidth: 220,
              backgroundColor: tokens.surface,
              borderColor: tokens.line,
              borderWidth: hairline,
              borderRadius: radius.menu,
              overflow: 'hidden',
              shadowColor: '#000000',
              shadowOpacity: 0.18,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
              opacity: anim,
              transform: [
                { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [reducedMotion ? 1 : 0.96, 1] }) },
              ],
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
                  style={({ pressed }) => ({
                    backgroundColor: pressed ? tokens.surface2 : 'transparent',
                    justifyContent: 'center',
                    minHeight: 44,
                    paddingHorizontal: space.lg,
                    paddingVertical: space.md,
                    ...(i > 0 ? { borderTopWidth: hairline, borderTopColor: tokens.line } : null),
                  })}
                >
                  <Text style={[type.callout, { color: item.danger ? tokens.danger : tokens.ink }]}>
                    {isArmed && item.confirm ? item.confirm : item.label}
                  </Text>
                </Pressable>
              );
            })}
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
}

/** Apple grouped-list section header: footnote, semibold, uppercase, secondary. */
export function SectionTitle({ title }: { title: string }) {
  const { tokens } = useTheme();
  return (
    <Text
      style={[
        type.footnote,
        {
          color: tokens.ink2,
          fontWeight: '600',
          letterSpacing: 0.4,
          marginTop: space.xxl,
          textTransform: 'uppercase',
        },
      ]}
    >
      {title}
    </Text>
  );
}

/**
 * Large-title screen header (Apple pattern): the title carries the screen,
 * an optional subtitle sits under it in footnote, controls trail right.
 */
export function ScreenHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={styles.screenHeader}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.largeTitle, { color: tokens.ink }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[type.footnote, tabular, { color: tokens.ink2, marginTop: 2 }]}>{subtitle}</Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

/** Round icon button, 44pt target. `filled` = Calendar-style soft circle. */
export function IconButton({
  icon,
  label,
  onPress,
  filled,
  disabled,
  color,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  filled?: boolean;
  disabled?: boolean;
  color?: string;
}) {
  const { tokens } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={{
        alignItems: 'center',
        backgroundColor: filled ? tokens.surface2 : 'transparent',
        borderRadius: 22,
        height: 44,
        justifyContent: 'center',
        opacity: disabled ? 0.35 : 1,
        width: 44,
      }}
    >
      <Ionicons name={icon} size={22} color={color ?? tokens.ink} />
    </PressableScale>
  );
}

/** ‹ Month › switcher with 44pt chevron buttons. */
export function MonthSwitcher({
  label,
  onPrev,
  onNext,
}: {
  label: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ alignItems: 'center', flexDirection: 'row', gap: space.xs }}>
      <IconButton icon="chevron-back" label="Previous month" onPress={onPrev} filled />
      <Text
        style={[type.subhead, { color: tokens.ink, fontWeight: '600', minWidth: 118, textAlign: 'center' }]}
        numberOfLines={1}
      >
        {label}
      </Text>
      <IconButton icon="chevron-forward" label="Next month" onPress={onNext} filled />
    </View>
  );
}

/** Animate a 0–1 value toward its target with a quick ease-out. */
function useAnimatedFill(fill: number) {
  const anim = useRef(new Animated.Value(reducedMotion ? fill : 0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: fill,
      duration: reducedMotion ? 0 : barDuration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [fill, anim]);
  return anim;
}

/** Thin progress bar (0–1 fill), animated. Over-plan is the caller's color call. */
export function Bar({
  fill,
  color,
  height = 8,
  trackColor,
}: {
  fill: number;
  color: string;
  height?: number;
  trackColor?: string;
}) {
  const { tokens } = useTheme();
  const clamped = Math.max(0, Math.min(1, fill));
  const anim = useAnimatedFill(clamped);
  return (
    <View style={[styles.barTrack, { backgroundColor: trackColor ?? tokens.surface2, height }]}>

      <Animated.View
        style={{
          width: anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
          height: '100%',
          backgroundColor: color,
          borderRadius: 99,
        }}
      />
    </View>
  );
}

/** Stacked Needs / Wants / Savings / Unallocated bar. Segments: {value, color} in %. */
export function SplitBar({ segments }: { segments: { value: number; color: string }[] }) {
  const { tokens } = useTheme();
  const total = segments.reduce((s, x) => s + x.value, 0);
  const anim = useAnimatedFill(1);
  const shown = segments.filter((s) => s.value > 0);
  return (
    <View style={[styles.barTrack, { backgroundColor: tokens.surface2, height: 12 }]}>
      {total > 0
        ? shown.map((s, i) => (
            <Animated.View
              key={i}
              style={{
                width: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', `${(s.value / Math.max(total, 100)) * 100}%`],
                }),
                height: '100%',
                backgroundColor: s.color,
              }}
            />
          ))
        : null}
      {total < 100 ? (
        <Animated.View
          style={{
            width: anim.interpolate({
              inputRange: [0, 1],
              outputRange: ['0%', `${100 - total}%`],
            }),
            height: '100%',
            backgroundColor: tokens.unallocated,
          }}
        />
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
  const bg = disabled ? tokens.surface2 : danger ? tokens.danger : tokens.brand;
  const fg = disabled ? tokens.ink3 : danger ? tokens.onFill : tokens.brandInk;
  return (
    <PressableScale
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={[styles.primaryButton, { backgroundColor: bg }]}
    >
      <Text style={[type.headline, tabular, { color: fg }]}>{label}</Text>
    </PressableScale>
  );
}

/**
 * Apple segmented control: soft track, raised selected thumb that slides
 * between segments. Segments are 44pt targets with hitSlop.
 */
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
  const [trackWidth, setTrackWidth] = useState(0);
  const index = Math.max(0, options.indexOf(value));
  const thumbX = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const segWidth = trackWidth > 0 ? (trackWidth - 6) / options.length : 0;
  useEffect(() => {
    if (segWidth <= 0) return;
    if (!placed.current || reducedMotion) {
      // First measure: start on the selected segment, don't slide in.
      placed.current = true;
      thumbX.setValue(index * segWidth);
      return;
    }
    Animated.spring(thumbX, {
      toValue: index * segWidth,
      friction: 9,
      tension: 260,
      useNativeDriver: true,
    }).start();
  }, [index, segWidth, thumbX]);
  return (
    <View
      style={[styles.seg, { backgroundColor: tokens.surface2 }]}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
    >
      {segWidth > 0 ? (
        <Animated.View
          style={[
            styles.segThumb,
            {
              backgroundColor: tokens.surface,
              shadowColor: tokens.ink,
              transform: [{ translateX: thumbX }],
              width: segWidth,
            },
          ]}
        />
      ) : null}
      {options.map((o) => (
        <Pressable
          key={o}
          onPress={() => onChange(o)}
          hitSlop={{ top: 4, bottom: 4 }}
          accessibilityRole="button"
          accessibilityState={{ selected: value === o }}
          style={({ pressed }) => [styles.segButton, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text
            style={[
              type.footnote,
              {
                color: value === o ? tokens.ink : tokens.ink2,
                fontSize: 14,
                fontWeight: value === o ? '600' : '500',
              },
            ]}
            numberOfLines={1}
          >
            {o}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Grouped-list row: title, optional subtitle, optional right value, chevron
 * when it navigates. Pressed state fills like an Apple list row; the
 * highlight bleeds to the card/container edges (parents pad by 16).
 */
export function RowButton({
  title,
  subtitle,
  right,
  onPress,
  danger,
  separator,
}: {
  title: string;
  subtitle?: string;
  right?: string;
  onPress?: () => void;
  danger?: boolean;
  /** Hairline above the row, inset to the text (grouped-list style). */
  separator?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        styles.rowButton,
        { backgroundColor: pressed && onPress ? tokens.surface2 : 'transparent' },
      ]}
    >
      {separator ? (
        <View style={[styles.rowSeparator, { backgroundColor: tokens.line }]} />
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.callout, { color: danger ? tokens.danger : tokens.ink, fontWeight: '600' }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[type.footnote, { color: tokens.ink2, marginTop: 1 }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? (
        <Text style={[type.callout, tabular, { color: tokens.ink, fontWeight: '600', marginLeft: space.sm }]}>
          {right}
        </Text>
      ) : null}
      {onPress ? (
        <Ionicons name="chevron-forward" size={16} color={tokens.ink3} style={{ marginLeft: 6 }} />
      ) : null}
    </Pressable>
  );
}

/** Selectable pill (account / filter / bucket pickers). 44pt effective target. */
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? tokens.brand : tokens.surface2,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text
        style={[
          type.footnote,
          { color: selected ? tokens.brandInk : tokens.ink2, fontSize: 14, fontWeight: '600' },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export type SmallButtonVariant = 'filled' | 'tinted' | 'neutral' | 'danger' | 'dangerTinted';

/** Compact button (Edit / Save / Copy…), 44pt effective target via hitSlop. */
export function SmallButton({
  label,
  onPress,
  variant = 'tinted',
  disabled,
}: {
  label: string;
  onPress: () => void;
  variant?: SmallButtonVariant;
  disabled?: boolean;
}) {
  const { tokens } = useTheme();
  const palette: Record<SmallButtonVariant, { bg: string; fg: string }> = {
    filled: { bg: tokens.brand, fg: tokens.brandInk },
    tinted: { bg: tokens.brandSoft, fg: tokens.brand },
    neutral: { bg: tokens.surface2, fg: tokens.ink2 },
    danger: { bg: tokens.danger, fg: tokens.onFill },
    dangerTinted: { bg: tokens.dangerSoft, fg: tokens.danger },
  };
  const { bg, fg } = disabled ? { bg: tokens.surface2, fg: tokens.ink3 } : palette[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.smallButton,
        { backgroundColor: bg, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Text style={[type.footnote, { color: fg, fontSize: 14, fontWeight: '600' }]}>{label}</Text>
    </Pressable>
  );
}

/** Plain text button ("+ Add source", Cancel) with a 44pt target. */
export function TextLink({
  label,
  onPress,
  color,
  align = 'left',
  disabled,
}: {
  label: string;
  onPress: () => void;
  color?: string;
  align?: 'left' | 'center';
  disabled?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({
        alignItems: align === 'center' ? 'center' : 'flex-start',
        justifyContent: 'center',
        minHeight: 44,
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Text style={[type.subhead, { color: disabled ? tokens.ink3 : (color ?? tokens.brand), fontWeight: '600' }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Apple-style filled text field: soft fill, no border until focus, 16pt
 * text (also stops iOS Safari auto-zooming on focus). Amount fields pass
 * `amount` for tabular figures.
 */
export function TextField({
  amount,
  style,
  ...rest
}: TextInputProps & { amount?: boolean }) {
  const { tokens } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...rest}
      placeholderTextColor={tokens.ink3}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        rest.onBlur?.(e);
      }}
      style={[
        styles.field,
        amount ? tabular : null,
        {
          backgroundColor: tokens.surface2,
          borderColor: focused ? tokens.brand : 'transparent',
          color: tokens.ink,
        },
        style,
      ]}
    />
  );
}

/** Search field: magnifier, filled pill-ish field, clear button when typed. */
export function SearchField({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
}) {
  const { tokens } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        styles.searchField,
        {
          backgroundColor: tokens.surface2,
          borderColor: focused ? tokens.brand : 'transparent',
        },
      ]}
    >
      <Ionicons name="search" size={18} color={tokens.ink3} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={tokens.ink3}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.searchInput, { color: tokens.ink }]}
        returnKeyType="search"
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={10}
          accessibilityLabel="Clear search"
          accessibilityRole="button"
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
        >
          <Ionicons name="close-circle" size={18} color={tokens.ink3} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function LoadingView({ label = 'Loading…' }: { label?: string }) {
  const { tokens } = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={tokens.brand} />
      <Text style={[type.subhead, { color: tokens.ink2, marginTop: space.md }]}>{label}</Text>
    </View>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  const { tokens } = useTheme();
  return (
    <View style={styles.empty}>
      <Text style={[type.headline, { color: tokens.ink, textAlign: 'center' }]}>{title}</Text>
      {body ? (
        <Text style={[type.subhead, { color: tokens.ink2, marginTop: 6, textAlign: 'center' }]}>{body}</Text>
      ) : null}
    </View>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  const { tokens } = useTheme();
  if (!message) return null;
  return <Text style={[type.footnote, { color: tokens.danger, marginTop: space.sm }]}>{message}</Text>;
}

const styles = StyleSheet.create({
  barTrack: { borderRadius: 99, flexDirection: 'row', overflow: 'hidden', position: 'relative' },
  card: {
    borderRadius: radius.card,
    borderWidth: hairline,
    marginTop: space.xl,
    padding: space.lg,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  cardTitle: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: space.sm,
    minHeight: 28,
  },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: space.xxl },
  chip: {
    alignItems: 'center',
    borderRadius: radius.chip,
    justifyContent: 'center',
    minHeight: 32,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  empty: { alignItems: 'center', paddingVertical: space.xl },
  field: {
    borderRadius: radius.input,
    borderWidth: 1,
    fontSize: 16,
    lineHeight: 21,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 11,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  primaryButton: {
    alignItems: 'center',
    borderRadius: radius.button,
    justifyContent: 'center',
    marginTop: space.lg,
    minHeight: 50,
    paddingHorizontal: space.lg,
    paddingVertical: 14,
  },
  rowButton: {
    alignItems: 'center',
    flexDirection: 'row',
    marginHorizontal: -space.lg,
    minHeight: 44,
    paddingHorizontal: space.lg,
    paddingVertical: 10,
    position: 'relative',
  },
  rowSeparator: {
    height: hairline,
    left: space.lg,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  screenHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: space.md,
    justifyContent: 'space-between',
    paddingTop: space.sm,
  },
  searchField: {
    alignItems: 'center',
    borderRadius: radius.input,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    lineHeight: 21,
    paddingVertical: 11,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  seg: {
    borderRadius: radius.segTrack,
    flexDirection: 'row',
    padding: 3,
    position: 'relative',
  },
  segButton: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 32,
    paddingHorizontal: space.md,
    paddingVertical: 7,
    zIndex: 1,
  },
  segThumb: {
    borderRadius: radius.segThumb,
    bottom: 3,
    left: 3,
    position: 'absolute',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    top: 3,
    elevation: 1,
  },
  smallButton: {
    alignItems: 'center',
    borderRadius: radius.smallButton,
    justifyContent: 'center',
    minHeight: 32,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
});
