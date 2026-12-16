import { Player } from './player.js';

export const version = '1.0.0';

export function create(options) {
  return new Player(options);
}
