# Decisions

Each entry says what was decided and why. Thresholds were picked from a handful of positions and lichess practice, not tuned on labeled data; the labeled set in `README.md` (Labeling positions) is how they get checked.

## Licensing

- The app is GPLv3 or later. That lets it bundle Pikafish (GPLv3) and ffish, Fairy-Stockfish's JS binding (GPLv3), in the client. Whoever distributes the app ships the full source under the same license.
- The Pikafish net (`pikafish.nnue`) has its own license in `official-pikafish/Networks`, not in the engine repo: legal use only, and no commercial use without permission from the Pikafish team. A free app is fine. A commercial fork must get that permission or swap the net.
- The fallback net is Fairy-Stockfish's xiangqi NNUE, CC0, trained by the same team on the same data. It is slightly weaker and still far above human strength. Switching nets would also mean switching to the Fairy-Stockfish engine, since each net matches its engine's architecture.
- The nets are trained on Pika Xiangqi Zero data under the Open Database License (ODbL). The app credits it.
- The browser entry points of the WASM build are adapted from brianhliou/pikafish-wasm (GPLv3) and credited.
- Puzzle and game databases: only sources whose license allows reuse, with attribution. Strategy articles (xiangqi.com and others) are reference only, never copied.

## Engine

- Pikafish is the engine: far above human strength, correct repetition rules, and a browser build exists. Fairy-Stockfish WASM is the fallback.
- Analysis runs on the device, so there is no analysis server. WASM runs at about 46 to 48% of native speed. One WASM thread with MultiPV 5 reaches depth 17 in 1 s on an M4 and depth 15 in 1 s on a measured mid-range Android phone, far beyond what the 1000 to 2300 audience needs.
- One thread by default. On the phone, 2 threads were no faster than 1 and 4 threads gave the same depth; multi-threaded search is also not reproducible. A "deep analysis" option may use up to 4.
- The net is about 50 MB and does not compress (already zstd). It loads once, is cached for good, and never blocks lessons or puzzles, which ship precomputed analysis. The first download took 40.7 s on the measured phone.
- The net is split into 20 MB parts so every file stays under Cloudflare Pages' 25 MiB limit. The app deploys to GitHub Pages, which cannot set the COOP and COEP headers the threaded build needs, so its service worker (`app/sw.js`) adds them; the demo does the same with `demo/coi-sw.js`.
- `INITIAL_MEMORY` is 128 MB: enough for the 61 MiB net plus hash, and phones kill tabs with large memory use. Speed did not change.
- Native Pikafish at a pinned commit (`scripts/build-pikafish-native.sh`) runs tests and build-time analysis: twice as fast and deterministic with one thread.
- `ucinewgame` before every search. Without it the hash carried over, and the same move graded "Nước tốt" on a fresh engine but "Chưa chính xác" after an earlier analysis.
- A position Pikafish refuses fails the search with its `CRITICAL ERROR` line. Native Pikafish exits on it; the WASM build prints the same line, keeps running and searches the previous position, so the app showed a plausible analysis of the wrong board. The client now stops before `go`, and the engine stays usable.
- `RulesOracle.isLegalFen` also rejects what makes Pikafish exit and ffish accepts: impossible placements, the side not to move in check (facing generals included), and move counters outside Pikafish's ranges.
- Pikafish has no skill level or Elo limit option, so sparring bots need their own weakening (MultiPV plus a capped node count and a random pick weighted by eval loss) or a small built-in engine for the lowest levels.

## Thresholds and why

