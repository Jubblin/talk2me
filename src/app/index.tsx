import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useStoreState } from '../data/StoreProvider';

/** Placeholder home screen: confirms the local store is ready. Boards arrive in the MVP. */
export default function Home() {
  const state = useStoreState();
  return (
    <View style={styles.container} accessibilityRole="summary">
      <Text style={styles.title} accessibilityRole="header">
        Talk2Me
      </Text>
      {state.status === 'loading' && <ActivityIndicator accessibilityLabel="Loading" />}
      {state.status === 'ready' && <Text style={styles.body}>Ready. Boards are coming next.</Text>}
      {state.status === 'error' && (
        <Text style={styles.error}>Could not open local storage: {state.error.message}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 32, fontWeight: '700' },
  body: { fontSize: 18 },
  error: { fontSize: 16, color: '#B42318', textAlign: 'center' },
});
