# Onitama Trainer

1. Go here: https://bracketdash.github.io/onitama/
2. Play the game as normal: tap a piece, then where to move it. Blue goes first, from the bottom of the board, and the cards are swapped for you. If both of your cards go to that square, tap the one to use. Tap a card first to see only its moves. The piece slides over, then the card it used trades places with the spare. The last move is marked in yellow, where the piece was and where it went. The arrow at the top right switches between normal and fast animations. (If your device is set to reduce motion, the pieces and cards just change places.) Sitting on Red's side? Tap the arrows above the board to turn it around, cards and all.
3. See the best next move: the ringed card moves the ringed piece to the faint one, or takes the other ringed piece. The hint says how the game will go: a forced win (and how soon), or the best try when it's lost.
4. To match a game already in progress, tap Edit board. Tap a square to change it (blue student, blue master, red student, red master, empty), or tap a card and then the one that should be there. Then tap Done. Switch whose turn it is at any time and undo moves (on a phone, with the arrow beside whose turn it is). Each new game deals five new cards.
5. Or play against MinnieMax: the control bar has a row for each player: P1 for Blue (who moves first) and P2 for Red. Choose Low, Mid or High in one row and MinnieMax plays that side by itself, thinking that hard; Manual, the default, is you. The best move always shows on your turns (*Highlight best move*, under the rows, stays on): this is for finding good moves, not a replacement for the real game. Choose an effort in both rows to watch MinnieMax play itself.

## How it works

The rules are the original game's, with its 16 move cards. Five are dealt out: two each and a spare. A move uses one of your cards, which is then swapped for the spare. You win by taking the other master, or by moving your own master onto the other temple. A player whose pieces can't move still has to swap a card. In the real game the spare card's color says who starts; here Blue always does, so tap *Red's turn instead* if Red should. The game is a draw when the same position comes up three times, cards and all.

Each card shows its moves as they'll go on the board, so Red's are turned around. The spare faces whoever is about to pick it up.

The suggestions come from [MinnieMax](https://github.com/bracketdash/minnie-max), which assumes both players play their best. It gets about 1 second to think over a suggestion; when it plays a side, Low, Mid or High gives it about half a second, 1 second or 4.6 seconds. Nothing in Onitama is hidden, so it sees which cards will come round and to whom. Beyond the moves it can see, it judges a board by students, how many moves each side has to choose from, and how close the pieces are to the middle.

## Built with

[MinnieMax](https://bracketdash.github.io/minnie-max/) does the thinking and draws the control bar, and [Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the pieces, the help window and the light / dark / system switch. Playset's utils plugin deals the cards and moves between squares with the arrow keys. All of it loads from jsDelivr, so the folder is just the page, `app.js` (the page's code), `onitama.js` (the rules and scoring) and `styles.css`. Open `index.html` straight from disk, or see it live.

Tests: `npm install`, then `npm test`. `tests/onitama.test.js` checks that the last move is found in random games. It also checks the cards, moves for both sides, swapping cards (with and without a move to make), both ways to win and old saves, checks MinnieMax against a plain search on positions with a forced result, and plays random games. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved.
