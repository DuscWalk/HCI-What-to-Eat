import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetRemovals } from '../candidateUndo';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetRemovals();
});
