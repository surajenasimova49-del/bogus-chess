/**
 * Bogus Chess — Web Worker for non-blocking AI calculation
 */
import { BogusAI } from './ai-engine.js';

const ai = new BogusAI();

self.onmessage = (event) => {
  const { id, fen, level } = event.data || {};
  try {
    const result = ai.findBestMove(fen, level);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || 'AI xatosi' });
  }
};
