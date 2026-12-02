import { Stack } from 'expo-router';
import { colors } from '../../lib/theme';

export default function CarerLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { fontSize: 20, fontWeight: '800' },
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Carer settings' }} />
      <Stack.Screen name="board/[id]" options={{ title: 'Edit board' }} />
      <Stack.Screen name="symbol/[id]" options={{ title: 'Edit picture' }} />
      <Stack.Screen name="activity" options={{ title: 'Activity' }} />
    </Stack>
  );
}
