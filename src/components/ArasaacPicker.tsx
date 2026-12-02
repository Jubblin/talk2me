import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pictogramUrl, searchPictograms, type Pictogram } from '../lib/arasaac';
import { colors } from '../lib/theme';
import { Button, Field, Muted } from './ui';

type Props = {
  visible: boolean;
  initialQuery: string;
  language: string;
  onPick(p: Pictogram): void;
  onClose(): void;
};

/** Search the ARASAAC pictogram library and pick one picture. */
export function ArasaacPicker({ visible, initialQuery, language, onPick, onClose }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<Pictogram[] | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const { width } = useWindowDimensions();
  const columns = Math.max(3, Math.min(6, Math.floor(Math.min(width, 900) / 130)));
  const size = Math.floor((Math.min(width, 900) - 32 - (columns - 1) * 8) / columns);

  const search = async (term = query) => {
    if (!term.trim()) return;
    setStatus('loading');
    try {
      setResults(await searchPictograms(term, language));
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      onShow={() => {
        setQuery(initialQuery);
        setResults(null);
        if (initialQuery.trim()) void search(initialQuery);
      }}
    >
      <SafeAreaView style={styles.root}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Field
              label="Search pictures"
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => search()}
              returnKeyType="search"
              autoFocus
            />
          </View>
          <Button label="Search" compact variant="primary" onPress={() => search()} />
          <Button label="Close" compact onPress={onClose} />
        </View>
        {status === 'loading' && <ActivityIndicator size="large" style={{ margin: 24 }} />}
        {status === 'error' && (
          <Text style={styles.message}>
            Could not reach ARASAAC. Check the internet connection.
          </Text>
        )}
        {status === 'idle' && results?.length === 0 && (
          <Text style={styles.message}>No pictures found for “{query}”. Try a simpler word.</Text>
        )}
        <FlatList
          key={columns}
          data={results ?? []}
          numColumns={columns}
          keyExtractor={(p) => String(p.id)}
          contentContainerStyle={{ padding: 16, gap: 8 }}
          columnWrapperStyle={{ gap: 8 }}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Use picture: ${item.keyword}`}
              onPress={() => onPick(item)}
              style={({ pressed }) => [styles.cell, { width: size }, pressed && { opacity: 0.6 }]}
            >
              <Image
                source={{ uri: pictogramUrl(item.id) }}
                style={{ width: size - 16, height: size - 16 }}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
              <Text style={styles.keyword} numberOfLines={1}>
                {item.keyword}
              </Text>
            </Pressable>
          )}
        />
        <View style={{ padding: 12 }}>
          <Muted>Pictograms by Sergio Palao, ARASAAC (arasaac.org), CC BY-NC-SA.</Muted>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 16 },
  message: { fontSize: 17, color: colors.muted, textAlign: 'center', padding: 16 },
  cell: {
    alignItems: 'center',
    padding: 8,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  keyword: { fontSize: 14, color: colors.text, marginTop: 4 },
});
