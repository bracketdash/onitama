const O = window.Onitama;
const STORAGE_KEY = "onitama";
const NEXT_PIECE = { ".": "b", b: "B", B: "r", r: "R", R: "." };
const COLOR_CLASS = { b: "ps-dot--blue", r: "ps-dot--red" };
const PIECE_NAME = { b: "blue student", B: "blue master", r: "red student", R: "red master" };
const CROWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.5 8.5l4.6 3.6L12 5.5l3.9 6.6 4.6-3.6-1.7 9.5H5.2z"/></svg>';
const SPARE = 4; // the spare card's place in a state's cards; blue's are 0 and 1, red's 2 and 3

const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const hintEl = document.getElementById("hint");
const turnEl = document.getElementById("switch-turn");
const editEl = document.getElementById("edit");
const pickerEl = document.getElementById("picker");
const tableEl = document.querySelector(".table");

let scores = null;   // every move with its score, best first, for the position shown
let editing = null;  // { b, c, player, slot, top, length } while the board is being edited
let picked = -1;     // the square of the piece being moved
let card = -1;       // the card being used, if one was picked
let aimed = -1;      // a square both cards reach, waiting for one of them to be picked
let cells = [];

/* ---------- the position ---------- */

const current = (minnie) => {
  const { state, player } = minnie.getState();
  return { state, player: player === 2 ? 2 : 1 };
};

/** What the board shows: the game, or the board being edited. */
const shown = (minnie) => (editing ? { state: { b: editing.b, c: editing.c, w: "" }, player: editing.player } : current(minnie));

/** Can the edited board be kept? A finished game may have a master missing, so leaving it as it was is fine. */
const canKeep = (minnie) => O.isBoard(editing.b) || editing.b === current(minnie).state.b;

/* ---------- the keyboard's place ---------- */

// A square can't hold the keyboard's focus while it's disabled (once played, or on MinnieMax's
// turn), so the last one used with the keyboard is remembered, and gets the focus back.
let keyboardAt = null;
boardEl.addEventListener("keydown", (e) => { keyboardAt = e.target; });
document.addEventListener("focusin", (e) => { if (keyboardAt) keyboardAt = boardEl.contains(e.target) ? e.target : null; });
document.addEventListener("pointerdown", () => { keyboardAt = null; });

/** If the focus was lost from the board, give it to the nearest square that can take it. */
function keepKeyboardPlace(els, cols) {
  const at = els.indexOf(keyboardAt);
  const now = document.activeElement;
  if (at < 0 || (now && now !== document.body && !now.disabled)) return;
  const far = (i) => Math.hypot(Math.floor(i / cols) - Math.floor(at / cols), (i % cols) - (at % cols));
  let to = -1;
  els.forEach((el, i) => { if (!el.disabled && el.tabIndex >= 0 && (to < 0 || far(i) < far(to))) to = i; });
  if (to >= 0) els[to].focus({ preventScroll: true });
}

/* ---------- drawing ---------- */

function buildBoard() {
  cells = Array.from({ length: O.SIZE }, (_, i) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "ps-plain square" + (i === O.TEMPLE.r ? " temple" : i === O.TEMPLE.b ? " temple blue" : "");
    el.dataset.i = i;
    el.innerHTML = '<span class="ps-dot"></span>';
    boardEl.appendChild(el);
    return el;
  });
}

/** A card's little grid. Red's are turned around, so they match the way red's pieces go on the board. */
function gridOf(index, side) {
  const way = side === "r" ? -1 : 1;
  const go = new Set(O.CARDS[index].moves.map(([right, forward]) => (2 - forward * way) * 5 + 2 + right * way));
  return '<svg viewBox="0 0 54 54" aria-hidden="true">' + Array.from({ length: 25 }, (_, i) =>
    `<rect class="sq${i === 12 ? " you" : go.has(i) ? " go" : ""}" x="${(i % 5) * 11}" y="${Math.floor(i / 5) * 11}" width="10" height="10" rx="1.5"/>`).join("") + "</svg>";
}

const cardMarkup = (index, side) => `${O.CARDS[index].name}${gridOf(index, side)}`;

// The five cards on the table, by their place in a state's cards.
const places = [];
function buildCards() {
  for (const [id, slots] of [["hand-b", [0, 1]], ["hand-r", [2, 3]], ["spare", [SPARE]]]) {
    for (const slot of slots) {
      const el = document.createElement("button");
      el.type = "button";
      el.dataset.slot = slot;
      document.getElementById(id).appendChild(el);
      places[slot] = el;
    }
  }
  pickerEl.innerHTML = O.CARDS.map((_, i) => `<button type="button" class="card" data-card="${i}">${cardMarkup(i, "b")}</button>`).join("");
}

