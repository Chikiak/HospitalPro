import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import MockAdapter from 'axios-mock-adapter'
import api from '../lib/api'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '../context/AuthContext'
import Dashboard from './Dashboard'

let mock: MockAdapter
let queryClient: QueryClient

const storeUser = (role: 'doctor' | 'admin' | 'staff' | 'patient') => {
  localStorage.setItem('access_token', 'test-token')
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 1, dni: 'DNI-' + role, full_name: 'Usuario ' + role, role, is_active: true }),
  )
}

const renderDashboard = () =>
  render(
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Dashboard />
        </AuthProvider>
      </QueryClientProvider>
    </BrowserRouter>,
  )

beforeEach(() => {
  mock = new MockAdapter(api)
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  localStorage.clear()
})

afterEach(() => {
  mock.restore()
  localStorage.clear()
})

describe('Dashboard - estados vacíos por rol (HP-06)', () => {
  it('doctor sin asignación muestra "Sin pacientes asignados" y no "No hay turnos para hoy"', async () => {
    storeUser('doctor')
    // GET /appointments/all devuelve [] a un doctor: sin relación médico-paciente modelada.
    mock.onGet('/appointments/all').reply(200, [])

    renderDashboard()

    await waitFor(() =>
      expect(screen.getByText(/Sin pacientes asignados/i)).toBeInTheDocument(),
    )
    expect(
      screen.queryByText(/No hay turnos para hoy/i),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText(/asignación médico-paciente aún no está modelada/i),
    ).toBeInTheDocument()
  })

  it('admin con agenda vacía muestra "No hay turnos para hoy"', async () => {
    storeUser('admin')
    mock.onGet('/appointments/all').reply(200, [])

    renderDashboard()

    await waitFor(() =>
      expect(screen.getByText(/No hay turnos para hoy/i)).toBeInTheDocument(),
    )
    expect(screen.queryByText(/Sin pacientes asignados/i)).not.toBeInTheDocument()
  })

  it('staff con agenda vacía muestra "No hay turnos para hoy"', async () => {
    storeUser('staff')
    mock.onGet('/appointments/all').reply(200, [])

    renderDashboard()

    await waitFor(() =>
      expect(screen.getByText(/No hay turnos para hoy/i)).toBeInTheDocument(),
    )
  })

  it('doctor con turnos de hoy los lista en la tabla y no muestra estado vacío', async () => {
    storeUser('doctor')
    mock.onGet('/appointments/all').reply(200, [
      {
        id: '1',
        patient_name: 'Paciente Uno',
        specialty: 'Cardiología',
        appointment_date: new Date().toISOString(),
        status: 'scheduled',
      },
    ])

    renderDashboard()

    await waitFor(() => expect(screen.getByText(/Paciente Uno/i)).toBeInTheDocument())
    expect(screen.queryByText(/Sin pacientes asignados/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/No hay turnos para hoy/i)).not.toBeInTheDocument()
  })
})
