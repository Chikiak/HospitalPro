import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MockAdapter from 'axios-mock-adapter'
import api from '../../lib/api'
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
    mock = new MockAdapter(api)
    // El componente carga los horarios al montar.
    mock.onGet('/admin/schedules').reply(200, [CATEGORY_WITH_SCHEDULE])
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
