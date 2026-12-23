// Run with: npm test, or node tests/onitama.test.js   (FUZZ=n for more random games)
"use strict";
const O = require("../onitama.js");
const { seeded } = require("playset/utils").random;
const { check, eq, section, done } = require("./check.js").suite();

const at = (name) => O.CARDS.findIndex((c) => c.name === name);
const hand = (...names) => names.map(at);
const sq = (r, c) => r * 5 + c;
/** A board from pieces: { "4,2": "B", ... } by row and column. */
const board = (pieces) => Array.from({ length: 25 }, (_, i) => pieces[`${Math.floor(i / 5)},${i % 5}`] || ".").join("");
const names = (moves) => moves.map((m) => `${O.CARDS[m.card] ? O.CARDS[m.card].name : "?"} ${m.from}-${m.to}`).sort();

/* ---------- MinnieMax on its own: the app's search, with no page ---------- */
const MinnieMax = require("minnie-max");
const timer = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => (ms ? timer(fn, ms, ...args) : setImmediate(fn, ...args));
const search = (state, player, movesAhead) =>
  new MinnieMax({
    getMoves: (a) => O.getMoves(a.state, a.player),
    getNextState: (a) => O.getNextState(a.state, a.player, a.move),
    getStateScore: (a) => O.getStateScore(a.state, a.player, a.movesRemaining),
    isGameOver: (a) => O.isOver(a.state),
    getStateKey: (a) => O.keyOf(a.state, a.player),
    maxMovesAhead: movesAhead, efforts: { medium: Infinity },
  }).getScoredMoves(state, player);

/** Plain search with no pruning: 1 if the player to move can force a win within `depth` moves, -1 if they lose, 0 neither. */
function forced(state, player, depth) {
  if (state.w) return state.w === O.symbolOf(player) ? 1 : -1;
  if (!depth) return 0;
  let best = -1;
  for (const m of O.getMoves(state, player)) {
    const next = O.getNextState(state, player, m);
    best = Math.max(best, -forced(next.state, next.player, depth - 1));
    if (best === 1) break;
  }
  return best;
}

