# Research summary

Condensed from the November 2026 research and the engine and fact sheet spikes that preceded this repository. Decisions that came out of it are in [decisions.md](decisions.md).

## The gap

Existing xiangqi apps give engine moves, hint buttons, puzzles and annotated books. PVXiangqi has a tutor whose hints show moves, not reasons; Xiangqi.com has static lessons in English; Vietnamese apps (Cờ Tướng và Cờ Thế, SW Cờ Tướng AI) review games with an engine but explain no concepts. None explains plans, control and traps in Vietnamese. DecodeChess does this for western chess (threats, good moves, plans, concepts, 5 to 10 key moments per game) and is the closest product reference.

## The core problem

An engine knows the best move but says only numbers and lines. A learner needs sentences that each map to a computable fact: an evaluation, a pin, a file, a threat found by search. If a sentence cannot be traced to a computed fact, the app should not say it.

Research from 2024 to 2026 agrees on one design: the engine decides what is true, deterministic code extracts named concepts, and an LLM, if any, only phrases those facts. Letting an LLM analyse the board alone produced wrong claims: one 2026 study measured 22% incorrect sub-claims for a frontier model without tools and over 40% for smaller models. Concept-guided commentary fixed many errors that scalar evaluation alone left in; splitting commentary into atomic claims and checking each against engine and board tools catches fluent but false text that LLM judges rate highly. A free app with no backend cannot pay for LLM calls anyway, so templates are the explainer.

## Concepts the app must recognise

- Position: material, general safety (advisors, elephants, attackers near the palace, open lines, facing generals), piece activity (undeveloped chariots, blocked horse legs), soldiers across the river.
- Moves: classified by diffing the facts before and after (develop, attack, defend, exchange) and graded by evaluation loss.
- Goals: the hardest part. Two layers: plans authored per opening family by a strong player, and short-term goals computed from the engine's main line by diffing the facts 6 to 10 plies ahead.
- Control: attack maps per square, with cannons attacking through a screen and horses blocked at the leg.
- Traps and tactics: cannon screen tricks, discovered attacks and checks, double attacks, central-file pins, horse-leg blocks, sacrifices that open the palace, the nine named mating patterns (Bạch diện tướng, Thiết môn xuyên, Song xa, Ngọa tào mã, Mã hậu pháo, Trùng pháo, Muộn cung pháo, Quải giác mã, Song mã), and opening traps.
- Honesty rule: a threat the engine refutes is suppressed or explained with its refutation, never shown as real.

## Teaching design

Showing the best move trains dependency. These mechanics make the player produce the idea:

1. Predict before reveal: ask "Đối phương đang đe dọa gì?" before showing the analysis. Threat awareness transfers best.
2. Hint ladder: concept, then area, then piece, then the move. The rung a player needed measures understanding better than solved or not.
3. Goal first, then move: pick a goal from options derived from the fact sheet, then find a move that serves it.
4. Refute the natural mistake with its line on the board.
5. Game review by key moments, picked by evaluation swing, each linked to the concept missed.
6. Explanation depth by level: one idea for beginners, a short line for intermediates, MultiPV comparison for advanced players.
7. Spaced repetition for discrete knowledge (mates, opening lines, traps) and the player's own mistakes.
8. Curriculum as a concept graph: rules, basic mates, tactics, opening principles, opening systems, middlegame plans, endgames.

The game review in `src/coach` follows point 5 with one addition from the spike: each mistake comes with the question that would have caught it ("Đối phương đang dọa ăn quân nào của mình?"), and recurring mistakes become habits to practise.

## Audience bands

Chess Elo does not transfer to xiangqi and no amateur grading system was found, so the app keeps its own Glicko-2 rating. Below about 2000 the gap is mostly blunder frequency and clean calculation; planning matters from about 1500; endgame technique and judgment above 2000. These come from chess coaches and forums and one Chinese training article, so they are informed opinion.

| Band (chess-equivalent) | Main skill | Content |
| --- | --- | --- |
| A: 1000 to 1300 | Stop giving pieces away | Blunder-check routine, cannon screens, horse legs, facing generals, the nine named mates, one opening per side |
| B: 1300 to 1700 | Tactics and short calculation | Double attacks, central-file pins, discovered checks, sacrifices, 2 to 3 move calculation, basic mates with helpers |
| C: 1700 to 2000 | Plans and deeper calculation | Candidate moves, 4 to 6 ply calculation, middlegame plans, 2 to 3 opening systems, 20 to 30 practical endgames |
| D: 2000 to 2300 | Judgment and technique | Positional evaluation, prophylaxis, trading into won endgames, defence, the remaining practical endgames |

Bands A and B rest on tactics and named patterns, which detectors handle well. Bands C and D need authored content from a strong player, and nobody reaches 2000 from lessons alone: the app must make playing and reviewing many games cheap.

## Engine delivery

Measured in the WASM spike (Pikafish commit `0e96399`, net from `master-net`, 50,308,806 bytes):

| Test | M4 WASM | M4 native | Android phone WASM |
| --- | --- | --- | --- |
| Start position to depth 18, 1 thread | 663 ms | 320 ms | 2.8 s |
| Middlegame 1 s, MultiPV 5, 1 thread | depth 17 | depth 19 | depth 15 |
| Middlegame 3 s, MultiPV 5, 1 thread | depth 20 | depth 22 | depth 17 |
| First load with net download | 6.0 s | | 40.7 s |

The fact sheet costs about 0.4 s per position at depth 14 native on one thread; a game review about 0.15 s per move at depth 12. WASM runs at half native speed and the measured phone ran 3 to 6 times slower than WASM on the M4, so expect roughly 2.5 to 5 s per fact sheet at depth 14 on that phone: fine for a review in the background, too slow to wait for.

Sparring bots: Pikafish has no skill level or Elo option. Weaken it with MultiPV, a node limit and a random pick weighted by evaluation loss, and use a small built-in engine for the lowest levels, which also spares beginners the 50 MB download. Human-like bots in the Maia style need a large corpus of rated human games, which xiangqi lacks.

## Data sources

| Need | Source | Notes |
| --- | --- | --- |
| Opening and endgame lookups | chessdb.cn Xiangqi Cloud Database API | Engine-built, not open source; terms and rate limits unconfirmed |
| Games | community-xiangqi-games-database (vietcotuong.com), wukong-x PGN, 01xq.com | Licenses mostly unconfirmed |
| Puzzles | Generated from games: positions with one winning move, tagged by the detectors | The method lichess uses for chess |
| Strategy text | xiangqi.com articles | Copyrighted: reference only |

## Open questions

- iPhone Safari speed and memory, and low-end Android with 4 GB RAM or less: not measured.
- Licenses of the open game databases and the chessdb.cn terms.
- Who writes and reviews the content for bands C and D, and who labels the validation positions.
- Whether threaded WASM works inside a Capacitor or WebView wrapper, if the app ever ships to stores.
