import { describe, expect, it } from 'vitest'

describe('localStorage en el entorno de prueba', () => {
  it('está disponible y permite leer, escribir y eliminar valores', () => {
    localStorage.setItem('clave-prueba', 'valor-prueba')
    expect(localStorage.getItem('clave-prueba')).toBe('valor-prueba')
    expect(localStorage.length).toBe(1)
    localStorage.removeItem('clave-prueba')
    expect(localStorage.getItem('clave-prueba')).toBeNull()
    localStorage.clear()
    expect(localStorage.length).toBe(0)
  })
})
