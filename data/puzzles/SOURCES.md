# Puzzle sources

`puzzles.json` is built by `npm run puzzles:generate` and checked by `npm run puzzles:verify`. Every puzzle, whatever its source, passes the same engine rules (`scripts/puzzles/puzzle-line.ts`): at depth 16 each player move is Pikafish's best and beats the second-best by 200 cp or is the only mating move, each reply is the engine's best, and the line ends in mate or a net material gain of 2 points or more. Solutions in the source collections are never copied; the engine derives every line.

## Online collections (`source.kind: "online"`)

Licensing review done on 2026-12-01. A collection is imported only when its data carries a license compatible with GPL-3.0-or-later (CC0, CC BY, CC BY-SA 4.0, public domain, MIT/BSD/GPL). Each imported puzzle records the collection, record id, pinned URL and license in its `source`.

### Imported

| Collection | What we take | License | Notes |
|---|---|---|---|
| [chuccp/chess-train](https://github.com/chuccp/chess-train) at commit `43cde5c6`, files `packages/content/src/data/tactics.json` and `tactics-extra.json` | FEN of mate-in-one positions, 861 candidates; a spread of the ones that pass verification is kept (the cap is `CHESS_TRAIN_LIMIT` in `generate-puzzles.ts`) | Content dedicated to CC0 1.0 (`licenses/CONTENT-CC0.md`); 773 records are final positions from Ming and Qing manuals (适情雅趣 1570, 橘中秘 1632, 梦入神机, 烂柯神机, 渊深海阁, 竹香斋) and marked public domain | Many records list several winning moves, so only positions with a single mating move survive. |
| [floatai/xiangqibench](https://github.com/floatai/xiangqibench) at commit `59ae55ae`, file `src/xiangqibench/data/cases.jsonl` | FEN of 119 composed endgames (116 from 适情雅趣, 3 Jianghu); every one that passes verification within 6 player moves is kept | Repository under MIT; its data card states the positions are public domain | MIT notice reproduced below. |

### Checked and rejected

| Source | Why it was not imported |
|---|---|
| pychess.org / gbtami/pychess-variants | Code is AGPL-3.0 but the puzzles live in the site's database; no dump and no data license. |
| ianfab/chess-variant-puzzler | GPL-3.0 generator, no data set. Our own generator plays the same role. |
| elephantchess.io (benckx/elephantchess) | Code is GPL-3.0; puzzles come from site games, no public dump or data license. |
| xiangqi.com puzzles | Terms forbid copying and modifying the materials. |
| chessdb.cn | No license stated for the database. |
| xqbase.com, xqdao.com, xqipu.com, dpxq | Digitized classical manuals with no license for the digitization. The classical positions reach us through chess-train and XiangqiBench instead. |
| chasoft/community-xiangqi-games-database (vietcotuong.com) | No LICENSE file; data sourced from dpxq. |
| liudada1980/canju12 | GPL-3.0, but most files are copied from modern books and other apps, which the repository cannot relicense. Its 古谱 files are FEN only and overlap the two imported sets, so nothing was taken. |
| Willam2004/xiangqi (MIT) | 37 pattern lessons in a custom format. Not imported; our composed pattern puzzles cover the same nine patterns. |
| xiokuai/chinese_chess (GPL-3.0) | FEN only; the library layout looks copied from another app and its origin could not be confirmed. |
| xqbase/xqwlight `FUNNY.EPD` (GPL-2.0-or-later) | 239 street endgames, FEN only, too hard for the target rating range. |
| mohitagw15856/chessink (MIT) | Eight studies only. |
| AnNguyen2332/xiangqi-puzzle | MIT repository, but the files are scraped from a third-party site, which the MIT grant does not cover. |
| weiyinfu/xqp, jxsword/qp-corpus, mabuzai/H5-Chinese-Chess and similar repositories | No license. |
| Hugging Face hoduyquocbao/xiangqi-gen6-platinum-dataset | Pattern names do not match the positions. |
| Hugging Face di-zhang-fdu/Chinese-chess | Endgame statistics, not puzzles. |
| Hugging Face ysong18/xiangqi-dataset | CC BY-NC-SA, not GPL-compatible. |
| cotuongviet.com, webcotuong.com, zigavn.com | All rights reserved. Cited below as references for pattern names only; no position copied. |
| Lichess puzzle database (CC0) | Western chess only. |

## Composed puzzles (`source.kind: "composed"`)

`composed-positions.json` holds positions composed for this project. They follow the themes and the final mating geometry described in the references below; no position was copied from them. The generator refuses a composition whose engine solution does not start with the intended move (`first`). Some compositions are mirrored left to right or colour-swapped (Black to move) to give the same idea from another side.

The nine basic mating patterns (sát cục cơ bản), with the reference followed for each:

| Pattern id | Vietnamese | Chinese | Final geometry | Reference |
|---|---|---|---|---|
| `double-cannon` | Trùng pháo | 重炮 | Two cannons on the general's file, the front one is the rear one's screen. | https://zh.wikipedia.org/wiki/%E9%87%8D%E7%82%AE |
| `crouching-horse` | Ngọa tào mã | 卧槽马 | Horse checks from the palace corner point (c8/g8 against e9) while another piece covers the escape. | https://zh.wikipedia.org/wiki/%E5%8D%A7%E6%A7%BD%E9%A9%AC |
| `chariot-cannon` | Xe pháo (Hải để lao nguyệt) | 海底捞月 | The general is off the centre; the chariot checks from the back rank and a cannon guards the escape and the chariot. | https://webcotuong.com/sat-phap-co-tuong-hai-de-lao-nguyet/ |
| `iron-bolt` | Thiết môn thuyên | 铁门栓 | A central cannon pins the centre piece; a chariot or soldier checks next to the general, protected by the own general on that file. | https://webcotuong.com/thiet-mon-thuyen-sat-phap-co-tuong/ |
| `two-chariots` | Song xe thác | 双车错 | One chariot seals the second rank, the other checks on the back rank. | https://webcotuong.com/song-xe-thac-sat-phap-co-tuong/ |
| `horse-cannon` | Mã hậu pháo | 马后炮 | Horse two points in front of the general is both the cannon's screen and the guard of the side squares. | https://zh.wikipedia.org/wiki/%E9%A9%AC%E5%90%8E%E7%82%AE |
| `facing-generals` | Đối diện tiếu (Bạch kiểm tướng) | 对面笑 / 白脸将 | The own general holds the open file; another piece checks from the other side. | https://webcotuong.com/doi-dien-tieu-sat-phap-co-tuong/ |
| `smothered-palace` | Muộn cung | 闷宫 | The general is boxed in by its own advisors; a cannon checks along the back rank over one of them. | https://zh.wikibooks.org/wiki/%E4%B8%AD%E5%9C%8B%E8%B1%A1%E6%A3%8B/%E5%9F%BA%E6%9C%AC%E6%AE%BA%E6%B3%95%E5%88%97%E8%A1%A8 |
| `heart-piercing` | Đại đao oan tâm (Đại đảm xuyên tâm) | 大刀剜心 / 大胆穿心 | A chariot takes the centre advisor on e8; a cannon behind it on the file makes the recapture illegal, a horse covers the rest. | https://webcotuong.com/dai-dam-xuyen-tam-sat-phap-co-tuong/ |

Notes on the names. "Pháo trùng cung" is not a standard term; the cannon mate inside a palace blocked by its own advisors is Muộn cung (闷宫), used here. "Xe pháo" is a family of chariot and cannon mates; Hải để lao nguyệt (海底捞月) is the named member taught to beginners. "Bạch diện tướng" is a common popular name; the Hán-Việt reading of 白脸将 is Bạch kiểm tướng and the book title name is Đối diện tiếu. "Đại đao" refers to Đại đao oan tâm (大刀剜心), the chariot sacrifice on the palace heart. Names follow the Vietnamese book "Sát pháp nhập cục" (table of contents at https://sach.webcotuong.com/pdf-sat-phap-nhap-cuc-sach-co-tuong/) and the Chinese list on zh.wikibooks.

Tactical themes (fork, pin, cannon screen, discovered check, removing the defender, trapped piece) follow the theme definitions at https://lichess.org/training/themes, adapted to xiangqi pieces; the cannon screen follows https://en.wikipedia.org/wiki/Xiangqi.

## Generated puzzles (`source.kind: "generated"`)

`scripts/puzzles/self-play.ts` plays seeded games: Pikafish at depth 10 against Pikafish that picks uniformly among its top five moves at depth 4, after eight random opening plies among the top three. Positions where the side to move has exactly one winning move (best line at least +200 cp and 200 cp above the second, or the only mate) go through the full depth-16 solver. Material-only one-movers are dropped, and within a game a new puzzle must come at least six plies after the previous one. Seeds run from `--seed` (default 1) for `--games` games (default 1000), and every search is depth-limited on a cleared hash with one thread, so the same seeds give the same puzzles. `source.name` records the seed and ply.

## Third-party notices

XiangqiBench data, MIT License:

```
Copyright (c) 2026 FloatAI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

chess-train content: CC0 1.0 Universal, https://creativecommons.org/publicdomain/zero/1.0/. No notice is required; the source is credited per puzzle.
