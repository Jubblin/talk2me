import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useActiveUser } from '../data/ActiveUserProvider';
import { useSync } from '../sync/SyncProvider';

/**
 * A carer's device opens on the dashboard. A talking device opens the active
 * communicator's home board, or the carer area if there is none yet.
 */
export default function Index() {
  const { user, loading } = useActiveUser();
  const { mode, modeReady } = useSync();
  if (modeReady && mode === 'care') return <Redirect href="/carer/dashboard" />;
  if (loading || !modeReady) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" accessibilityLabel="Loading" />
      </View>
    );
  }
  if (user?.homeBoardId) {
    return <Redirect href={{ pathname: '/board/[id]', params: { id: user.homeBoardId } }} />;
  }
  return <Redirect href="/carer" />;
}