| Value | Where | Why |
| --- | --- | --- |
| 50 cp | engine verdict: a capture within 50 cp of the best move is `confirmed` | Small enough that a confirmed capture is a real gain, large enough to absorb search noise between lines. |
| Null-move depth 10, extra search capped at depth 12 | engine verdict | The null move answers "would they take it if I passed"; capping the extra search keeps a deep movetime search (WASM) from getting slow. |
| Expected-score drop 0.02 / 0.05 / 0.10 / 0.15 | review: good / inaccuracy / mistake / blunder | lichess's 10/20/30% winning-chance steps on a 0..1 scale. Expected score instead of cp: losing 2 pawns while 9 up changes nothing, losing 2 at level turns a draw into a loss. Not yet checked against Pikafish's WDL model. |
| 20 / 50 / 120 / 250 cp | review fallback | Used when a line has no WDL or the game is decided. |
| Material floor 1 / 1.5 / 3 points, only when cp loss is 50 or more | review: minimum inaccuracy / mistake / blunder | WDL saturates once a game is decided, so every move read as fine; dropping pieces is what a beginner must stop doing. The cp check is needed because the two lines end at different plies, and a piece lost a move earlier otherwise counted against this one. |
| Decided at expected score 0.95, both lines at the same end | review | Only then is WDL saturated. With only the best line decided, a drop from a sure win to a draw graded as good. In a decided game a cp loss alone is at most an inaccuracy. |
| Mate allowed = blunder, mate missed = mistake | review | Walking into a forced mate ends the game; missing one usually still wins. |
| Missed chance: only missed capture or mate, played move within 50 cp of the best move that skips it | review label "Bỏ lỡ cơ hội" instead of "Sai lầm"/"Sai lầm lớn" | A sound developing move that skipped a free pawn read as a big blunder, as if the move itself lost something. Compared with the best other move, not a fixed score, so a move that also threw away a won game keeps its blunder label. The grade is kept so habits and counts still record the missed chance. |
| 50 cp | review: a confirmed capture counts as missed only if it beats the played move by this much | Same scale as the verdict threshold. |
| 30 cp | position notes: other lines this close are "equal alternatives" | Below what a 1500 player can tell apart. |
| 6 plies, grown by 2 past captures up to 10; a trailing capture kept at odd length | PV goals window | Even so the line ends with our move due; grown so the diff does not stop halfway through an exchange. |
| 4 squares | PV goals: control change worth a sentence | Picked from seven opening and three tactical positions. |
| 2 squares | move effects: a move frees a piece | Names the purpose of most opening pawn moves (a soldier off a horse's leg). |
| Piece values: chariot 9, cannon 4.5, horse 4, advisor and elephant 2, soldier 1, crossed soldier 2 | material, goals, review | The common table. No change by game phase yet. |

## Coaching rules learned from bugs

Each rule exists because the first version broke it.

- Winning or losing material is said only from engine verdicts and scores. Static attacks are pseudo-legal, so a pinned piece still "defends"; a detector may say a piece "nhắm" another, never that a capture wins.
- A real threat gets no pawn figure. It is measured after a null move, which hands the opponent two moves in a row: after 1. Pháo 2 bình 5 a pawn threat measured 3.5 pawns. False alarms and traps keep their figure.
- A difference involving a mate score is said as "quyết định ván cờ" or "thua hẳn". The first version printed "lời khoảng 291,2 tốt".
- A refuted capture is a trap only when the position after it scores below equal; otherwise it is a capture that is not the best move. A side that is already lost would see every capture as a trap.
- When the best move leaves a real threat unanswered, the note says so; a beginner would otherwise ask why the piece was not saved.
- A refuted cannon capture of a piece that is not hanging is left out: a defended piece attacked by a dearer piece is normal, and in the start position it added two traps and two false alarms before the first move.
- A pin whose piece can only move along the pinned line restricts nothing and is not mentioned. Uncrossed soldiers on the central file were reported as pinned by the central cannon.
- Chariots on their starting corners count as undeveloped by square; the first version called a corner chariot developed once the piece next to it moved.
- PV goals do not list our own hanging pieces at the end of the line: with our move due they are mostly a reply the line has not reached, and a level opening line showed three of them.
- The opponent's rising control of our half is not a cost of our move: it comes from their development along the line, which a diff of two positions cannot attribute. A fall of 4 or more squares is still a gain.
- A 5-ply endgame line ending in a capture was cut at 4 plies and lost the capture; the window keeps a trailing capture at odd length.
- Notes name pieces ("pháo đỏ") and highlight squares instead of printing coordinates; Vietnamese players do not read "h9". When one note mentions two pieces of the same kind and side, each gets its file from its owner's side ("pháo đỏ cột 2").
- A mating line in a review is told once, as the mate, not again as material lost.
- A move that ends the game is judged by the app's end rules, never by a search of the position after it. The review page failed for good on a 60-move draw: the position after the 120th quiet ply has a counter Pikafish refuses. The engine also sees only a FEN, so the move that completed a threefold repetition out of a won position was graded "Nước tốt". Reviews and the bot now take the game record.

## Open questions

- Are lichess's grade steps right for Pikafish's WDL? Needs real beginner games graded by a strong player.
- Are 50 cp verdicts right for beginners, who may need to hear about smaller gains, or fewer warnings?
- Background notes repeat every move ("Cả hai xe của bạn chưa ra", "Cung còn 0 sĩ"); the app should show them once.
- No strong Vietnamese player has reviewed the wording. Some books write "Binh" for Red's soldier; the coach says "Tốt" for both.
- Detector precision and recall on real games are unknown until the blind labeled set exists.