/** What the best move's score means for the player making it, and how soon. */
function verdict(entry) {
  const kind = O.outcome(entry.score);
  const plies = kind === "even" ? 0 : entry.depth - (Math.abs(entry.score) - O.WIN);
  return { kind, plies };
}

function render(minnie) {
  const { state, player } = shown(minnie);
  const s = O.symbolOf(player);
  const drawn = !editing && minnie.isDrawByRepetition(); // the same position came up a third time
  const over = !editing && (O.isOver(state) || drawn);
  const aiTurn = !editing && minnie.isAiTurn(); // MinnieMax is choosing its own move
  const moves = editing || over || aiTurn ? [] : O.getMoves(state, player);
  const swapOnly = moves.length > 0 && moves[0].from < 0;
  const best = !editing && !over && picked < 0 && scores && scores.length ? scores[0].move : null;

  const usable = moves.filter((m) => card < 0 || m.card === card);
  const targets = new Set(picked < 0 ? [] : usable.filter((m) => m.from === picked && (aimed < 0 || m.to === aimed)).map((m) => m.to));
  const movable = new Set(usable.map((m) => m.from));

  cells.forEach((el, i) => {
    const piece = state.b[i];
    const dot = el.firstChild;
    let cls = "ps-dot";
    if (piece !== ".") cls += ` ${COLOR_CLASS[O.sideOf(piece)]}${O.isMaster(piece) ? " master" : ""}`;
    else if (best && i === best.to) cls += ` ps-dot--ghost is-suggested ${COLOR_CLASS[s]}${O.isMaster(state.b[best.from]) ? " master" : ""}`;
    if (best && piece !== "." && (i === best.from || i === best.to)) cls += " is-suggested";
    dot.className = cls;
    dot.innerHTML = O.isMaster(piece) ? CROWN : "";
    el.classList.toggle("empty", piece === ".");
    el.classList.toggle("is-picked", i === picked);
    el.classList.toggle("target", targets.has(i));
    const tappable = !!editing || targets.has(i) || movable.has(i);
    el.disabled = !tappable;
    el.tabIndex = tappable ? 0 : -1;
    let label = `${"abcde"[i % 5]}${5 - Math.floor(i / 5)}: ${piece === "." ? "empty" : PIECE_NAME[piece]}`;
    if (i === O.TEMPLE.r) label += ", red's temple";
    if (i === O.TEMPLE.b) label += ", blue's temple";
    if (editing) label += ", tap to change";
    else if (targets.has(i)) label += ", move here";
    else if (best && i === best.from) label += ", best move: this piece";
    else if (best && i === best.to) label += ", best move: to here";
    el.setAttribute("aria-label", label);
  });

  places.forEach((el, slot) => {
    const index = state.c[slot], side = slot === SPARE ? s : slot < 2 ? "b" : "r";
    const inUse = editing ? editing.slot === slot : card === index;
    const mine = slot !== SPARE && side === s && moves.length > 0;
    el.className = `card for-${side}${inUse ? " is-picked" : ""}${best && best.card === index ? " is-suggested" : ""}`;
    el.innerHTML = cardMarkup(index, side);
    el.disabled = !editing && !mine;
    const whose = slot === SPARE ? "spare card" : `${O.NAMES[side]}'s card`;
    el.setAttribute("aria-label", `${O.CARDS[index].name}, ${whose}${best && best.card === index ? ", best move: use this card" : ""}${editing ? ", tap to change" : ""}`);
    if (editing || mine) el.setAttribute("aria-pressed", String(inUse));
    else el.removeAttribute("aria-pressed");
  });

  pickerEl.hidden = !editing || editing.slot < 0;
  if (editing) {
    pickerEl.querySelectorAll("[data-card]").forEach((el) => {
      const i = Number(el.dataset.card);
      el.classList.toggle("in-use", state.c.includes(i));
      el.classList.toggle("is-picked", state.c[editing.slot] === i);
      el.setAttribute("aria-pressed", String(state.c[editing.slot] === i));
    });
  }

  boardEl.classList.toggle("over", over);
  boardEl.classList.toggle("editing", !!editing);

  statusEl.classList.toggle("is-over", over);
  if (!editing && state.w) statusEl.textContent = `${O.NAMES[state.w]} wins!`;
  else if (drawn) statusEl.textContent = "A draw: the same position came up three times.";
  else statusEl.innerHTML = `<span class="ps-dot ${COLOR_CLASS[s]}"></span>${O.NAMES[s]} to move`;

  hintEl.textContent = hintText(minnie, state, player, { over, aiTurn, swapOnly });
  turnEl.textContent = `${O.NAMES[O.symbolOf(O.other(player))]}'s turn instead`;
  turnEl.disabled = aiTurn || over;
  editEl.textContent = editing ? "Done" : "Edit board";
  editEl.disabled = editing ? !canKeep(minnie) : aiTurn;
  editEl.classList.toggle("ps-btn--primary", !!editing);
  tableEl.classList.toggle("editing", !!editing);
  keepKeyboardPlace(cells, 5);
}

