import { StyleSheet, Text } from 'react-native';
import { useSync } from '../sync/SyncProvider';
import { colors } from '../lib/theme';
import { ago } from '../lib/time';

/** One line saying whether this device is up to date with the server. */
export function SyncStatus() {
  const { status, lastSyncedAt, lastError } = useSync();
  let text: string;
  let tone: string = colors.muted;
  switch (status) {
    case 'off':
      text = 'Saved on this device only.';
      break;
    case 'signed-out':
      text = 'Not signed in. Saved on this device only.';
      break;
    case 'needs-choice':
      text = 'Signed in. Choose what to do with this device’s people to start syncing.';
      tone = colors.danger;
      break;
    case 'syncing':
      text = 'Syncing…';
      break;
    case 'offline':
      text = 'Offline. Changes are saved here and will sync when back online.';
      tone = colors.danger;
      break;
    default:
      text = lastError
        ? `Last sync had a problem: ${lastError}`
        : lastSyncedAt
          ? `Up to date (synced ${ago(lastSyncedAt)}).`
          : 'Waiting to sync…';
      if (lastError) tone = colors.danger;
  }
  return (
    <Text style={[styles.text, { color: tone }]} accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({ text: { fontSize: 15 } });
