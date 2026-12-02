import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StoreProvider, useStoreState } from '../data/StoreProvider';
import { ActiveUserProvider } from '../data/ActiveUserProvider';
import { SyncProvider } from '../sync/SyncProvider';
import { AlertBanner } from '../components/AlertBanner';
import { colors } from '../lib/theme';

/** Hold the app on a splash until the local database is open. */
function StoreGate({ children }: { children: ReactNode }) {
  const state = useStoreState();
  if (state.status === 'ready')
    return (
      <ActiveUserProvider>
        <SyncProvider>
          {children}
          <AlertBanner />
        </SyncProvider>
      </ActiveUserProvider>
    );
  return (
    <View style={styles.center}>
      {state.status === 'loading' ? (
        <ActivityIndicator size="large" accessibilityLabel="Loading" />
      ) : (
        <Text style={styles.error} accessibilityRole="alert">
          Talk2Me could not open its storage on this device: {state.error.message}
        </Text>
      )}
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <StatusBar style="dark" />
        <StoreGate>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.bg },
              animation: 'none',
            }}
          />
        </StoreGate>
      </StoreProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: colors.bg,
  },
  error: { fontSize: 18, color: colors.danger, textAlign: 'center' },
});