function hintText(minnie, state, player, { over, aiTurn, swapOnly }) {
  const me = O.NAMES[O.symbolOf(player)], them = O.NAMES[O.symbolOf(O.other(player))];
  if (editing) {
    if (!canKeep(minnie)) return "Each side needs one master, and four students at most.";
    if (editing.slot >= 0) return "Now tap the card that goes there.";
    return "Tap a square to change it: blue student, blue master, red student, red master, empty. Tap a card to change that. Tap Done when it all matches yours.";
  }
  if (over && state.w) {
    const taken = !state.b.includes(state.w === "b" ? "R" : "B");
    return `${taken ? "The other master is taken" : "The master reached the other temple"}. Undo a move, edit the board or start a new game.`;
  }
  if (over) return "Undo a move, edit the board or start a new game.";
  if (aiTurn) return `MinnieMax is choosing ${me}'s move…`;
  if (aimed >= 0) return "Both cards go there. Tap the one to use.";
  if (picked >= 0) return "Tap where to move it, or another piece.";
  const playing = !minnie.shouldShowBestMove();
  const swap = swapOnly ? `None of ${me}'s pieces can move, so tap a card to swap it for the spare. ` : "";
  if (playing) return swap || "Your move: tap a piece, then where to move it. Tap a card first to see only its moves.";
  if (!scores) return "Thinking…";
  if (!scores.length) return "";
  const { kind, plies } = verdict(scores[0]);
  const mine = Math.ceil(plies / 2);
  const name = O.CARDS[scores[0].move.card].name;
  const target = state.b[scores[0].move.to];
  const what = swapOnly ? `give up ${name}` : `use ${name} to move the ringed piece ${target === "." || target === undefined ? "to the faint one" : "and take the other ringed one"}`;
  if (kind === "win") return `${swap}${mine <= 1 ? `${me} wins now: ${what}.` : `Best move: ${what}. ${me} can force a win in ${mine} moves.`}`;
  if (kind === "lose") return `${swap}${them} can force a win from here. Best try: ${what}.`;
  return `${swap}Best move, looking ${scores[0].depth === 1 ? "1 move" : `${scores[0].depth} moves`} ahead: ${what}.`;
}

/* ---------- thinking ---------- */

function think(minnie) {
  scores = null;
  picked = card = aimed = -1;
  render(minnie);
  if (editing || !minnie.shouldShowBestMove() || minnie.isDrawByRepetition()) return;
  const { state, player } = current(minnie);
  if (O.isOver(state)) return;
  minnie.getScoredMoves(state, player).then((scored) => {
    if (!scored || editing || !minnie.shouldShowBestMove()) return; // the board changed while it was waiting to think
    scores = scored;
    render(minnie);
  });
}

/* ---------- moves and tools ---------- */

function play(minnie, move) {
  if (editing || minnie.isAiTurn() || minnie.isDrawByRepetition()) return false;
  const { state, player } = current(minnie);
  if (!O.isLegal(state, player, move)) return false;
  const next = O.getNextState(state, player, move);
  minnie.pushState(next.state, next.player); // onChange thinks about the new board
  return true;
}

/** A tap on the board while playing: pick a piece, then where it goes. */
function tap(minnie, i) {
  if (minnie.isAiTurn() || minnie.isDrawByRepetition()) return;
  const { state, player } = current(minnie);
  const moves = O.getMoves(state, player).filter((m) => card < 0 || m.card === card);
  const there = moves.filter((m) => m.from === picked && m.to === i && picked >= 0);
  if (there.length === 1) return play(minnie, there[0]);
  if (there.length) aimed = i; // either card will do, so ask which
  else {
    aimed = -1;
    picked = picked !== i && moves.some((m) => m.from === i) ? i : -1;
  }
  render(minnie);
}

/** A tap on one of your cards: use it for the move that's waiting, or show only its moves. */
function tapCard(minnie, slot) {
  if (minnie.isAiTurn() || minnie.isDrawByRepetition()) return;
  const { state, player } = current(minnie);
  const index = state.c[slot];
  const moves = O.getMoves(state, player);
  if (moves.length && moves[0].from < 0) return play(minnie, { card: index, from: -1, to: -1 });
  if (aimed >= 0) return play(minnie, { card: index, from: picked, to: aimed });
  card = card === index ? -1 : index;
  if (picked >= 0 && !moves.some((m) => m.from === picked && (card < 0 || m.card === card))) picked = -1;
  render(minnie);
}

