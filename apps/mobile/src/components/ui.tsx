import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Alert } from '../lib/dialog';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { fromBase, toBase, unitsFor, type BaseUnit } from '@mm/core';
import { colors, space, type } from '../lib/theme';
import { useApp } from '../lib/AppContext';
import { relTime } from '../lib/format';

// ───────── layout ─────────

export function Screen({
  children,
  scroll = true,
  footer,
  padded = true,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  footer?: React.ReactNode;
  padded?: boolean;
}) {
  const body = padded ? { padding: space(4), gap: space(3) } : undefined;
  return (
    <SafeAreaView style={s.screen} edges={['bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView contentContainerStyle={[body, { paddingBottom: space(8) }]} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, body]}>{children}</View>
        )}
        {footer ? <View style={s.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export const H1 = ({ children }: { children: React.ReactNode }) => <Text style={type.title}>{children}</Text>;
export const H2 = ({ children, style }: { children: React.ReactNode; style?: object }) => <Text style={[type.h2, { marginTop: space(2) }, style]}>{children}</Text>;
export const Label = ({ children }: { children: React.ReactNode }) => <Text style={type.label}>{children}</Text>;
export const Small = ({ children, color }: { children: React.ReactNode; color?: string }) => <Text style={[type.small, color ? { color } : null]}>{children}</Text>;
export const Body = ({ children, bold, color }: { children: React.ReactNode; bold?: boolean; color?: string }) => (
  <Text style={[type.body, bold && { fontWeight: '700' }, color ? { color } : null]}>{children}</Text>
);

export function Card({ children, onPress, style }: { children: React.ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  if (!onPress) return <View style={[s.card, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.7 }, style]} accessibilityRole="button">
      {children}
    </Pressable>
  );
}

export function RowItem({
  title,
  subtitle,
  right,
  rightSub,
  onPress,
  tone,
}: {
  title: string;
  subtitle?: string | null;
  right?: string | null;
  rightSub?: string | null;
  onPress?: () => void;
  tone?: 'danger' | 'warn' | 'success';
}) {
  const dot = tone ? { danger: colors.danger, warn: colors.warn, success: colors.success }[tone] : null;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.primarySoft }]}>
      {dot ? <View style={[s.dot, { backgroundColor: dot }]} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { fontWeight: '600' }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
      </View>
      {right != null ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={type.number}>{right}</Text>
          {rightSub ? <Text style={type.small}>{rightSub}</Text> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

// ───────── controls ─────────

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  small,
  style,
}: {
  title: string;
  onPress: () => void | Promise<void>;
  variant?: Variant;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const [running, setRunning] = useState(false);
  const v = {
    primary: { bg: colors.primary, fg: '#fff', border: colors.primary },
    success: { bg: colors.success, fg: '#fff', border: colors.success },
    danger: { bg: colors.danger, fg: '#fff', border: colors.danger },
    secondary: { bg: colors.card, fg: colors.primaryDark, border: colors.primary },
    ghost: { bg: 'transparent', fg: colors.primaryDark, border: 'transparent' },
  }[variant];
  const isBusy = busy || running;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || isBusy}
      onPress={async () => {
        setRunning(true);
        try {
          await onPress();
        } finally {
          setRunning(false);
        }
      }}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: v.bg, borderColor: v.border, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {isBusy ? <ActivityIndicator color={v.fg} /> : <Text style={[s.btnText, small && { fontSize: 15 }, { color: v.fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  secure,
  multiline,
  autoFocus,
  maxLength,
}: {
  label?: string;
  value: string;
  onChangeText: (s: string) => void;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  secure?: boolean;
  multiline?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
}) {
  return (
    <View style={{ gap: 4 }}>
      {label ? <Label>{label}</Label> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        keyboardType={keyboardType}
        secureTextEntry={secure}
        multiline={multiline}
        autoFocus={autoFocus}
        maxLength={maxLength}
        style={[s.input, multiline && { minHeight: 80, textAlignVertical: 'top' }]}
      />
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder, right }: { value: string; onChangeText: (s: string) => void; placeholder?: string; right?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder ?? t('common.search')}
        placeholderTextColor={colors.muted}
        style={[s.input, { flex: 1 }]}
        clearButtonMode="while-editing"
        autoCorrect={false}
      />
      {right}
    </View>
  );
}

export function Chip({ label, selected, onPress, tone }: { label: string; selected?: boolean; onPress?: () => void; tone?: 'danger' | 'warn' }) {
  const toneColor = tone === 'danger' ? colors.danger : tone === 'warn' ? colors.warn : colors.primary;
  return (
    <Pressable
      onPress={onPress}
      style={[s.chip, { borderColor: toneColor }, selected && { backgroundColor: toneColor }]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={{ fontSize: 15, fontWeight: '600', color: selected ? '#fff' : toneColor }}>{label}</Text>
    </Pressable>
  );
}

export function Chips({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>{children}</View>;
}

export function Badge({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'success' | 'warn' | 'danger' | 'info' }) {
  const c = {
    muted: [colors.border, colors.text],
    success: [colors.successSoft, colors.success],
    warn: [colors.warnSoft, colors.warn],
    danger: [colors.dangerSoft, colors.danger],
    info: ['#DBEAFE', colors.info],
  }[tone];
  return (
    <View style={{ backgroundColor: c[0], paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start' }}>
      <Text style={{ color: c[1], fontSize: 13, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'danger' }) {
  return (
    <View style={[s.card, { flex: 1, minWidth: 140 }]}>
      <Label>{label}</Label>
      <Text style={[type.number, { fontSize: 22 }, tone === 'success' && { color: colors.success }, tone === 'danger' && { color: colors.danger }]}>{value}</Text>
    </View>
  );
}

export function Empty({ text }: { text?: string }) {
  const { t } = useTranslation();
  return (
    <View style={{ padding: space(8), alignItems: 'center' }}>
      <Text style={type.label}>{text ?? t('common.none')}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ padding: space(8) }}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function ErrorText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return <Text style={{ color: colors.danger, fontSize: 15 }}>{text}</Text>;
}

// ───────── sync status (docs/03-UX-SPEC.md "Global sync chip") ─────────

export function SyncChip() {
  const { syncStatus: st, needsReauth } = useApp();
  const { t } = useTranslation();
  const router = useRouter();
  if (!st) return null;
  let label: string;
  let bg: string;
  let fg = '#fff';
  if (needsReauth) [label, bg] = [t('sync.relogin'), colors.danger];
  else if (st.conflicts + st.rejected > 0) [label, bg] = [t('sync.attention', { count: st.conflicts + st.rejected }), colors.danger];
  else if (st.phase === 'syncing') [label, bg] = [t('sync.syncing'), colors.info];
  else if (st.pending > 0) [label, bg, fg] = [t('sync.pending', { count: st.pending }), colors.warnSoft, colors.warn];
  else if (st.phase === 'error') [label, bg] = [t('sync.failed'), colors.warn];
  else if (st.phase === 'offline') [label, bg, fg] = [`${t('sync.offline')} · ${relTime(st.lastSyncAt)}`, colors.border, colors.text];
  else [label, bg] = [`${t('sync.synced')} · ${relTime(st.lastSyncAt)}`, colors.success];
  return (
    <Pressable onPress={() => router.push('/sync')} style={[s.syncChip, { backgroundColor: bg }]} accessibilityRole="button">
      <Text style={{ color: fg, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** PRD §17.6: warn when stock may be outdated because this phone hasn't synced for a while. */
export function StaleBanner({ hours = 6 }: { hours?: number }) {
  const { syncStatus } = useApp();
  const { t } = useTranslation();
  const last = syncStatus?.lastSyncAt;
  if (last && Date.now() - new Date(last).getTime() < hours * 3600_000) return null;
  return (
    <View style={{ backgroundColor: colors.warnSoft, padding: space(3), borderRadius: 8 }}>
      <Text style={{ color: colors.warn, fontWeight: '600' }}>{t('sync.stale', { time: last ? relTime(last) : t('sync.never') })}</Text>
    </View>
  );
}

// ───────── toast ─────────

const ToastCtx = createContext<(msg: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback(
    (m: string) => {
      setMsg(m);
      Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true }).start(() => setMsg(null)), 2500);
    },
    [opacity],
  );
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg ? (
        <Animated.View pointerEvents="none" style={[s.toast, { opacity }]}>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '600' }}>{msg}</Text>
        </Animated.View>
      ) : null}
    </ToastCtx.Provider>
  );
}

/** Run an action; show a readable alert instead of crashing on validation/permission errors. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    Alert.alert('', e instanceof Error ? e.message : String(e));
    return undefined;
  }
}

/** Like attempt(), but tells you whether it worked (for actions that return nothing). */
export async function ok(fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    Alert.alert('', e instanceof Error ? e.message : String(e));
    return false;
  }
}

// ───────── quantity entry sheet ─────────

export interface QtyResult {
  qtyBase: number;
  unit: string;
  ratePaise?: number;
}

/**
 * Big-number quantity entry with unit toggle and preset chips (UX spec D1).
 * Optionally also asks for a rate (per selected unit).
 */
export function QtySheet({
  visible,
  title,
  baseUnit,
  initialBase,
  askRate,
  initialRatePaise,
  rateUnit,
  maxBase,
  onClose,
  onSubmit,
  extraActions,
}: {
  /** Extra choices shown under the keypad, e.g. "Not available". */
  extraActions?: { label: string; onPress: () => void }[];
  visible: boolean;
  title: string;
  baseUnit: BaseUnit;
  initialBase?: number;
  askRate?: boolean;
  initialRatePaise?: number;
  rateUnit?: string;
  maxBase?: number;
  onClose: () => void;
  onSubmit: (r: QtyResult) => void;
}) {
  const { t } = useTranslation();
  const units = unitsFor(baseUnit);
  const [unit, setUnit] = useState(units[0]);
  const [text, setText] = useState('');
  const [rate, setRate] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const u = initialBase != null && initialBase > 0 && initialBase < 1000 && baseUnit !== 'pcs' ? units[units.length - 1] : units[0];
    setUnit(u);
    setText(initialBase != null ? String(Number(fromBase(initialBase, u, baseUnit).toFixed(3))) : '');
    setRate(initialRatePaise != null ? String(initialRatePaise / 100) : '');
    setErr(null);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const presets = baseUnit === 'g' ? ['250 g', '500 g', '1 kg', '2 kg', '5 kg', '10 kg'] : baseUnit === 'ml' ? ['500 ml', '1 l', '5 l', '15 l'] : ['1 pcs', '5 pcs', '10 pcs', '12 pcs', '24 pcs'];

  const submit = () => {
    const n = Number(text.replace(',', '.'));
    if (!(n > 0)) return setErr(t('common.qty'));
    const qtyBase = toBase(n, unit, baseUnit);
    if (maxBase != null && qtyBase > maxBase) return setErr(`≤ ${fromBase(maxBase, unit, baseUnit)} ${unit}`);
    let ratePaise: number | undefined;
    if (askRate) {
      const r = Number(rate.replace(',', '.'));
      if (!(r >= 0) || rate.trim() === '') return setErr(t('common.rate'));
      ratePaise = Math.round(r * 100);
    }
    onSubmit({ qtyBase, unit, ratePaise });
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet}>
          <Text style={type.h2}>{title}</Text>
          <Chips>
            {units.map((u) => (
              <Chip key={u} label={u === 'l' ? 'L' : u} selected={u === unit} onPress={() => setUnit(u)} />
            ))}
          </Chips>
          <TextInput value={text} onChangeText={setText} keyboardType="decimal-pad" autoFocus style={[s.input, s.bigInput]} placeholder="0" placeholderTextColor={colors.muted} />
          <Chips>
            {presets.map((p) => {
              const [n, u] = p.split(' ');
              return (
                <Chip
                  key={p}
                  label={p.replace(' l', ' L')}
                  onPress={() => {
                    setUnit(u);
                    setText(n);
                  }}
                />
              );
            })}
          </Chips>
          {askRate ? (
            <Field label={`${t('common.rate')} (₹ / ${rateUnit ?? unit})`} value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
          ) : null}
          <ErrorText text={err} />
          {extraActions?.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {extraActions.map((a) => (
                <Button key={a.label} small variant="secondary" title={a.label} onPress={a.onPress} style={{ flexGrow: 1 }} />
              ))}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <Button title={t('common.cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <Button title={t('common.done')} onPress={submit} style={{ flex: 2 }} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Simple bottom-sheet prompt for a line of text (reasons, names). */
export function PromptSheet({
  visible,
  title,
  label,
  onClose,
  onSubmit,
  keyboardType,
}: {
  visible: boolean;
  title: string;
  label?: string;
  onClose: () => void;
  onSubmit: (v: string) => void | Promise<void>;
  keyboardType?: KeyboardTypeOptions;
}) {
  const { t } = useTranslation();
  const [v, setV] = useState('');
  useEffect(() => {
    if (visible) setV('');
  }, [visible]);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet}>
          <Text style={type.h2}>{title}</Text>
          <Field label={label} value={v} onChangeText={setV} autoFocus keyboardType={keyboardType} />
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <Button title={t('common.cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <Button title={t('common.done')} disabled={!v.trim()} onPress={() => onSubmit(v.trim())} style={{ flex: 2 }} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  footer: { padding: space(4), borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card, gap: space(2) },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: space(4), borderWidth: 1, borderColor: colors.border, gap: space(1) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    paddingVertical: space(3),
    paddingHorizontal: space(3),
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderColor: colors.border,
    minHeight: 64,
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
  btn: { minHeight: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(4), borderWidth: 2 },
  btnSmall: { minHeight: 44, paddingHorizontal: space(3) },
  btnText: { fontSize: 18, fontWeight: '700' },
  input: { minHeight: 52, borderWidth: 1.5, borderColor: colors.border, borderRadius: 10, paddingHorizontal: space(3), fontSize: 18, backgroundColor: '#fff', color: colors.text },
  bigInput: { fontSize: 36, fontWeight: '700', textAlign: 'center', minHeight: 72 },
  chip: { borderWidth: 2, borderRadius: 999, paddingHorizontal: space(4), minHeight: 44, justifyContent: 'center' },
  syncChip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, maxWidth: 220, marginRight: 8 },
  toast: { position: 'absolute', bottom: 100, left: 24, right: 24, backgroundColor: '#111827', padding: 16, borderRadius: 12, alignItems: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: colors.card, padding: space(5), gap: space(4), borderTopLeftRadius: 20, borderTopRightRadius: 20 },
});
