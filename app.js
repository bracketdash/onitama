const O = window.Onitama;
const STORAGE_KEY = "onitama", FLIP_KEY = "onitama-flipped";
const NEXT_PIECE = { ".": "b", b: "B", B: "r", r: "R", R: "." };
const COLOR_CLASS = { b: "ps-dot--blue", r: "ps-dot--red" };
const PIECE_NAME = { b: "blue student", B: "blue master", r: "red student", R: "red master" };
const CROWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.5 8.5l4.6 3.6L12 5.5l3.9 6.6 4.6-3.6-1.7 9.5H5.2z"/></svg>';
const SPARE = 4; // the spare card's place in a state's cards; blue's are 0 and 1, red's 2 and 3

const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const hintEl = document.getElementById("hint");
const flipEl = document.getElementById("flip");
const undoEl = document.getElementById("undo");
const turnEl = document.getElementById("switch-turn");
const editEl = document.getElementById("edit");
const pickerEl = document.getElementById("picker");
const tableEl = document.querySelector(".table");

let slotAt = -1;     // which card is being changed while the board is being edited
let scores = null;   // every move with its score, best first, for the position shown
let picked = -1;     // the square of the piece being moved
let card = -1;       // the card being used, if one was picked
let aimed = -1;      // a square both cards reach, waiting for one of them to be picked
let cells = [];
let flipped = false; // is the board turned around, for someone sitting on the other side?

/* ---------- the position ---------- */

const current = (minnie) => {
  const { state, player } = minnie.getState();
  return { state, player: player === 2 ? 2 : 1 };
};

/** What the board shows: the game, or the board being edited. */
const shown = (minnie) => (minnie.editing ? { state: { b: minnie.editing.state.b, c: minnie.editing.state.c, w: "" }, player: minnie.editing.player } : current(minnie));

/** Can the edited board be kept? A finished game may have a master missing, so leaving it as it was is fine. */
const canKeep = (minnie) => O.isBoard(minnie.editing.state.b) || minnie.editing.state.b === current(minnie).state.b;

/* ---------- which way up ---------- */

/** The squares in the order they're on the screen. */
const inOrder = () => (flipped ? cells.slice().reverse() : cells);

/** Show the table from Blue's side (false) or Red's (true), each side's cards next to it. */
function turnAround(way) {
  flipped = way;
  boardEl.append(...inOrder());
  tableEl.classList.toggle("flipped", flipped);
  // Tab goes down the screen: the far side's cards, the board, the spare, the near side's cards.
  const hands = [document.getElementById("hand-r"), document.getElementById("hand-b")];
  tableEl.prepend(hands[flipped ? 1 : 0]);
  tableEl.append(hands[flipped ? 0 : 1]);
  drawPicker();
}

/* ---------- the keyboard ---------- */

// Arrow keys go to the next place that can be used, and the keyboard keeps its place when one turns off.
const keys = Playset.grid.keys(boardEl, { cells: () => inOrder(), cols: 5 });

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

/** A card's little grid. The far side's are turned around, so they match the way its pieces go on the board. */
function gridOf(index, side) {
  const way = (side === "r") !== flipped ? -1 : 1;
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
}

function drawPicker() {
  pickerEl.innerHTML = O.CARDS.map((_, i) => `<button type="button" class="card" data-card="${i}">${cardMarkup(i, flipped ? "r" : "b")}</button>`).join("");
}

