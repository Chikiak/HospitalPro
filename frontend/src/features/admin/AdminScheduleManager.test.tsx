import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MockAdapter from 'axios-mock-adapter'
import api from '../../lib/api'
import { resetAdminVerify, verifyAdmin, isAdminVerified } from '../../lib/adminVerify'
import AdminScheduleManager from './AdminScheduleManager'

const CATEGORY_WITH_SCHEDULE = {
    id: 10,
    name: 'Cardiología',
    category_type: 'specialty',
    day_of_week: 1,
    start_time: '08:00',
    turn_duration: 30,
    max_turns_per_block: 1,
    rotation_type: 'fixed',
    rotation_weeks: 1,
    start_date: null,
    deadline_time: null,
    warning_message: null,
}

let mock: MockAdapter

beforeEach(() => {
    // Cada prueba empieza sin ventana de gracia activa.
    resetAdminVerify()
    mock = new MockAdapter(api)
    // El componente carga los horarios al montar.
    mock.onGet('/admin/schedules').reply(200, [CATEGORY_WITH_SCHEDULE])
    // verify-admin está mockeado por defecto (éxito) para no romper HP-08.
    mock.onPost('/auth/verify-admin').reply(200, { message: 'Admin verified' })
})

afterEach(() => {
    mock.restore()
    localStorage.clear()
    vi.restoreAllMocks()
})

describe('AdminScheduleManager - HP-08 desactivación segura', () => {
    it('llama a DELETE /admin/schedules/{id} al desactivar un día que ya existe', async () => {
        const deleteSpy = vi.fn()
        mock.onDelete(/\/admin\/schedules\/\d+/).reply(() => {
            deleteSpy()
            return [200, { message: 'Horario desactivado correctamente' }]
        })

        const adminPasswordProvider = vi.fn().mockResolvedValue('admin-password')

        render(<AdminScheduleManager adminPasswordProvider={adminPasswordProvider} />)

        // Esperar a que cargue la categoría y abrir el editor
        await waitFor(() => screen.getByText(/cardiología/i))
        await userEvent.click(screen.getByText(/cardiología/i))

        await waitFor(() => screen.getByRole('button', { name: /guardar cambios/i }))

        // Desactivar el día (Martes = day 1) desmarcando su checkbox
        const checkbox = await waitFor(() => screen.getByRole('checkbox', { name: /martes/i }))
        fireEvent.click(checkbox)

        await userEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))

        // HP-08: al desactivar debe llamarse DELETE al backend, no ignorarse en silencio
        await waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(1))
    })

    it('informa explícitamente cuando falla la desactivación (error parcial, no silencio)', async () => {
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
        mock.onDelete(/\/admin\/schedules\/\d+/).reply(500, { detail: 'Error del servidor' })

        const adminPasswordProvider = vi.fn().mockResolvedValue('admin-password')

        render(<AdminScheduleManager adminPasswordProvider={adminPasswordProvider} />)

        await waitFor(() => screen.getByText(/cardiología/i))
        await userEvent.click(screen.getByText(/cardiología/i))

        await waitFor(() => screen.getByRole('button', { name: /guardar cambios/i }))

        const checkbox = await waitFor(() => screen.getByRole('checkbox', { name: /martes/i }))
        fireEvent.click(checkbox)

        await userEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))

        // HP-08: error parcial informado explícitamente (no se traga)
        await waitFor(() => expect(alertSpy).toHaveBeenCalled())
        const alertText = alertSpy.mock.calls.map((c) => c[0]).join(' | ')
        expect(alertText).toMatch(/no se pudieron aplicar|horario/i)
        alertSpy.mockRestore()
    })
})

