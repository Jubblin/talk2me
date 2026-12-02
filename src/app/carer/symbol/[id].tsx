import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useActiveUser } from '../../../data/ActiveUserProvider';
import { useStore } from '../../../data/hooks';
import type { Board, BoardSymbol, ImageFit, ImageSource, SymbolAction } from '../../../data/models';
import { normaliseUrl } from '../../../lib/links';
import { confirm, notify } from '../../../lib/confirm';
import { cachePictogram, deleteSavedImage, savePickedImage } from '../../../lib/images';
import { openLink } from '../../../lib/openLink';
import { speak } from '../../../lib/speech';
import { colors, tilePalette } from '../../../lib/theme';
import { ArasaacPicker } from '../../../components/ArasaacPicker';
import { SymbolTile } from '../../../components/SymbolTile';
import { effectiveFit } from '../../../lib/imageFit';
import { Button, Choice, Field, Muted, Screen, Section } from '../../../components/ui';

interface Draft {
  label: string;
  speechText: string;
  imageSource: ImageSource;
  imageRef: string | null;
  imageFit: ImageFit | null;
  action: SymbolAction;
  targetBoardId: string | null;
  targetUrl: string;
  backgroundColor: string | null;
}

const emptyDraft: Draft = {
  label: '',
  speechText: '',
  imageSource: 'none',
  imageRef: null,
  imageFit: null,
  action: 'speak',
  targetBoardId: null,
  targetUrl: '',
  backgroundColor: null,
};

/** A stand-in symbol so the preview is drawn exactly like a board tile. */
const previewSymbol = (d: Draft): BoardSymbol => ({
  id: 'preview',
  boardId: '',
  label: d.label || 'No picture',
  speechText: null,
  imageSource: d.imageRef ? d.imageSource : 'none',
  imageRef: d.imageRef,
  imageFit: d.imageFit,
  action: d.action,
  targetBoardId: null,
  targetUrl: null,
  position: 0,
  backgroundColor: d.backgroundColor,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  dirty: false,
  serverVersion: null,
});

const fromSymbol = (s: BoardSymbol): Draft => ({
  label: s.label,
  speechText: s.speechText ?? '',
  imageSource: s.imageSource,
  imageRef: s.imageRef,
  imageFit: s.imageFit,
  action: s.action,
  targetBoardId: s.targetBoardId,
  targetUrl: s.targetUrl ?? '',
  backgroundColor: s.backgroundColor,
});

