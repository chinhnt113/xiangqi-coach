import { describe, expect, it } from 'vitest';
import { START_FEN, createGame, playMove, playMoves, resign, undo } from '../../src/game/game-record.js';
import { positionKey } from '../../src/game/game-status.js';

// Lone black general on d9; one red chariot. Red general on e0 keeps the black general off the e-file.
const CHARIOT_B0 = '3k5/9/9/9/9/9/9/9/9/1R2K4 w - - 0 1';
// Black general on e9 and a red chariot on a4; the red general on f0 keeps the black general off the f-file.
const PERPETUAL_START = '4k4/9/9/9/9/R8/9/9/9/5K3 w - - 0 1';

describe('createGame', () => {
  it('starts from the standard position by default', () => {
    const game = createGame();
    expect(game.fen).toBe(START_FEN);
    expect(game.startFen).toBe(START_FEN);
    expect(game.sideToMove).toBe('red');
    expect(game.inCheck).toBe(false);
    expect(game.legalMoves).toHaveLength(44);
    expect(game.plies).toEqual([]);
    expect(game.status).toEqual({ result: 'ongoing', reason: null });
  });

  it('accepts a two-field FEN and stores the canonical six-field form', () => {
    expect(createGame('3k5/9/9/9/9/9/9/9/9/1R2K4 w').fen).toBe(CHARIOT_B0);
  });

  it('rejects positions a game cannot start from', () => {
    expect(() => createGame('not a fen')).toThrow();
    // Facing generals: the side not to move is in check.
    expect(() => createGame('4k4/9/9/9/9/9/9/9/9/4K4 w')).toThrow(/not to move is in check/);
    // A black elephant on c7 can never get there.
    expect(() => createGame('4k4/9/2b6/9/9/9/9/9/9/3K5 w')).toThrow(/elephant cannot stand on c7/);
    expect(() => createGame('3k5/9/9/9/9/9/9/9/9/1R2K4 w - - 120 80')).toThrow(/halfmove clock/);
  });
});

describe('playMove', () => {
  it('applies a legal move and records it', () => {
    const game = playMove(createGame(), 'h2e2');
    expect(game.sideToMove).toBe('black');
    expect(game.fen).toBe('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b - - 1 1');
    expect(game.plies).toHaveLength(1);
    expect(game.plies[0]).toMatchObject({ move: 'h2e2', side: 'red', captured: null, givesCheck: false });
  });

  it('records captures and checks', () => {
    // The chariot takes the soldier on d4 and checks the general on d9 along the open d-file.
    const game = playMove(createGame('3k5/9/9/9/9/3p5/9/9/9/3RK4 w'), 'd0d4');
    expect(game.plies[0]).toMatchObject({ captured: { side: 'black', kind: 'soldier' }, givesCheck: true });
    expect(game.inCheck).toBe(true);
    expect(game.board.halfmoveClock).toBe(0);
  });

  it('rejects illegal and malformed moves without changing the game', () => {
    const game = createGame();
    expect(() => playMove(game, 'a0a5')).toThrow(/Illegal move "a0a5"/);
    expect(() => playMove(game, 'h2e2x')).toThrow(/Illegal move/);
    expect(() => playMove(game, 'h7e7')).toThrow(/Illegal move/); // Black's move on Red's turn
    expect(game.plies).toHaveLength(0);
  });
});