/** Put a card in the place being edited. One that's already out trades places with it. */
function setCard(minnie, index) {
  const c = editing.c.slice(), slot = editing.slot, was = c.indexOf(index);
  if (was >= 0) c[was] = c[slot];
  c[slot] = index;
  editing.c = c;
  editing.slot = -1;
  render(minnie);
  places[slot].focus();
}

/** Hand the turn to the other player without moving anything. */
function switchTurn(minnie) {
  if (editing) {
    editing.player = O.other(editing.player);
    return render(minnie);
  }
  const { state, player } = current(minnie);
  minnie.replaceState(state, O.other(player));
}

function startEditing(minnie) {
  const { state, player } = current(minnie);
  editing = { b: state.b, c: state.c.slice(), player, slot: -1, top: minnie.getState(), length: minnie.history.length };
  think(minnie);
}

/** Keep the edited board as a new step, so Undo brings back the old one. */
function stopEditing(minnie) {
  if (!canKeep(minnie)) return;
  const { b, c, player } = editing;
  const { state, player: was } = current(minnie);
  editing = null;
  const next = O.stateFor(b, c);
  if (next.b !== state.b || next.c.join() !== state.c.join()) minnie.pushState(next, player);
  else if (player !== was) minnie.replaceState(next, player);
  else if (minnie.isAiTurn()) minnie.replaceState(state, player); // nothing changed, but MinnieMax was given this side meanwhile
  else think(minnie); // nothing changed: just show the advice again
}

/** Arrow keys move between the squares that can be tapped. */
function moveFocus(e) {
  const i = cells.indexOf(e.target);
  if (i < 0) return;
  const to = Playset.grid.arrow(i, e.key, 5, 5, { skip: (j) => cells[j].disabled });
  if (to < 0) return;
  e.preventDefault();
  if (to !== i) cells[to].focus();
}

buildBoard();
buildCards();

new MinnieMax({
  el: document.querySelector(".minniemax"),
  localStorageKey: STORAGE_KEY,
  initialState: O.initialState(),
  getMoves: ({ state, player }) => O.getMoves(state, player),
  getNextState: ({ state, player, move }) => O.getNextState(state, player, move),
  getStateScore: ({ state, player, movesRemaining }) => O.getStateScore(state, player, movesRemaining),
  // While the board is being edited the game waits, so MinnieMax doesn't move and drop the edit.
  isGameOver: ({ state }) => !!editing || O.isOver(state),
  getStateKey: ({ state, player }) => O.keyOf(state, player),
  isValidState: ({ state }) => {
    const ok = O.normalize(state);
    return !!state && ok.b === state.b && ok.w === state.w && Array.isArray(state.c) && ok.c.join() === state.c.join();
  },
  onChange: ({ minnie }) => {
    minnie.initialState = O.initialState(); // the next New Game gets new cards
    // Undo and New Game drop an unfinished edit; changing how far to think keeps it.
    if (editing && (minnie.history.length !== editing.length || minnie.getState() !== editing.top)) editing = null;
    think(minnie);
  },
  onReady: ({ minnie }) => {
    boardEl.addEventListener("click", (e) => {
      const sq = e.target.closest(".square");
      if (!sq) return;
      const i = Number(sq.dataset.i);
      if (!editing) return tap(minnie, i);
      editing.b = editing.b.slice(0, i) + NEXT_PIECE[editing.b[i]] + editing.b.slice(i + 1);
      render(minnie);
    });
    boardEl.addEventListener("keydown", moveFocus);
    tableEl.addEventListener("click", (e) => {
      const el = e.target.closest(".card");
      if (!el) return;
      const slot = Number(el.dataset.slot);
      if (!editing) return tapCard(minnie, slot);
      editing.slot = editing.slot === slot ? -1 : slot;
      render(minnie);
    });
    pickerEl.addEventListener("click", (e) => {
      const el = e.target.closest("[data-card]");
      if (el && editing && editing.slot >= 0) setCard(minnie, Number(el.dataset.card));
    });
    turnEl.addEventListener("click", () => switchTurn(minnie));
    editEl.addEventListener("click", () => (editing ? stopEditing(minnie) : startEditing(minnie)));
    window.OnitamaApp = {
      minnie, play, tap,
      get scores() { return scores; },
      get editing() { return !!editing; },
      get picked() { return picked; },
    };
  },
});