function render(minnie) {
  const { state, player } = shown(minnie);
  const s = O.symbolOf(player);
  const drawn = !minnie.editing && minnie.isDrawByRepetition(); // the same position came up a third time
  const over = !minnie.editing && (O.isOver(state) || drawn);
  const aiTurn = minnie.isAiTurn(); // MinnieMax is choosing its own move
  const moves = minnie.editing || over || aiTurn ? [] : O.getMoves(state, player);
  const swapOnly = moves.length > 0 && moves[0].from < 0;
  const best = !minnie.editing && !over && picked < 0 && scores ? scores[0].move : null;

  const usable = moves.filter((m) => card < 0 || m.card === card);
  const targets = new Set(picked < 0 ? [] : usable.filter((m) => m.from === picked && (aimed < 0 || m.to === aimed)).map((m) => m.to));
  const movable = new Set(usable.map((m) => m.from));

  const last = minnie.editing ? null : O.lastMove(minnie.history);

  cells.forEach((el, i) => {
    const piece = state.b[i];
    const dot = el.firstChild;
    let cls = "ps-dot";
    if (piece !== ".") cls += ` ${COLOR_CLASS[O.sideOf(piece)]}${O.isMaster(piece) ? " master" : ""}`;
    else if (best && i === best.to) cls += ` ps-dot--ghost is-suggested ${COLOR_CLASS[s]}${O.isMaster(state.b[best.from]) ? " master" : ""}`;
    if (best && piece !== "." && (i === best.from || i === best.to)) cls += " is-suggested";
    dot.className = cls;
    if (!!dot.firstChild !== O.isMaster(piece)) dot.innerHTML = O.isMaster(piece) ? CROWN : "";
    el.classList.toggle("empty", piece === ".");
    el.classList.toggle("last", !!last && (i === last.from || i === last.to));
    el.classList.toggle("is-picked", i === picked);
    el.classList.toggle("target", targets.has(i));
    const tappable = !!minnie.editing || targets.has(i) || movable.has(i);
    el.disabled = !tappable;
    el.tabIndex = tappable ? 0 : -1;
    let label = `${"abcde"[i % 5]}${5 - Math.floor(i / 5)}: ${piece === "." ? "empty" : PIECE_NAME[piece]}`;
    if (i === O.TEMPLE.r) label += ", red's temple";
    if (i === O.TEMPLE.b) label += ", blue's temple";
    if (minnie.editing) label += ", tap to change";
    else if (targets.has(i)) label += ", move here";
    else if (best && i === best.from) label += ", best move: this piece";
    else if (best && i === best.to) label += ", best move: to here";
    if (last && i === last.to) label += ", last move: to here";
    else if (last && i === last.from) label += ", last move: from here";
    el.setAttribute("aria-label", label);
  });

  places.forEach((el, slot) => {
    const index = state.c[slot], side = slot === SPARE ? s : slot < 2 ? "b" : "r";
    const inUse = minnie.editing ? slotAt === slot : card === index;
    const mine = slot !== SPARE && side === s && moves.length > 0;
    el.className = `card for-${side}${inUse ? " is-picked" : ""}${best && best.card === index ? " is-suggested" : ""}`;
    el.innerHTML = cardMarkup(index, side);
    el.disabled = !minnie.editing && !mine;
    const whose = slot === SPARE ? "spare card" : `${O.NAMES[side]}'s card`;
    el.setAttribute("aria-label", `${O.CARDS[index].name}, ${whose}${best && best.card === index ? ", best move: use this card" : ""}${minnie.editing ? ", tap to change" : ""}`);
    if (minnie.editing || mine) el.setAttribute("aria-pressed", String(inUse));
    else el.removeAttribute("aria-pressed");
  });

  pickerEl.hidden = !minnie.editing || slotAt < 0;
  if (minnie.editing) {
    pickerEl.querySelectorAll("[data-card]").forEach((el) => {
      const i = Number(el.dataset.card);
      el.classList.toggle("in-use", state.c.includes(i));
      el.classList.toggle("is-picked", state.c[slotAt] === i);
      el.setAttribute("aria-pressed", String(state.c[slotAt] === i));
    });
  }

  boardEl.classList.toggle("over", over);
  boardEl.classList.toggle("editing", !!minnie.editing);

  statusEl.classList.toggle("is-over", over);
  if (!minnie.editing && state.w) statusEl.textContent = `${O.NAMES[state.w]} wins!`;
  else if (drawn) statusEl.textContent = "A draw: the same position came up three times.";
  else statusEl.innerHTML = `<span class="ps-dot ${COLOR_CLASS[s]}"></span>${O.NAMES[s]} to move`;

  hintEl.textContent = hintText(minnie, state, player, { over, aiTurn, swapOnly });
  undoEl.disabled = !minnie.canUndo();
  turnEl.textContent = `${O.NAMES[O.symbolOf(O.other(player))]}'s turn instead`;
  turnEl.disabled = aiTurn || over;
  editEl.textContent = minnie.editing ? "Done" : "Edit board";
  editEl.disabled = minnie.editing ? !canKeep(minnie) : aiTurn;
  editEl.classList.toggle("ps-btn--primary", !!minnie.editing);
  tableEl.classList.toggle("editing", !!minnie.editing);
  keys.keep();
}