describe('game end', () => {
  it('ends in checkmate when the side to move is in check with no legal move', () => {
    const game = playMove(createGame(CHARIOT_B0), 'b0d0');
    expect(game.inCheck).toBe(true);
    expect(game.status).toEqual({ result: 'red_wins', reason: 'checkmate' });
    expect(game.legalMoves).toEqual([]);
    expect(() => playMove(game, 'd9d8')).toThrow(/Game is over/);
  });

  it('gives the win to the side that leaves the opponent without a legal move, even without check', () => {
    // Chariot a7-a8 covers d8; e9 faces the red general. Black is not in check but cannot move.
    const game = playMove(createGame('3k5/9/R8/9/9/9/9/9/9/4K4 w'), 'a7a8');
    expect(game.inCheck).toBe(false);
    expect(game.status).toEqual({ result: 'red_wins', reason: 'no_legal_moves' });
  });

  it('draws when a position occurs for the third time', () => {
    const cycle = ['h0g2', 'h9g7', 'g2h0', 'g7h9'];
    const almost = playMoves(createGame(), [...cycle, ...cycle.slice(0, 3)]);
    expect(almost.status.result).toBe('ongoing');
    const game = playMove(almost, 'g7h9');
    expect(positionKey(game.fen)).toBe(positionKey(START_FEN));
    expect(game.status).toEqual({ result: 'draw', reason: 'repetition' });
    expect(game.legalMoves).toEqual([]);
  });

  it('makes the side that checked on every move of the cycle lose', () => {
    // Red checks with the chariot on every move; Black's general shuffles between e9 and d9.
    const moves = ['a4e4', 'e9d9', 'e4d4', 'd9e9', 'd4e4', 'e9d9', 'e4d4', 'd9e9'];
    const almost = playMoves(createGame(PERPETUAL_START), moves);
    expect(almost.plies.filter((ply) => ply.side === 'red').every((ply) => ply.givesCheck)).toBe(true);
    expect(almost.status.result).toBe('ongoing');
    // The position after a4e4 appears for the third time.
    expect(playMove(almost, 'd4e4').status).toEqual({ result: 'black_wins', reason: 'perpetual_check' });
  });

  it('draws after 60 moves without a capture', () => {
    const game = playMove(createGame('3k5/9/9/9/9/9/9/9/9/R3K4 w - - 118 80'), 'a0a1');
    expect(game.status.result).toBe('ongoing');
    expect(playMove(game, 'd9d8').status).toEqual({ result: 'draw', reason: 'sixty_move_rule' });
  });

  it('prefers checkmate over the 60-move draw on the same move', () => {
    const game = playMove(createGame('3k5/9/9/9/9/9/9/9/9/1R2K4 w - - 119 80'), 'b0d0');
    expect(game.status).toEqual({ result: 'red_wins', reason: 'checkmate' });
  });

  it('lets either side resign', () => {
    const game = createGame();
    expect(resign(game, 'red').status).toEqual({ result: 'black_wins', reason: 'resignation' });
    const resigned = resign(game, 'black');
    expect(resigned.status).toEqual({ result: 'red_wins', reason: 'resignation' });
    expect(resigned.resignedBy).toBe('black');
    expect(resigned.legalMoves).toEqual([]);
    expect(() => resign(resigned, 'red')).toThrow(/Game is over/);
  });
});

describe('undo', () => {
  it('takes back one or two plies', () => {
    const start = createGame();
    const game = playMoves(start, ['h2e2', 'h9g7']);
    expect(undo(game).fen).toBe(playMove(start, 'h2e2').fen);
    const back = undo(game, 2);
    expect(back.fen).toBe(start.fen);
    expect(back.legalMoves).toEqual(start.legalMoves);
    expect(back.plies).toEqual([]);
    expect(game.plies).toHaveLength(2); // the input is not mutated
  });

  it('reopens a finished game and clears a resignation', () => {
    const mated = playMove(createGame(CHARIOT_B0), 'b0d0');
    expect(undo(mated).status.result).toBe('ongoing');
    const resigned = resign(playMove(createGame(), 'h2e2'), 'black');
    const back = undo(resigned);
    expect(back.resignedBy).toBeNull();
    expect(back.status.result).toBe('ongoing');
  });

  it('rejects taking back more plies than were played', () => {
    const game = playMove(createGame(), 'h2e2');
    expect(() => undo(game, 2)).toThrow(RangeError);
    expect(() => undo(game, 0)).toThrow(RangeError);
    expect(() => undo(game, 1.5)).toThrow(RangeError);
  });
});
