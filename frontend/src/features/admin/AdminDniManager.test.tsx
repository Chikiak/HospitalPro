import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MockAdapter from 'axios-mock-adapter'
import api from '../../lib/api'
import { resetAdminVerify } from '../../lib/adminVerify'
import AdminDniManager from './AdminDniManager'

let mock: MockAdapter

beforeEach(() => {
    // Cada prueba empieza sin ventana de gracia activa.
    resetAdminVerify()
    mock = new MockAdapter(api)
    // verify-admin está mockeado por defecto (éxito).
    mock.onPost('/auth/verify-admin').reply(200, { message: 'Admin verified' })
    mock.onPost('/admin/allowed-persons').reply(200, { message: 'DNI agregado correctamente' })
})

afterEach(() => {
    mock.restore()
    localStorage.clear()
    vi.restoreAllMocks()
})

describe('AdminDniManager - HP-07 step-up confirmación de administrador', () => {
    it('contraseña incorrecta (401) bloquea el alta de DNI: no se llama POST /admin/allowed-persons', async () => {
        const addSpy = vi.fn()
        mock.reset()
        mock.onPost('/auth/verify-admin').reply(401, { detail: 'Credenciales incorrectas' })
        mock.onPost('/admin/allowed-persons').reply(() => {
            addSpy()
            return [200, {}]
        })

        const adminPasswordProvider = vi.fn().mockResolvedValue('wrong-password')
        render(<AdminDniManager adminPasswordProvider={adminPasswordProvider} />)

        const dniInput = screen.getByPlaceholderText(/ej\. 12345678/i)
        await userEvent.clear(dniInput)
        await userEvent.type(dniInput, '12345678901')

        await userEvent.click(screen.getByRole('button', { name: /agregar dni/i }))

        await waitFor(() => expect(adminPasswordProvider).toHaveBeenCalled())
        await waitFor(() =>
            expect(screen.getByText(/contraseña de administrador incorrecta/i)).toBeInTheDocument()
        )
        expect(addSpy).not.toHaveBeenCalled()
    })

    it('contraseña correcta permite el alta de DNI y el payload no contiene admin_password', async () => {
        let sentBody: Record<string, unknown> | null = null
        mock.reset()
        mock.onPost('/auth/verify-admin').reply(200, { message: 'Admin verified' })
        mock.onPost('/admin/allowed-persons').reply((config) => {
            sentBody = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
            return [200, {}]
        })

        const adminPasswordProvider = vi.fn().mockResolvedValue('correct-password')
        render(<AdminDniManager adminPasswordProvider={adminPasswordProvider} />)

        const dniInput = screen.getByPlaceholderText(/ej\. 12345678/i)
        await userEvent.clear(dniInput)
        await userEvent.type(dniInput, '12345678901')

        const nameInput = screen.getByPlaceholderText(/ej\. juan pérez/i)
        await userEvent.clear(nameInput)
        await userEvent.type(nameInput, 'Juan Pérez')

        await userEvent.click(screen.getByRole('button', { name: /agregar dni/i }))

        await waitFor(() => expect(sentBody).not.toBeNull())
        expect(sentBody).toEqual({ dni: '12345678901', full_name: 'Juan Pérez' })
        expect(sentBody).not.toHaveProperty('admin_password')
    })
})