function hintText(minnie, state, player, { over, aiTurn, swapOnly }) {
  const me = O.NAMES[O.symbolOf(player)], them = O.NAMES[O.symbolOf(O.other(player))];
  if (minnie.editing) {
    if (!canKeep(minnie)) return "Each side needs one master, and four students at most.";
    if (slotAt >= 0) return "Now tap the card that goes there.";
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
  const { outcome, moves } = MinnieMax.readScore(scores[0], O.WIN);
  const mine = Math.ceil(moves / 2);
  const name = O.CARDS[scores[0].move.card].name;
  const target = state.b[scores[0].move.to];
  const what = swapOnly ? `give up ${name}` : `use ${name} to move the ringed piece ${target === "." || target === undefined ? "to the faint one" : "and take the other ringed one"}`;
  if (outcome === "win") return `${swap}${mine <= 1 ? `${me} wins now: ${what}.` : `Best move: ${what}. ${me} can force a win in ${mine} moves.`}`;
  if (outcome === "lose") return `${swap}${them} can force a win from here. Best try: ${what}.`;
  return `${swap}Best move, looking ${scores[0].depth === 1 ? "1 move" : `${scores[0].depth} moves`} ahead: ${what}.`;
}

/* ---------- showing a move happen ---------- */

/** How many times normal speed to play: the switch in the header (speed.js, shared by all the apps). */
const rate = () => window.AnimationSpeed?.rate() ?? 1;
const isCalm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let played = null; // the move just tapped in, for animate()
let seen = null;   // the last step drawn, so only a new move is animated
let moving = [];   // the animations running now

function run(el, frames, options) {
  const a = el.animate(frames, { fill: "backwards", ...options });
  a.playbackRate = rate();
  moving.push(a);
  return a;
}

/** Stop what's playing: the board is up to date already, so it's just drawn as it is. */
function stopMoving() {
  moving.forEach((a) => a.cancel());
  moving = [];
}

/** How far to move `el` so it's over `other`. */
function wayTo(el, other) {
  const a = el.getBoundingClientRect(), b = other.getBoundingClientRect();
  const zoom = a.width / el.offsetWidth; // Playset makes everything bigger on a big screen
  return `translate(${(b.left - a.left) / zoom}px, ${(b.top - a.top) / zoom}px)`;
}

/**
 * Show the last move happening: the piece slides over, a piece it takes goes as it gets there, then the
 * card it used trades places with the spare. The table underneath is already up to date. Only for a
 * new move, not for Undo, editing or a reload.
 */
function animate(minnie) {
  const { history } = minnie;
  const now = history[history.length - 1], before = history[history.length - 2];
  if (now === seen) return; // only a setting changed
  const isNew = !!before && before === seen, mine = played;
  seen = now;
  played = null;
  stopMoving();
  if (!isNew || isCalm()) return;
  const move = mine || O.lastMove(history);
  if (!move) return; // the board was edited, or the turn handed over
  const SLIDE = 380, SWAP = 460, slide = move.from < 0 ? 0 : SLIDE;

  if (slide) {
    const to = cells[move.to], piece = before.state.b[move.to];
    run(to.firstChild, [{ transform: wayTo(to, cells[move.from]), zIndex: 2 }, { transform: "none", zIndex: 2 }], { duration: SLIDE, easing: "ease-in-out" });
    if (piece !== ".") {
      const ghost = document.createElement("div");
      ghost.className = "square ghost";
      ghost.setAttribute("aria-hidden", "true");
      ghost.innerHTML = `<span class="ps-dot ${COLOR_CLASS[O.sideOf(piece)]}${O.isMaster(piece) ? " master" : ""}">${O.isMaster(piece) ? CROWN : ""}</span>`;
      ghost.style.left = to.offsetLeft + "px";
      ghost.style.top = to.offsetTop + "px";
      boardEl.append(ghost);
      const gone = run(ghost, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.6)" }], { delay: SLIDE - 200, duration: 190, easing: "ease-in", fill: "both" });
      gone.onfinish = gone.oncancel = () => ghost.remove();
    }
  }
  // Each card goes from where it was. A hand is kept in order, so the card that stays may shift along too.
  const ways = places.map((el, slot) => wayTo(el, places[before.state.c.indexOf(now.state.c[slot])]));
  places.forEach((el, slot) => {
    if (before.state.c[slot] === now.state.c[slot]) return;
    run(el, [{ transform: ways[slot] }, { transform: "none" }], { delay: slide, duration: SWAP, easing: "ease-in-out" });
  });
  minnie.minMoveTime = (slide + SWAP + 250) / rate(); // MinnieMax's next move waits for this one to play out
}

/* ---------- thinking ---------- */

function think(minnie) {
  scores = null;
  picked = card = aimed = -1;
  render(minnie);
  minnie.getSuggestions().then((moves) => {
    if (!moves) return; // nothing to show, or the board has changed since
    scores = moves;
    render(minnie);
  });
}

/* ---------- moves and tools ---------- */

function play(minnie, move) {
  if (minnie.editing || minnie.isAiTurn() || minnie.isDrawByRepetition()) return false;
  const { state, player } = current(minnie);
  if (!O.isLegal(state, player, move)) return false;
  const next = O.getNextState(state, player, move);
  played = move;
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
  const c = minnie.editing.state.c.slice(), slot = slotAt, was = c.indexOf(index);
  if (was >= 0) c[was] = c[slot];
  c[slot] = index;
  minnie.editing.state.c = c;
  slotAt = -1;
  render(minnie);
  places[slot].focus();
}

function startEditing(minnie) {
  slotAt = -1;
  minnie.startEditing();
}

/** Keep the edited board as a new step, so Undo brings back the old one. */
function stopEditing(minnie) {
  const { b, c } = minnie.editing.state;
  if (canKeep(minnie)) minnie.stopEditing(O.stateFor(b, c));
}

buildBoard();
buildCards();
turnAround(Playset.store.read(FLIP_KEY, false) === true);

new MinnieMax({
  el: document.querySelector(".minniemax"),
  localStorageKey: STORAGE_KEY,
  forceHighlight: "This trainer is for finding good moves. It isn't a replacement for Onitama, so the best move always shows. To play without it, get the real game.",
  initialState: O.initialState(),
  getMoves: ({ state, player }) => O.getMoves(state, player),
  getNextState: ({ state, player, move }) => O.getNextState(state, player, move),
  getStateScore: ({ state, player, movesRemaining }) => O.getStateScore(state, player, movesRemaining),
  isGameOver: ({ state }) => O.isOver(state),
  getStateKey: ({ state, player }) => O.keyOf(state, player),
  isValidState: ({ state }) => {
    const ok = O.normalize(state);
    return !!state && ok.b === state.b && ok.w === state.w && Array.isArray(state.c) && ok.c.join() === state.c.join();
  },
  onChange: ({ minnie }) => {
    minnie.initialState = O.initialState(); // the next New Game gets new cards
    think(minnie);
    animate(minnie);
  },
  onReady: ({ minnie }) => {
    boardEl.addEventListener("click", (e) => {
      const sq = e.target.closest(".square");
      if (!sq) return;
      const i = Number(sq.dataset.i);
      if (!minnie.editing) return tap(minnie, i);
      minnie.editing.state.b = minnie.editing.state.b.slice(0, i) + NEXT_PIECE[minnie.editing.state.b[i]] + minnie.editing.state.b.slice(i + 1);
      render(minnie);
    });
    tableEl.addEventListener("click", (e) => {
      const el = e.target.closest(".card");
      if (!el) return;
      const slot = Number(el.dataset.slot);
      if (!minnie.editing) return tapCard(minnie, slot);
      slotAt = slotAt === slot ? -1 : slot;
      render(minnie);
    });
    pickerEl.addEventListener("click", (e) => {
      const el = e.target.closest("[data-card]");
      if (el && minnie.editing && slotAt >= 0) setCard(minnie, Number(el.dataset.card));
    });
    flipEl.addEventListener("click", () => {
      stopMoving();
      turnAround(!flipped);
      Playset.store.write(FLIP_KEY, flipped);
      render(minnie);
    });
    undoEl.addEventListener("click", () => minnie.undo());
    turnEl.addEventListener("click", () => minnie.switchTurn());
    editEl.addEventListener("click", stopMoving);
    editEl.addEventListener("click", () => (minnie.editing ? stopEditing(minnie) : startEditing(minnie)));
    window.OnitamaApp = {
      minnie, play, tap,
      get scores() { return scores; },
      get editing() { return !!minnie.editing; },
      get picked() { return picked; },
    };
  },
});