/** Create or edit one picture: its image, words, colour, and what pressing it does. */
export default function EditSymbol() {
  const params = useLocalSearchParams<{ id: string; boardId?: string }>();
  const isNew = params.id === 'new';
  const store = useStore();
  const { settings } = useActiveUser();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [boardId, setBoardId] = useState<string | null>(params.boardId ?? null);
  const [boards, setBoards] = useState<Board[]>([]);
  const [loaded, setLoaded] = useState(isNew);
  const [working, setWorking] = useState(false);
  const [picker, setPicker] = useState(false);
  const original = useRef<string | null>(null);

  useEffect(() => {
    (async () => {
      let bid = params.boardId ?? null;
      if (!isNew) {
        const s = await store.getSymbol(params.id);
        if (!s) return;
        setDraft(fromSymbol(s));
        original.current = s.imageRef;
        bid = s.boardId;
        setBoardId(bid);
      }
      const board = bid ? await store.getBoard(bid) : null;
      if (board) setBoards(await store.listBoards(board.ownerUserId));
      setLoaded(true);
    })();
  }, [isNew, params.id, params.boardId, store]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const pick = async (from: 'camera' | 'library') => {
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    };
    if (from === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        notify(
          'Camera',
          'Talk2Me needs camera access to take photos. You can allow it in Settings.',
        );
        return;
      }
    }
    const result =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    setWorking(true);
    try {
      const ref = await savePickedImage(asset.uri, asset.width, asset.height);
      // A photo picked earlier in this edit and now replaced is no longer needed.
      if (draft.imageRef !== original.current) deleteSavedImage(draft.imageRef);
      set({ imageSource: from, imageRef: ref, imageFit: null });
    } catch (e) {
      notify('Picture', `Could not use that picture: ${(e as Error).message}`);
    } finally {
      setWorking(false);
    }
  };

  const otherBoards = boards.filter((b) => b.id !== boardId);
  const url = draft.action === 'open_url' ? normaliseUrl(draft.targetUrl) : null;
  const problems = [
    !draft.label.trim() && 'Add a word or name.',
    draft.action === 'navigate' && !draft.targetBoardId && 'Choose which board to open.',
    draft.action === 'open_url' && !url && 'Enter a web address (https://…) or app link.',
  ].filter(Boolean) as string[];

  const save = async () => {
    if (problems.length || !boardId) return;
    const values = {
      label: draft.label.trim(),
      speechText: draft.speechText.trim() || null,
      imageSource: draft.imageRef ? draft.imageSource : ('none' as const),
      imageRef: draft.imageRef,
      imageFit: draft.imageRef ? draft.imageFit : null,
      action: draft.action,
      targetBoardId: draft.action === 'navigate' ? draft.targetBoardId : null,
      targetUrl: draft.action === 'open_url' ? url : null,
      backgroundColor: draft.backgroundColor,
    };
    if (isNew) await store.addSymbol({ boardId, ...values });
    else await store.updateSymbol(params.id, values);
    if (original.current && original.current !== draft.imageRef) deleteSavedImage(original.current);
    router.back();
  };

  const remove = async () => {
    if (
      !(await confirm(`Delete “${draft.label}”?`, 'This picture will be removed from the board.'))
    )
      return;
    await store.softDelete('symbols', params.id);
    router.back();
  };

  if (!loaded) return <ActivityIndicator size="large" style={{ margin: 32 }} />;

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'Add a picture' : `Edit ${draft.label}` }} />

      <Section title="Picture">
        <View style={styles.previewRow}>
          {working ? (
            <View style={styles.preview}>
              <ActivityIndicator />
            </View>
          ) : (
            <View accessibilityLabel="Preview" accessible>
              <SymbolTile
                symbol={previewSymbol(draft)}
                width={150}
                height={150}
                showLabel={settings.showLabels}
              />
            </View>
          )}
          <View style={styles.pictureButtons}>
            <Button label="Take a photo" compact onPress={() => pick('camera')} />
            <Button label="Choose a photo" compact onPress={() => pick('library')} />
            <Button label="Search symbols" compact onPress={() => setPicker(true)} />
            {!!draft.imageRef && (
              <Button
                label="No picture"
                compact
                onPress={() => set({ imageSource: 'none', imageRef: null, imageFit: null })}
              />
            )}
          </View>
        </View>
        {!!draft.imageRef && (
          <Choice
            label="Fit"
            value={effectiveFit(draft)}
            options={[
              { value: 'cover', label: 'Fill the tile' },
              { value: 'contain', label: 'Show the whole picture' },
            ]}
            onChange={(imageFit) => set({ imageFit })}
          />
        )}
      </Section>

      <Section title="Words">
        <Field
          label="Word on the button"
          value={draft.label}
          onChangeText={(label) => set({ label })}
          placeholder="e.g. Drink"
          maxLength={60}
        />
        <Field
          label="What it says (optional)"
          value={draft.speechText}
          onChangeText={(speechText) => set({ speechText })}
          placeholder={
            draft.label ? `Leave empty to say “${draft.label}”` : 'e.g. I would like a drink'
          }
          maxLength={300}
        />
        <Button
          label="Hear it"
          compact
          disabled={!(draft.speechText.trim() || draft.label.trim())}
          onPress={() => speak(draft.speechText.trim() || draft.label.trim(), settings)}
        />
      </Section>

      <Section title="When pressed">
        <Choice
          label="Action"
          value={draft.action}
          options={[
            { value: 'speak', label: 'Just speak' },
            { value: 'navigate', label: 'Open a board' },
            { value: 'open_url', label: 'Open an app or website' },
          ]}
          onChange={(action) => set({ action })}
        />
        {draft.action === 'navigate' &&
          (otherBoards.length ? (
            <Choice
              label="Board to open"
              value={draft.targetBoardId ?? ''}
              options={otherBoards.map((b) => ({ value: b.id, label: b.name }))}
              onChange={(targetBoardId) => set({ targetBoardId })}
            />
          ) : (
            <Muted>Create another board in Carer settings first.</Muted>
          ))}
        {draft.action === 'open_url' && (
          <>
            <Field
              label="Web address or app link"
              value={draft.targetUrl}
              onChangeText={(targetUrl) => set({ targetUrl })}
              placeholder="https://www.youtube.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <Muted>
              Websites open in the browser. App links (like spotify: or whatsapp://) open that app
              if it is installed.
            </Muted>
            <Button
              label="Test link"
              compact
              disabled={!url}
              onPress={() =>
                url &&
                void openLink(url).then((ok) => ok || notify('Link', 'Could not open that link.'))
              }
            />
          </>
        )}
      </Section>

      <Section title="Colour">
        <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Colour">
          {tilePalette.map((p) => {
            const selected = draft.backgroundColor === p.value;
            return (
              <Pressable
                key={p.name}
                accessibilityRole="radio"
                accessibilityLabel={p.name}
                accessibilityState={{ selected }}
                onPress={() => set({ backgroundColor: p.value })}
                style={[
                  styles.swatch,
                  { backgroundColor: p.value ?? colors.surface },
                  selected && styles.swatchOn,
                ]}
              >
                <Text style={styles.swatchText} numberOfLines={2}>
                  {p.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Section>

      {problems.length > 0 && (
        <Text style={styles.problem} accessibilityLiveRegion="polite">
          {problems.join(' ')}
        </Text>
      )}
      <Button
        label="Save"
        variant="primary"
        onPress={save}
        disabled={problems.length > 0 || working}
      />
      {!isNew && <Button label="Delete this picture" variant="danger" onPress={remove} />}

      <ArasaacPicker
        visible={picker}
        initialQuery={draft.label}
        language={settings.language}
        onClose={() => setPicker(false)}
        onPick={(p) => {
          set({
            imageSource: 'arasaac',
            imageRef: String(p.id),
            imageFit: null,
            label: draft.label || p.keyword,
          });
          void cachePictogram(p.id);
          setPicker(false);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  previewRow: { flexDirection: 'row', gap: 16, flexWrap: 'wrap' },
  preview: {
    width: 150,
    height: 150,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.border,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pictureButtons: { flex: 1, minWidth: 180, gap: 8 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatch: {
    width: 96,
    height: 64,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
    padding: 4,
    justifyContent: 'center',
  },
  swatchOn: { borderColor: colors.primary, borderWidth: 4 },
  swatchText: { fontSize: 12, textAlign: 'center', color: colors.text },
  problem: { fontSize: 16, color: colors.danger, fontWeight: '600' },
});
