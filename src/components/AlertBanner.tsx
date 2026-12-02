import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSync } from '../sync/SyncProvider';
import { colors, minTarget } from '../lib/theme';

const SHOW_MS = 20_000;

/**
 * On a carer's device, shows what a person just said on their own device.
 * Tap to open the dashboard; ✕ to dismiss. Announced to screen readers.
 */
export function AlertBanner() {
  const { alerts, dismissAlert, mode } = useSync();
  const insets = useSafeAreaInsets();
  const alert = mode === 'care' ? alerts[0] : undefined;

  useEffect(() => {
    if (!alert) return;
    const t = setTimeout(() => dismissAlert(alert.id), SHOW_MS);
    return () => clearTimeout(t);
  }, [alert, dismissAlert]);

  if (!alert) return null;
  const more = alerts.length - 1;
  return (
    <View style={[styles.wrap, { top: insets.top + 8 }]} pointerEvents="box-none">
      <Pressable
        style={styles.banner}
        accessibilityRole="button"
        accessibilityLiveRegion="assertive"
        accessibilityLabel={`${alert.personName} said ${alert.text}. Open dashboard.`}
        onPress={() => {
          dismissAlert(alert.id);
          router.push({ pathname: '/carer/dashboard', params: { person: alert.personId } });
        }}
      >
        <Text style={styles.name} numberOfLines={1}>
          {alert.personName}
          {more > 0 ? `  (+${more} more)` : ''}
        </Text>
        <Text style={styles.text} numberOfLines={2}>
          “{alert.text}”
        </Text>
      </Pressable>
      <Pressable
        style={styles.close}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        onPress={() => dismissAlert(alert.id)}
      >
        <Text style={styles.closeText}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 8,
    right: 8,
    flexDirection: 'row',
    gap: 8,
    maxWidth: 720,
    alignSelf: 'center',
    zIndex: 10,
    elevation: 10,
  },
  banner: {
    flex: 1,
    minHeight: minTarget,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.bar,
    justifyContent: 'center',
  },
  name: { color: '#D0D5DD', fontSize: 15, fontWeight: '700' },
  text: { color: colors.barText, fontSize: 22, fontWeight: '800' },
  close: {
    width: minTarget,
    borderRadius: 14,
    backgroundColor: colors.bar,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { color: colors.barText, fontSize: 22, fontWeight: '800' },
});
