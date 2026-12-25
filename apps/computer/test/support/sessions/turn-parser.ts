import { parseTurn } from '../../../src/turns/input/turn-frame.ts';

export function parseComputerTurn(value: Record<string, unknown>) {
  return parseTurn(value);
}