(async () => {
  section("The cards", () => {
    eq("sixteen of them", O.CARDS.length, 16);
    check("each with two to four moves, all different", O.CARDS.every((c) => c.moves.length >= 2 && c.moves.length <= 4 && new Set(c.moves.map(String)).size === c.moves.length));
    const mirror = (n) => O.CARDS[at(n)].moves.map(([x, y]) => `${-x || 0},${y}`).sort();
    const plain = (n) => O.CARDS[at(n)].moves.map(String).sort();
    for (const [a, b] of [["Frog", "Rabbit"], ["Goose", "Rooster"], ["Horse", "Ox"], ["Eel", "Cobra"]]) eq(`${a} is ${b} in a mirror`, mirror(a), plain(b));
    for (const n of ["Tiger", "Dragon", "Crab", "Elephant", "Monkey", "Mantis", "Crane", "Boar"]) eq(`${n} is the same both ways`, mirror(n), plain(n));
    const rng = seeded("deal");
    check("a deal is five different cards", Array.from({ length: 50 }, () => O.deal(rng)).every((c) => new Set(c).size === 5));
  });

  section("Moving", () => {
    const one = { b: board({ "2,2": "b", "4,2": "B", "0,2": "R" }), c: [...hand("Tiger", "Boar"), ...hand("Crab", "Frog"), at("Ox")], w: "" };
    eq("blue moves up the board, onto anything but its own", names(O.getMoves(one, 1)), [
      "Boar 12-11", "Boar 12-13", "Boar 12-7", "Boar 22-17", "Boar 22-21", "Boar 22-23", "Tiger 12-17", "Tiger 12-2"].sort());
    eq("red moves down, with the card turned around", names(O.getMoves(one, 2)), ["Crab 2-0", "Crab 2-4", "Crab 2-7", "Frog 2-4", "Frog 2-8"].sort());
    const next = O.getNextState(one, 1, { card: at("Boar"), from: 12, to: 7 });
    eq("the card used is swapped for the spare", [next.state.c, next.player], [O.tidy([...hand("Tiger", "Ox"), ...hand("Crab", "Frog"), at("Boar")]), 2]);
    eq("and the piece has moved", next.state.b, board({ "1,2": "b", "4,2": "B", "0,2": "R" }));
    check("a move with a card you don't hold isn't legal", !O.isLegal(one, 1, { card: at("Crab"), from: 12, to: 7 }));
  });

  section("Nothing to move", () => {
    // All five of blue's pieces along the far row, with cards that only go sideways or forward.
    const stuck = O.stateFor(board({ "0,0": "B", "0,1": "b", "0,2": "b", "0,3": "b", "0,4": "b", "2,2": "R" }), [...hand("Boar", "Crab"), ...hand("Tiger", "Frog"), at("Ox")]);
    eq("no piece can go anywhere", O.movesFor(stuck.b, stuck.c, "b"), []);
    const swaps = O.getMoves(stuck, 1);
    eq("so you swap either card", swaps, [{ card: at("Boar"), from: -1, to: -1 }, { card: at("Crab"), from: -1, to: -1 }]);
    const next = O.getNextState(stuck, 1, swaps[0]);
    eq("the board stays, the card goes, and it's red's turn", [next.state.b, next.state.c, next.player], [stuck.b, O.tidy([...hand("Ox", "Crab"), ...hand("Tiger", "Frog"), at("Boar")]), 2]);
    check("a card can't be swapped while a piece can move", !O.isLegal(O.initialState(seeded(1)), 1, { card: O.initialState(seeded(1)).c[0], from: -1, to: -1 }));
  });

  section("Winning", () => {
    const c = [...hand("Boar", "Ox"), ...hand("Crab", "Frog"), at("Tiger")];
    const take = O.stateFor(board({ "2,2": "b", "4,4": "B", "1,2": "R" }), c);
    eq("taking the master wins", O.getNextState(take, 1, { card: at("Boar"), from: 12, to: 7 }).state.w, "b");
    const walk = O.stateFor(board({ "1,2": "B", "0,0": "R" }), c);
    eq("so does reaching the temple", O.getNextState(walk, 1, { card: at("Boar"), from: 7, to: 2 }).state.w, "b");
    const student = O.stateFor(board({ "1,2": "b", "4,4": "B", "0,0": "R" }), c);
    eq("a student there doesn't", O.getNextState(student, 1, { card: at("Boar"), from: 7, to: 2 }).state.w, "");
    eq("red wins at the bottom", O.stateFor(board({ "4,2": "R", "3,0": "B" }), c).w, "r");
    eq("no moves once it's over", O.getMoves(O.stateFor(board({ "4,2": "R", "3,0": "B" }), c), 1), []);
  });

  section("Scoring and saves", () => {
    const even = { b: O.START, c: [...hand("Boar", "Crab"), ...hand("Boar", "Crab"), at("Ox")], w: "" };
    eq("the same cards make an even start", O.getStateScore(even, 1, 0), O.getStateScore(even, 2, 0));
    check("a student is worth having", O.promise(board({ "4,2": "B", "3,3": "b" }), even.c, "b") > O.promise(board({ "4,2": "B" }), even.c, "b") + 50);
    eq("a sooner win scores higher", O.getStateScore({ ...even, w: "b" }, 1, 4), O.WIN + 4);
    for (const junk of [null, 5, {}, { b: "x", c: [1] }, { b: O.START, c: [1, 1, 2, 3, 4] }, { b: O.START, c: [1, 2, 3, 4, 99] }]) check(`${JSON.stringify(junk)} is a fresh game`, O.normalize(junk).b === O.START && new Set(O.normalize(junk).c).size === 5);
    const good = O.initialState(seeded(3));
    eq("a good one comes back", O.normalize(JSON.parse(JSON.stringify(good))), good);
    check("boards need a master each, and four students at most", O.isBoard(O.START) && !O.isBoard(O.START.replace("R", ".")) && !O.isBoard(O.START.replace(".", "b")));
  });

  await section("MinnieMax against a plain search", async () => {
    const rng = seeded(5);
    let tried = 0, agree = 0, wins = 0;
    for (let g = 0; g < 400 && tried < 40; g++) {
      let state = O.initialState(rng), player = 1;
      for (let t = 0; t < 6 + (g % 14) && !O.isOver(state); t++) {
        const moves = O.getMoves(state, player);
        ({ state, player } = O.getNextState(state, player, moves[Math.floor(rng() * moves.length)]));
      }
      if (O.isOver(state)) continue;
      const truth = forced(state, player, 3);
      if (!truth) continue;
      tried++;
      if (truth === 1) wins++;
      const best = (await search(state, player, 3))[0];
      if (O.outcome(best.score) === (truth === 1 ? "win" : "lose")) agree++;
    }
    check(`it finds the same forced results within 3 moves (${tried} positions)`, tried >= 30 && agree === tried && wins > 5 && wins < tried, [agree, tried, wins]);
  });

  section("Random games", () => {
    const fuzz = Number(process.env.FUZZ) || 300;
    const rng = seeded(9);
    let ok = 0;
    for (let g = 0; g < fuzz; g++) {
      let state = O.initialState(rng), player = 1, turns = 0, fine = true;
      const cards = [...state.c].sort().join();
      while (!O.isOver(state) && turns++ < 2000) {
        const moves = O.getMoves(state, player);
        const next = O.getNextState(state, player, moves[Math.floor(rng() * moves.length)]);
        if (!moves.length || [...next.state.c].sort().join() !== cards || next.state.b.length !== 25) { fine = false; break; }
        ({ state, player } = next);
      }
      if (fine && O.isOver(state)) ok++;
    }
    eq(`games end with a winner and the same five cards (${fuzz} games)`, ok, fuzz);
  });

  {
    /* ---------- the last move, marked on the board ---------- */
    const G = require("../onitama.js");
    let wrong = 0, found = 0, all = 0;
    for (let g = 0; g < 30; g++) {
      const history = [{ state: G.initialState(), player: 1 }];
      for (let k = 0; k < 60; k++) {
        const { state, player } = history[history.length - 1], moves = G.isOver(state) ? [] : G.getMoves(state, player);
        if (!moves.length) break;
        const m = moves[Math.floor(Math.random() * moves.length)], next = G.getNextState(state, player, m);
        history.push(next);
        const last = G.lastMove(history);
        all++;
        if (last === null || !(last.from === m.from && last.to === m.to && last.card === m.card)) wrong++;
        else found++;
      }
    }
    eq("the last move is found in random games", wrong, 0);
    check("every time", found === all, { found, all });
    const start = { state: G.initialState(), player: 1 };
    eq("no last move in a new game", G.lastMove([start]), null);
    eq("or when nothing changed", G.lastMove([start, start]), null);
  }

  done();
})();