describe('AdminScheduleManager - HP-07 step-up confirmación de administrador', () => {
    it('contraseña incorrecta (401) bloquea la creación de categoría: no se llama POST /admin/categories', async () => {
        const createSpy = vi.fn()
        mock.reset()
        mock.onGet('/admin/schedules').reply(200, [CATEGORY_WITH_SCHEDULE])
        mock.onPost('/auth/verify-admin').reply(401, { detail: 'Credenciales incorrectas' })
        mock.onPost('/admin/categories').reply(() => {
            createSpy()
            return [201, {}]
        })

        const adminPasswordProvider = vi.fn().mockResolvedValue('wrong-password')
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})

        render(<AdminScheduleManager adminPasswordProvider={adminPasswordProvider} />)
        await waitFor(() => screen.getByText(/cardiología/i))

        const nameInput = screen.getByPlaceholderText(/ej\. cardiología/i)
        await userEvent.clear(nameInput)
        await userEvent.type(nameInput, 'Cardiología Prueba')
        await userEvent.click(screen.getByRole('button', { name: /crear/i }))

        await waitFor(() => expect(adminPasswordProvider).toHaveBeenCalled())
        await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
            'Contraseña de administrador incorrecta. La categoría no se creó.'
        ))
        expect(createSpy).not.toHaveBeenCalled()
        alertSpy.mockRestore()
    })

    it('contraseña correcta permite la creación y el payload de escritura no contiene admin_password', async () => {
        let sentBody: Record<string, unknown> | null = null
        mock.reset()
        mock.onGet('/admin/schedules').reply(200, [CATEGORY_WITH_SCHEDULE])
        mock.onPost('/auth/verify-admin').reply(200, { message: 'Admin verified' })
        mock.onPost('/admin/categories').reply((config) => {
            sentBody = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
            return [201, {}]
        })

        const adminPasswordProvider = vi.fn().mockResolvedValue('correct-password')
        render(<AdminScheduleManager adminPasswordProvider={adminPasswordProvider} />)
        await waitFor(() => screen.getByText(/cardiología/i))

        const nameInput = screen.getByPlaceholderText(/ej\. cardiología/i)
        await userEvent.clear(nameInput)
        await userEvent.type(nameInput, 'Cardiología Prueba')
        await userEvent.click(screen.getByRole('button', { name: /crear/i }))

        await waitFor(() => expect(sentBody).not.toBeNull())
        expect(sentBody).toEqual({ category_type: 'specialty', name: 'Cardiología Prueba' })
        expect(sentBody).not.toHaveProperty('admin_password')
    })

    it('contraseña incorrecta (401) al desactivar un horario no llama DELETE /admin/schedules/{id}', async () => {
        const deleteSpy = vi.fn()
        mock.reset()
        mock.onGet('/admin/schedules').reply(200, [CATEGORY_WITH_SCHEDULE])
        mock.onPost('/auth/verify-admin').reply(401, { detail: 'Credenciales incorrectas' })
        mock.onDelete(/\/admin\/schedules\/\d+/).reply(() => {
            deleteSpy()
            return [200, {}]
        })

        const adminPasswordProvider = vi.fn().mockResolvedValue('wrong-password')
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})

        render(<AdminScheduleManager adminPasswordProvider={adminPasswordProvider} />)
        await waitFor(() => screen.getByText(/cardiología/i))
        await userEvent.click(screen.getByText(/cardiología/i))
        await waitFor(() => screen.getByRole('button', { name: /guardar cambios/i }))

        const checkbox = await waitFor(() => screen.getByRole('checkbox', { name: /martes/i }))
        fireEvent.click(checkbox)
        await userEvent.click(screen.getByRole('button', { name: /guardar cambios/i }))

        await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
            'Contraseña de administrador incorrecta. Los cambios no se guardaron.'
        ))
        expect(deleteSpy).not.toHaveBeenCalled()
        alertSpy.mockRestore()
    })
})

describe('adminVerify: ventana de gracia de 5 minutos', () => {
    it('expirada la ventana de 5 min, isAdminVerified devuelve false y se requiere verificar de nuevo', async () => {
        vi.useFakeTimers()
        try {
            vi.setSystemTime(0)
            resetAdminVerify()
            expect(isAdminVerified()).toBe(false)

            await verifyAdmin('pass')
            expect(isAdminVerified()).toBe(true)

            // 6 minutos después: la ventana de gracia de 5 min expiró.
            vi.setSystemTime(6 * 60 * 1000)
            expect(isAdminVerified()).toBe(false)
        } finally {
            vi.useRealTimers()
        }
    })
})
