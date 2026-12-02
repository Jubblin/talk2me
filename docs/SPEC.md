# Talk2Me product spec: screens and flows

This spec shows every screen that is on `main` today and the journeys through them. It is the reference for design reviews, testing and store submissions. Update it whenever a screen changes (see [Updating the screenshots](#updating-the-screenshots)).

**Status (2 December 2026)**

| Area                                                                     | State                                                                                |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Tap-to-speak boards, carer area, carer editor, activity                  | On `main` (MVP), documented below                                                    |
| Accounts, sync with Supabase, alerts to carers' devices, carer dashboard | In progress (step 3). Placeholders in [Step 3 screens](#step-3-screens-placeholders) |

Related: [README](../README.md) for the stack and data model, [RISKS.md](RISKS.md) for release blockers.

## Contents

1. [Who uses Talk2Me](#who-uses-talk2me)
2. [Screen map](#screen-map)
3. [Communicator screens](#communicator-screens)
4. [Carer screens](#carer-screens)
5. [User flows](#user-flows)
6. [What every press records](#what-every-press-records)
7. [Step 3 screens (placeholders)](#step-3-screens-placeholders)
8. [Updating the screenshots](#updating-the-screenshots)

## About the screenshots

- Captured from the web (PWA) build in Chromium at an iPhone-sized viewport (390 × 844 points, 2× scale). iOS and Android use the same layouts.
- Long carer screens are shown full length in one image. On a phone they scroll.
- **The symbols in these screenshots are stand-ins, not ARASAAC pictograms.** The ARASAAC service could not be reached from the build environment, so its search and images were replaced with a mock that draws a letter in a circle marked "mock symbol". In the real app these tiles show ARASAAC pictures. Keeping licensed pictograms out of the repo also avoids any question under risk R1.
- The two photos (a mug and a TV) are generated test images.

## Who uses Talk2Me

| Role             | What they do                                                                                                               | Where                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| **Communicator** | Taps pictures to speak, moves between boards, opens third-party apps and sites.                                            | Board screen                  |
| **Carer**        | Sets up people and boards, adds and edits pictures, tunes speech and touch, reviews activity. Can care for several people. | Carer area (press and hold ⚙) |

## Screen map

Every route lives in `src/app/` (Expo Router). The communicator never sees the carer area unless someone presses and holds ⚙ for 1.5 seconds.

```mermaid
flowchart LR
  start(["App opens<br/>/"]) -->|has home board| board["Board<br/>/board/[id]"]
  start -->|no home board| carer
  board -->|folder tile| board
  board -->|link tile| ext[["Other app or website"]]
  board -->|"press and hold ⚙ 1.5 s"| carer["Carer settings<br/>/carer"]
  carer -->|Back to talking| board
  carer -->|tap a board| editBoard["Edit board<br/>/carer/board/[id]"]
  carer -->|See activity| activity["Activity<br/>/carer/activity"]
  editBoard -->|Add a picture| editSymbol["Add or edit picture<br/>/carer/symbol/[id]"]
  editBoard -->|tap a picture| editSymbol
  editBoard -->|Try this board| board
  editSymbol -->|Search symbols| picker["ARASAAC picker<br/>(modal)"]
  editSymbol -->|Take a photo| camera[["Device camera"]]
  editSymbol -->|Choose a photo| library[["Photo library"]]
```

| Screen                  | Route                                  | Source file                         |
| ----------------------- | -------------------------------------- | ----------------------------------- |
| Start (redirect)        | `/`                                    | `src/app/index.tsx`                 |
| Board                   | `/board/[id]`                          | `src/app/board/[id].tsx`            |
| Carer settings          | `/carer`                               | `src/app/carer/index.tsx`           |
| Edit board              | `/carer/board/[id]`                    | `src/app/carer/board/[id].tsx`      |
| Add or edit picture     | `/carer/symbol/[id]` (`id=new` to add) | `src/app/carer/symbol/[id].tsx`     |
| ARASAAC picker          | modal over Add or edit picture         | `src/components/ArasaacPicker.tsx`  |
| Activity                | `/carer/activity`                      | `src/app/carer/activity.tsx`        |
| Loading / storage error | shown before any route                 | `src/app/_layout.tsx` (`StoreGate`) |

## Communicator screens

### Board

The communicator's whole world: a grid of picture tiles. Tapping a tile speaks it at once (device text-to-speech, works offline), opens another board, or opens an app or website.

<table>
<tr>
<td align="center"><img src="screens/board-home.png" width="250" alt="Home board with 8 tiles and two folder tiles"><br><b>Home board</b></td>
<td align="center"><img src="screens/board-home-spoken.png" width="250" alt="Home board after tapping Drink, bar shows I want a drink"><br><b>After a tap</b></td>
<td align="center"><img src="screens/board-food.png" width="250" alt="Food and drink board after tapping Water"><br><b>Folder opened</b></td>
</tr>
</table>

| Part         | Behaviour                                                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar      | **Home** (⌂) goes back to the person's home board. **Back** (←) goes to the previous board. Both dim when they would do nothing. The board name is in the middle.               |
| ⚙            | A single tap shows a hint ("Carers: press and hold ⚙ to edit"). Press and hold for 1.5 seconds to open the carer area.                                                          |
| Spoken bar   | Shows the last thing said. Tap it (🔊) to say it again.                                                                                                                         |
| Speak tile   | Plain tile. Speaks its "what it says" text, or the word if that is empty.                                                                                                       |
| Folder tile  | Purple border and ▸. Speaks its word and opens another board.                                                                                                                   |
| Link tile    | ↗ in the corner. Speaks its word, then opens an app link (`spotify:`, `whatsapp://`) or a website. On the web it opens a new tab so the board stays open.                       |
| Grid         | Set per board: pictures per row (1 to 12), rows on one screen (or scroll) and space between tiles. See [Grid sizes](#grid-sizes). Repeat taps inside the tap delay are ignored. |
| Photo tile   | A photo fills the tile edge to edge, with its word on a white band along the bottom and the tile colour as a frame. A carer can switch a photo to show whole instead.           |
| Tile colours | Fitzgerald key: yellow people, green actions, blue describing, orange things, pink social, purple folders, red stop or urgent.                                                  |

**Other states**

<table>
<tr>
<td align="center"><img src="screens/board-feelings.png" width="250" alt="Feelings board"><br><b>Another board (Feelings)</b></td>
<td align="center"><img src="screens/board-carer-hint.png" width="250" alt="Hint bar saying Carers: press and hold the gear to edit"><br><b>⚙ tapped once</b></td>
<td align="center"><img src="screens/board-first-run-offline.png" width="250" alt="Home board with word-only tiles"><br><b>First run offline</b></td>
</tr>
<tr>
<td align="center"><img src="screens/board-home-edited.png" width="250" alt="Home board with new Cup, My mug and YouTube tiles"><br><b>After carer edits</b></td>
<td align="center"><img src="screens/board-empty.png" width="250" alt="Empty board message"><br><b>Empty board</b></td>
<td></td>
</tr>
</table>

- **First run offline:** the starter boards are created with word-only tiles. Pictures are added in the background the next time ARASAAC can be reached, or a carer can press "Find ARASAAC pictures" on the board.
- **After carer edits:** a symbol picked from ARASAAC (Cup), a library photo (My mug) and a camera photo set to open a website (YouTube, with ↗). The photos fill their tiles.
- **Empty board:** "This board is empty. A carer can add pictures from ⚙." A deleted board shows "This board was removed. Press Home to go back."

### Grid sizes

Each board has its own grid, so a person can have a simple 2 × 2 choice board and a dense word board side by side.

<table>
<tr>
<td align="center"><img src="screens/board-grid-extra-large.png" width="250" alt="Home board as a 2 by 2 grid of very large tiles"><br><b>Extra large (2 × 2)</b></td>
<td align="center"><img src="screens/board-grid-small.png" width="250" alt="Home board as a 6 by 5 grid"><br><b>Small (6 × 5)</b></td>
<td align="center"><img src="screens/board-grid-small-narrow-phone.png" width="250" alt="The 6 by 5 board on a 320 point wide phone, showing 5 columns"><br><b>Small on a 320 pt phone</b></td>
</tr>
</table>

- **Rows on one screen:** with a number set, tiles stretch (they need not be square) so that many rows fill the screen below the spoken bar. More pictures scroll a whole row at a time. With **Any (scroll)**, tiles are square and fill the width, as before.
- **Space between pictures:** small (4 pt), medium (8 pt) or large (16 pt). Wide gaps reduce presses on the wrong tile for people with limited hand control.
- **Never too small to press:** if a screen is too small for the carer's choice, Talk2Me draws fewer columns or rows so that every tile stays at least 56 points. The 6 × 5 board above shows 5 columns on a 320 point wide phone. The carer's choice is kept and used in full on larger screens.
- **Words fit:** the word under a picture grows with the tile but is shrunk (to no less than 10 pt) so its longest word is not split across lines.

### Start and loading

`/` sends the active person to their home board. If there is no person with a home board yet, it opens the carer area. While the local database opens, a spinner is shown. If storage cannot be opened (for example, a browser without cross-origin isolation), the app shows "Talk2Me could not open its storage on this device" with the reason. These are not pictured because they last a moment or need a broken host.

## Carer screens

All carer screens have a header with a back arrow. Every control has a screen reader label.

### Carer settings

<table>
<tr>
<td align="center" valign="top"><img src="screens/carer-settings.png" width="250" alt="Carer settings, full length"><br><b>Carer settings</b></td>
<td align="center" valign="top"><img src="screens/carer-settings-add-person.png" width="250" alt="Carer settings with a second person, Sam"><br><b>A second person added</b></td>
</tr>
</table>

| Section                  | What it does                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Back to talking          | Returns to the active person's home board.                                                                               |
| Who is using this device | Switch the active person, rename them, or add a person. A new person gets an empty Home board and becomes active.        |
| Boards                   | The active person's boards. Tap one to edit it. "Make home" sets the board the app opens on. Create a new board by name. |
| Speech                   | Speed (slow, normal, fast), voice (when the device lists voices for the language) and Test voice.                        |
| Touch                    | Words under pictures on or off. Ignore repeat taps for off, short (0.4 s), 1 second or 2 seconds.                        |
| See activity             | Opens Activity.                                                                                                          |
| About                    | ARASAAC attribution (required by its licence, see R1).                                                                   |

Settings are saved per person as soon as they change.

### Edit board

<table>
<tr>
<td align="center" valign="top"><img src="screens/carer-edit-board.png" width="250" alt="Edit Home board"><br><b>Starter Home board</b></td>
<td align="center" valign="top"><img src="screens/carer-edit-board-after.png" width="250" alt="Edit Home board with three new pictures"><br><b>After adding pictures</b></td>
<td align="center" valign="top"><img src="screens/carer-edit-board-new.png" width="250" alt="Edit a new empty School board"><br><b>New empty board</b></td>
</tr>
<tr>
<td align="center" valign="top"><img src="screens/carer-edit-board-grid.png" width="250" alt="Edit Home board with the Extra large grid preset chosen"><br><b>Extra large grid chosen</b></td>
<td></td>
<td></td>
</tr>
</table>

- **Board:** rename.
- **Grid size:** four quick sizes, each with a small drawing of the layout: **Extra large** (2 × 2, wide gaps, for limited hand control), **Large** (3 × 3, wide gaps), **Medium** (4 across, scrolls; the default) and **Small** (6 × 5 on one screen, small gaps). Below them, a larger drawing of the current layout, a line describing it, and a note when a small phone would show fewer columns or rows. Then fine control: **Pictures per row** (1 to 8, 10 or 12), **Rows on one screen** (Any (scroll), 1 to 6 or 8) and **Space between pictures** (Small, Medium, Large). Changes save straight away.
- **Try this board** opens it as the communicator sees it.
- **Pictures:** **Add a picture**, then one row per picture with a thumbnail, the word and what it does ("Says: …", "Opens board: …", "Opens: …"). Tap a row to edit it. ↑ and ↓ reorder.
- **Find ARASAAC pictures for N word-only tiles** appears only when some tiles have no picture. It fills them with the best match and reports how many it found.
- **Delete this board** asks for confirmation. Folder tiles on other boards that pointed to it then just speak.

### Add or edit picture

<table>
<tr>
<td align="center" valign="top"><img src="screens/carer-add-picture.png" width="250" alt="Empty Add a picture form with validation message"><br><b>New, nothing filled in</b></td>
<td align="center" valign="top"><img src="screens/carer-add-picture-arasaac.png" width="250" alt="Add a picture with a symbol from the picker"><br><b>Symbol from ARASAAC</b></td>
<td align="center" valign="top"><img src="screens/carer-add-picture-photo.png" width="250" alt="Add a picture with a library photo, orange"><br><b>Photo from the library</b></td>
</tr>
<tr>
<td align="center" valign="top"><img src="screens/carer-add-picture-link.png" width="250" alt="Camera photo set to open a website"><br><b>Camera photo, opens a website</b></td>
<td align="center" valign="top"><img src="screens/carer-edit-picture-folder.png" width="250" alt="Edit the Food and drink folder tile"><br><b>Editing a folder tile</b></td>
<td></td>
</tr>
</table>

| Section      | What it does                                                                                                                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Picture      | A preview drawn exactly like the board tile, then **Take a photo**, **Choose a photo**, **Search symbols** (ARASAAC picker) and **No picture**. On iOS and Android the carer can crop a photo square; on the web it is centred. Photos are shrunk to 512 px (384 px on the web). |
| Fit          | Shown when there is a picture. **Fill the tile** (crops the edges, the default for photos) or **Show the whole picture** (the default for symbols).                                                                                                                              |
| Words        | **Word on the button** (required, up to 60 characters). **What it says** (optional, up to 300). **Hear it** plays it with the person's voice settings.                                                                                                                           |
| When pressed | **Just speak**, **Open a board** (choose one of the person's other boards) or **Open an app or website** (with **Test link**). `youtube.com` is saved as `https://youtube.com`.                                                                                                  |
| Colour       | The eight Fitzgerald key colours.                                                                                                                                                                                                                                                |
| Save         | Disabled until the form is valid. Missing items are listed in red above it: "Add a word or name.", "Choose which board to open.", "Enter a web address (https://…) or app link."                                                                                                 |
| Delete       | Only when editing. Asks for confirmation.                                                                                                                                                                                                                                        |

On iOS and Android, **Take a photo** asks for camera permission first. If it is refused, the carer is told to allow it in Settings. On the web, the browser's camera capture or file picker opens.

### ARASAAC picker

<table>
<tr>
<td align="center" valign="top"><img src="screens/carer-arasaac-picker.png" width="250" alt="ARASAAC picker with six results for cup"><br><b>Results</b></td>
<td align="center" valign="top"><img src="screens/carer-arasaac-picker-offline.png" width="250" alt="ARASAAC picker showing could not reach ARASAAC"><br><b>Offline</b></td>
</tr>
</table>

A full-screen modal. It opens already searching for the word typed on the picture, shows up to 60 results in a grid (3 to 6 per row by screen width), and closes when a result is tapped. Picking a result fills the word if it was empty. On iOS and Android the pictogram is downloaded so the board works offline. Other states: "No pictures found for …. Try a simpler word." and "Could not reach ARASAAC. Check the internet connection." Attribution is shown at the bottom.

### Activity

<img src="screens/carer-activity.png" width="250" alt="Activity screen with most used and latest presses">

**Most used** lists the active person's top 15 things said today, in the last 7 days or in the last 30 days, with counts. **Latest** lists their last 50 presses with the time. A note says sharing with carers' devices comes in the next release (step 3).

## User flows

### F1. Tap to speak and move between boards

```mermaid
flowchart TD
  A([Communicator taps a tile]) --> B{Inside the tap delay<br/>since the last tap?}
  B -- yes --> X([Ignored])
  B -- no --> C[Show the words in the spoken bar]
  C --> S[Speak the text straight away]
  S -.background.-> L[(Log the press on the device:<br/>who, what, when, which device)]
  S --> D{Tile action}
  D -- speak --> E([Done])
  D -- navigate --> G[Open the target board]
  D -- open_url --> H[Open the app or website<br/>new tab on the web]
  G --> I{Next}
  I -- Home --> J[Back to the home board]
  I -- Back --> K[Previous board]
  I -- another tile --> A
  C -. tap the spoken bar .-> R[Say it again]
```

Every tile speaks first (a folder or link tile says its word), then acts. Logging runs in the background and never delays or breaks speech (`src/data/press.ts`). Board history is a normal stack, and Home pops back to the home board rather than piling up screens.

### F2. Open the carer area safely

```mermaid
sequenceDiagram
  actor P as Person at the device
  participant B as Board
  participant C as Carer settings
  P->>B: Tap ⚙
  B-->>P: Hint "Carers: press and hold ⚙ to edit" (2.5 s)
  P->>B: Press and hold ⚙ for 1.5 s
  B->>C: Open /carer
  C-->>P: Carer settings
  P->>C: Back to talking
  C->>B: Return to the home board
```

The hold stops a communicator from opening the carer area by accident. There is no PIN yet; carer sign-in is part of step 3.

### F3. Carer edits a board

```mermaid
flowchart TD
  S([Carer settings]) --> P{Which person?}
  P -->|switch or add a person| S
  P --> BL[Boards list]
  BL -->|Create a board| NB[New board, opens in Edit board]
  BL -->|tap a board| EB[Edit board]
  NB --> EB
  EB --> R[Rename / pictures per row]
  EB --> O[Reorder with ↑ ↓]
  EB --> F[Find ARASAAC pictures<br/>for word-only tiles]
  EB --> AP[Add a picture → F4]
  EB --> EP[Tap a picture → edit it → F4]
  EB --> T[Try this board]
  T --> BV[Board as the communicator sees it] -->|Back| EB
  EB --> D{Delete this board?}
  D -- Cancel --> EB
  D -- Delete --> S
  BL -->|Make home| H[Board the app opens on]
```

### F4. Carer adds a picture from the camera, the photo library or ARASAAC

```mermaid
flowchart TD
  A([Edit board: Add a picture]) --> PIC{Picture source}
  PIC -->|Take a photo| CP{Camera permission?}
  CP -- refused --> CPN[Message: allow camera in Settings] --> PIC
  CP -- allowed --> CAM[Device camera, crop square]
  PIC -->|Choose a photo| LIB[Photo library, crop square]
  CAM & LIB --> RS[Shrink to 512 px and store on the device<br/>web: 384 px JPEG kept in the database]
  PIC -->|Search symbols| AS[ARASAAC picker<br/>searches the word already typed]
  AS -- offline --> AE[Could not reach ARASAAC] --> PIC
  AS -- no match --> AN[Try a simpler word] --> AS
  AS -- tap a result --> AR[Use pictogram<br/>fill the word if empty<br/>download for offline on iOS and Android]
  PIC -->|No picture| NP[Word-only tile]
  RS & AR & NP --> W[Words: word on the button, what it says, Hear it]
  W --> ACT{When pressed}
  ACT -->|Just speak| COL
  ACT -->|Open a board| CB[Choose a board] --> COL
  ACT -->|Open an app or website| URL[Enter link, Test link] --> COL
  COL[Choose a colour] --> V{Valid?}
  V -- no --> MSG[Show what is missing, Save disabled] --> W
  V -- yes --> SV[Save] --> EB([Back to Edit board, new row at the end])
```

```mermaid
sequenceDiagram
  actor C as Carer
  participant E as Add a picture
  participant P as ARASAAC picker
  participant A as ARASAAC API
  participant S as Local store
  C->>E: Type "Cup", press Search symbols
  E->>P: Open with "Cup"
  P->>A: GET /pictograms/en/search/cup
  A-->>P: Up to 60 pictograms
  C->>P: Tap a result
  P-->>E: Pictogram id and keyword
  E->>A: Download pictogram (iOS and Android only)
  C->>E: Save
  E->>S: addSymbol(imageSource = arasaac, imageRef = id)
  S-->>E: Saved, marked dirty for sync
```

### F5. First run

```mermaid
flowchart TD
  O([First launch]) --> DB[Open local SQLite and run migrations]
  DB -- fails --> ERR[Storage error message]
  DB --> U{Any people yet?}
  U -- yes --> HB
  U -- no --> SEED["Create person 'Me' with Home,<br/>Food and drink, and Feelings boards"]
  SEED --> HB[Open the home board]
  SEED -.background.-> FILL[Look up an ARASAAC picture for each word]
  FILL -- online --> PICS[Tiles get pictures]
  FILL -- offline --> WORDS[Tiles stay word-only<br/>carer can retry from Edit board]
```

### F6. Several people on one device

```mermaid
flowchart LR
  S([Carer settings]) --> ADD[Add a person: name]
  ADD --> NEW[New person with an empty Home board<br/>becomes the active person]
  S --> SW[Switch person]
  NEW & SW --> ACT[Boards, speech and touch settings<br/>and Activity now show this person]
  ACT --> BT[Back to talking opens their home board]
```

Each person has their own boards, settings and press history. The same carer can look after several people on one device today. Looking after people across several devices comes with step 3.

## What every press records

Every tap is written to the `tap_events` table on the device before anything else, so nothing is lost offline. This is the raw data for carer alerts and analytics.

| Field                   | Meaning                                   |
| ----------------------- | ----------------------------------------- |
| `user_id`               | The communicator who pressed it           |
| `symbol_id`, `board_id` | Which tile on which board                 |
| `spoken_text`           | What was said                             |
| `action`                | `speak`, `navigate` or `open_url`         |
| `occurred_at`           | When, on the device clock                 |
| `device_id`             | Which device                              |
| `synced_at`             | Empty until pushed to the server (step 3) |

See `src/db/schema.ts` for the exact columns.

## Step 3 screens (placeholders)

Step 3 (Supabase sync, accounts, alerts and the carer dashboard) is being built in parallel. These sections hold its place in the spec. Each one needs real screenshots and a confirmed flow before step 3 is signed off. The flow below is a draft and will change.

| Screen                    | Purpose                                                              | Screenshot |
| ------------------------- | -------------------------------------------------------------------- | ---------- |
| Sign in / create account  | Carer accounts so a carer's devices and people follow them.          | _To come_  |
| Link a device or person   | Pair a communicator's device with a carer account.                   | _To come_  |
| Carer dashboard           | One carer, many people: who is active, recent presses, alerts.       | _To come_  |
| Alert on a carer's device | A press (or chosen tiles, such as Help or Pain) reaches carers live. | _To come_  |
| Sync status               | Shows when boards and presses were last synced, and any conflicts.   | _To come_  |
| Analytics                 | Usage over time across devices, building on Activity.                | _To come_  |

### Draft flow: a press reaches the carers (to be confirmed)

```mermaid
sequenceDiagram
  actor U as Communicator
  participant D as Communicator's device
  participant L as Local store
  participant B as Backend (step 3)
  participant C as Carer devices
  U->>D: Tap "Help"
  D->>D: Speak "I need help"
  D->>L: Log tap_event (unsynced)
  L-->>B: Push unsynced taps when online
  B-->>C: Alert carers linked to this person
  Note over L,B: Already on main: unsyncedTaps() / markTapsSynced().<br/>Backend, push and alert rules are step 3.
```

## Updating the screenshots

The screenshots are captured by a script that drives the web build through every screen above. It needs Playwright and a Chromium browser.

```bash
npx expo export --platform web --output-dir /tmp/talk2me-web
node scripts/screenshots/server.js /tmp/talk2me-web 8081 &   # sends the COEP/COOP headers expo-sqlite needs
node scripts/screenshots/capture.js docs/screens http://localhost:8081
```

`scripts/screenshots/mock.js` stands in for the ARASAAC API so the run does not depend on the network. `mug.jpg` and `tv.jpg` are the photos it "takes". When a screen changes, update the capture script and this spec in the same pull request.
