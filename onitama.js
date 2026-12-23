/* Onitama rules and scoring for MinnieMax, shared by the page and the tests.
 *
 * A state is { b, c, w }:
 *   b  the board, 25 squares row by row from the top: "." empty, "b" / "B" a blue
 *      student / master, "r" / "R" a red student / master
 *   c  the five move cards, as indexes into CARDS: blue's two, red's two, then the spare
 *   w  the winner, "b" or "r", or "" while nobody has won
 * Player 1 plays blue, sits at the bottom, moves up the board and goes first; player 2
 * plays red, from the top. A move is { card, from, to }: it's made with one of the
 * player's two cards, which is then swapped for the spare. A player with no legal move
 * still has to swap a card: { card, from: -1, to: -1 }.
 *
 * You win by taking the other master, or by moving your own master onto the square the
 * other one started on (its temple).
 *
 * A win scores WIN plus the moves left to look ahead, so a sooner win scores higher. A
 * position the search stops short of scores by students, how many moves there are to
 * choose from, and how close the pieces are to the middle.
 */
(function (root) {
  "use strict";

  const Random = (root.Playset && root.Playset.random) || require("playset/utils").random;

  const SIDE = 5, SIZE = 25;
  const WIN = 100000;
  const STUDENT = 100;
  const NAMES = { b: "Blue", r: "Red" };
  const SYMBOLS = { 1: "b", 2: "r" };
  const START = "rrRrr" + ".".repeat(15) + "bbBbb";
  const TEMPLE = { b: 22, r: 2 }; // where each master starts

  // The 16 cards of the original game. Each move is [right, forward], as the player sees it.
  const CARDS = [
    ["Boar", [[-1, 0], [0, 1], [1, 0]]],
    ["Cobra", [[-1, 0], [1, 1], [1, -1]]],
    ["Crab", [[-2, 0], [0, 1], [2, 0]]],
    ["Crane", [[-1, -1], [0, 1], [1, -1]]],
    ["Dragon", [[-2, 1], [-1, -1], [1, -1], [2, 1]]],
    ["Eel", [[-1, 1], [-1, -1], [1, 0]]],
    ["Elephant", [[-1, 1], [-1, 0], [1, 1], [1, 0]]],
    ["Frog", [[-2, 0], [-1, 1], [1, -1]]],
    ["Goose", [[-1, 1], [-1, 0], [1, 0], [1, -1]]],
    ["Horse", [[-1, 0], [0, 1], [0, -1]]],
    ["Mantis", [[-1, 1], [0, -1], [1, 1]]],
    ["Monkey", [[-1, 1], [-1, -1], [1, 1], [1, -1]]],
    ["Ox", [[0, 1], [0, -1], [1, 0]]],
    ["Rabbit", [[-1, -1], [1, 1], [2, 0]]],
    ["Rooster", [[-1, 0], [-1, -1], [1, 1], [1, 0]]],
    ["Tiger", [[0, 2], [0, -1]]],
  ].map(([name, moves]) => ({ name, moves }));

  const symbolOf = (player) => SYMBOLS[player];
  const other = (player) => (player === 1 ? 2 : 1);
  const enemy = (s) => (s === "b" ? "r" : "b");
  const sideOf = (piece) => (piece === "." ? "" : piece.toLowerCase());
  const isMaster = (piece) => piece === "B" || piece === "R";
  const isOver = (state) => !!state.w;

  /** The two cards a side holds. */
  const handOf = (c, s) => (s === "b" ? [c[0], c[1]] : [c[2], c[3]]);

  // REACH[side][card][square]: the squares that card can take a piece there to.
  const REACH = {};
  for (const s of ["b", "r"]) {
    REACH[s] = CARDS.map(({ moves }) => Array.from({ length: SIZE }, (_, i) => {
      const row = Math.floor(i / SIDE), col = i % SIDE, way = s === "b" ? 1 : -1;
      return moves.map(([right, forward]) => [row - forward * way, col + right * way])
        .filter(([r, c]) => r >= 0 && r < SIDE && c >= 0 && c < SIDE).map(([r, c]) => r * SIDE + c);
    }));
  }

  /** Five different cards at random. */
  const deal = (rng = Math.random) => tidy(Random.sample(CARDS.map((_, i) => i), 5, rng));

  /** Each hand in order, as which card is first makes no difference. */
  const tidy = (c) => [Math.min(c[0], c[1]), Math.max(c[0], c[1]), Math.min(c[2], c[3]), Math.max(c[2], c[3]), c[4]];

  const initialState = (rng) => ({ b: START, c: deal(rng), w: "" });

  /** Every move of a side's pieces, not counting a turn with nothing to move. */
  function movesFor(b, c, s) {
    const out = [];
    for (const card of handOf(c, s)) {
      for (let from = 0; from < SIZE; from++) {
        if (sideOf(b[from]) !== s) continue;
        for (const to of REACH[s][card][from]) if (sideOf(b[to]) !== s) out.push({ card, from, to });
      }
    }
    return out;
  }

  function getMoves(state, player) {
    if (isOver(state)) return [];
    const s = symbolOf(player);
    const moves = movesFor(state.b, state.c, s);
    // Taking a piece is most often the best move, so those are tried first.
    if (moves.length) return moves.sort((x, y) => (state.b[y.to] !== ".") - (state.b[x.to] !== "."));
    return handOf(state.c, s).map((card) => ({ card, from: -1, to: -1 }));
  }

  /** Is this move one of the player's legal moves? */
  const isLegal = (state, player, move) => !!move && getMoves(state, player).some((m) => m.card === move.card && m.from === move.from && m.to === move.to);

  /** Who has won on this board: a side whose master is gone has lost, and a master on the other temple has won. */
  function winner(b) {
    if (!b.includes("R") || b[TEMPLE.r] === "B") return "b";
    if (!b.includes("B") || b[TEMPLE.b] === "R") return "r";
    return "";
  }

  function getNextState(state, player, move) {
    if (isOver(state) || !move) return { state, player };
    let b = state.b;
    if (move.from >= 0) {
      const squares = b.split("");
      squares[move.to] = squares[move.from];
      squares[move.from] = ".";
      b = squares.join("");
    }
    const c = state.c.slice();
    c[c.indexOf(move.card)] = c[4];
    c[4] = move.card;
    return { state: { b, c: tidy(c), w: winner(b) }, player: other(player) };
  }

  /** A state for a board and cards set by hand. */
  const stateFor = (b, c) => ({ b, c: tidy(c), w: winner(b) });

  /** Can a game have this board: one master each, and four students at most? */
  function isBoard(b) {
    const count = (p) => b.split(p).length - 1;
    return count("B") === 1 && count("R") === 1 && count("b") <= 4 && count("r") <= 4;
  }

  /** A saved state from an older or broken copy: keep it if it makes sense, or start fresh. */
  function normalize(state) {
    const s = state && typeof state === "object" ? state : {};
    const board = typeof s.b === "string" && s.b.length === SIZE && /^[.bBrR]+$/.test(s.b) && /[BR]/.test(s.b);
    const cards = Array.isArray(s.c) && s.c.length === 5 && new Set(s.c).size === 5 && s.c.every((x) => Number.isInteger(x) && x >= 0 && x < CARDS.length);
    return board && cards ? stateFor(s.b, s.c) : initialState();
  }

  // The middle of the board is worth a little, as pieces there can go more ways.
  const MIDDLE = Array.from({ length: SIZE }, (_, i) => 4 - Math.abs(Math.floor(i / SIDE) - 2) - Math.abs((i % SIDE) - 2));

  /** How good the board looks for one side. */
  function promise(b, c, s) {
    let score = 0;
    for (let i = 0; i < SIZE; i++) {
      if (sideOf(b[i]) !== s) continue;
      score += isMaster(b[i]) ? MIDDLE[i] : STUDENT + MIDDLE[i] * 4;
      for (const card of handOf(c, s)) for (const to of REACH[s][card][i]) if (sideOf(b[to]) !== s) score += 2;
    }
    return score;
  }

  /** MinnieMax's scorer: what the position is worth to `player`. */
  function getStateScore(state, player, movesRemaining) {
    const s = symbolOf(player);
    if (state.w) return state.w === s ? WIN + movesRemaining : 0;
    return promise(state.b, state.c, s);
  }

  /** What a score from MinnieMax means for the player it was asked for. */
  const outcome = (score) => (score >= WIN / 2 ? "win" : score <= -WIN / 2 ? "lose" : "even");

  const keyOf = (state, player) => state.b + state.c.join() + player;

  /**
   * The move that led to the last step of a game, to mark it on the board. null when there isn't one
   * to show: a new game, or a board that was edited.
   */
  function lastMove(history) {
    const [before, now] = history.length > 1 ? history.slice(-2) : [];
    if (!before) return null;
    return getMoves(before.state, before.player).find((m) => {
      const { state } = getNextState(before.state, before.player, m);
      return state.b === now.state.b && state.c.join() === now.state.c.join();
    }) || null;
  }

  const api = {
    SIDE, SIZE, WIN, NAMES, CARDS, START, TEMPLE, REACH, symbolOf, other, enemy, sideOf, isMaster, isOver, handOf, deal, tidy,
    initialState, movesFor, getMoves, isLegal, winner, getNextState, stateFor, isBoard, normalize, promise, getStateScore, outcome, keyOf, lastMove,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Onitama = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
