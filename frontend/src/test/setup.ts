import { expect, afterEach, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import * as matchers from '@testing-library/jest-dom/matchers';

expect.extend(matchers);

afterEach(() => {
  cleanup();
});

// --localstorage-file respalda localStorage con un único fichero SQLite
// compartido por todos los workers y archivos de prueba. Limpiarlo al inicio
// de cada prueba recupera el aislamiento que daba el polyfill en memoria.
// Algunos archivos sustituyen localStorage por un mock sin `clear`
// (p. ej. Profile.test.tsx); ese mock es independiente, así que solo se limpia
// cuando el método existe.
beforeEach(() => {
  if (typeof localStorage.clear === 'function') {
    localStorage.clear()
  }
})
