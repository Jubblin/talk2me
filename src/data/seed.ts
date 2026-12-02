import type { Store } from './store';
import type { Pictogram } from '../lib/arasaac';
import { paletteColor } from '../lib/theme';

type Tile = [label: string, colour: string, speech?: string];

const food: Tile[] = [
  ['Water', 'Orange'],
  ['Juice', 'Orange'],
  ['Milk', 'Orange'],
  ['Tea', 'Orange'],
  ['Biscuit', 'Orange'],
  ['Fruit', 'Orange'],
  ['Sandwich', 'Orange'],
  ['Hungry', 'Blue', 'I am hungry'],
  ['Thirsty', 'Blue', 'I am thirsty'],
  ['Finished', 'Pink', 'I have finished'],
];

const feelings: Tile[] = [
  ['Happy', 'Blue', 'I feel happy'],
  ['Sad', 'Blue', 'I feel sad'],
  ['Angry', 'Blue', 'I feel angry'],
  ['Scared', 'Blue', 'I feel scared'],
  ['Tired', 'Blue', 'I feel tired'],
  ['Bored', 'Blue', 'I feel bored'],
  ['Sick', 'Blue', 'I feel sick'],
  ['Okay', 'Blue', 'I feel okay'],
];

const home: Tile[] = [
  ['Yes', 'Pink'],
  ['No', 'Pink'],
  ['Help', 'Red', 'I need help'],
  ['Stop', 'Red'],
  ['More', 'Pink', 'More please'],
  ['Toilet', 'Orange', 'I need the toilet'],
  ['Pain', 'Red', 'I am in pain'],
  ['Drink', 'Green', 'I want a drink'],
];

async function addTiles(store: Store, boardId: string, tiles: Tile[]) {
  for (const [label, colour, speech] of tiles) {
    await store.addSymbol({
      boardId,
      label,
      speechText: speech ?? null,
      backgroundColor: paletteColor(colour),
    });
  }
}

/**
 * First run: create a communicator with a small starter vocabulary (Home,
 * Food and drink, Feelings) so the device is useful straight away. Does
 * nothing if any user already exists. Returns the new board ids.
 */
export async function ensureStarterContent(store: Store): Promise<string[]> {
  if ((await store.listUsers()).length > 0) return [];
  const user = await store.createUser({ displayName: 'Me', role: 'communicator' });
  const homeBoard = await store.createBoard({ ownerUserId: user.id, name: 'Home', sortOrder: 0 });
  const foodBoard = await store.createBoard({
    ownerUserId: user.id,
    name: 'Food and drink',
    sortOrder: 1,
  });
  const feelBoard = await store.createBoard({
    ownerUserId: user.id,
    name: 'Feelings',
    sortOrder: 2,
  });

  await addTiles(store, homeBoard.id, home);
  await store.addSymbol({
    boardId: homeBoard.id,
    label: 'Food and drink',
    action: 'navigate',
    targetBoardId: foodBoard.id,
    backgroundColor: paletteColor('Purple'),
  });
  await store.addSymbol({
    boardId: homeBoard.id,
    label: 'Feelings',
    action: 'navigate',
    targetBoardId: feelBoard.id,
    backgroundColor: paletteColor('Purple'),
  });
  await addTiles(store, foodBoard.id, food);
  await addTiles(store, feelBoard.id, feelings);

  await store.setHomeBoard(user.id, homeBoard.id);
  await store.setActiveUser(user.id);
  return [homeBoard.id, foodBoard.id, feelBoard.id];
}

/**
 * Give every picture-less symbol on the boards the best-matching ARASAAC
 * pictogram for its label. Best effort: offline or unmatched symbols are left
 * as they are. Returns how many symbols got a picture.
 */
export async function fillMissingPictures(
  store: Store,
  boardIds: string[],
  lookup: (label: string) => Promise<Pictogram | null>,
  onPicture?: (id: number) => void,
): Promise<number> {
  let filled = 0;
  for (const boardId of boardIds) {
    for (const s of await store.listSymbols(boardId)) {
      if (s.imageSource !== 'none') continue;
      const hit = await lookup(s.label);
      if (!hit) continue;
      await store.updateSymbol(s.id, { imageSource: 'arasaac', imageRef: String(hit.id) });
      onPicture?.(hit.id);
      filled++;
    }
  }
  return filled;
}
