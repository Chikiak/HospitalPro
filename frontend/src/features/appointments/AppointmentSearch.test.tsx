import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MockAdapter from 'axios-mock-adapter'
import api from '../../lib/api'
import AppointmentSearch from './AppointmentSearch'

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

let mock: MockAdapter

const CATEGORIES = [
  { id: 1, name: 'Cardiología', category_type: 'specialty' },
  { id: 2, name: 'Traumatología', category_type: 'specialty' },
  { id: 3, name: 'Análisis Clínicos', category_type: 'laboratory' },
]

const SLOTS = [
  { slot_datetime: '2026-12-05T10:00:00', category_name: 'Cardiología', category_id: 1 },
  { slot_datetime: '2026-12-06T14:30:00', category_name: 'Cardiología', category_id: 1 },
]

beforeEach(() => {
  mock = new MockAdapter(api)
  mock.onGet('/appointments/categories').reply(200, CATEGORIES)
  mock.onGet('/appointments/slots').reply(200, SLOTS)
})

afterEach(() => {
  mock.restore()
  localStorage.clear()
  vi.restoreAllMocks()
})

const longWaitFor = (cb: Parameters<typeof waitFor>[0]) => waitFor(cb, { timeout: 5000 })

describe('AppointmentSearch', () => {
  it('renders the search component', () => {
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    expect(screen.getByText('Buscar')).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)).toBeInTheDocument()
  })

  it('shows empty state when no search query', () => {
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    expect(screen.getByText(/comience su búsqueda/i)).toBeInTheDocument()
  })

  it('displays suggestions when typing in search field', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })
  })

  it('filters categories based on search query', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Trauma')

    await longWaitFor(() => {
      expect(screen.getByText('Traumatología')).toBeInTheDocument()
      expect(screen.queryByText('Cardiología')).not.toBeInTheDocument()
    })
  })

  it('selects category when clicking on suggestion', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })

    const suggestion = screen.getByRole('button', { name: /Cardiología/i })
    fireEvent.click(suggestion)

    await longWaitFor(() => {
      expect(screen.getByRole('heading', { name: /turnos disponibles/i })).toBeInTheDocument()
    })
  })

  it('shows loading state when fetching slots', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })

    const suggestion = screen.getByRole('button', { name: /Cardiología/i })
    fireEvent.click(suggestion)

    await longWaitFor(() => {
      expect(screen.getByText(/buscando disponibilidad/i)).toBeInTheDocument()
    })
  })

  it('displays only 3 available slots maximum', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })

    const suggestion = screen.getByRole('button', { name: /Cardiología/i })
    fireEvent.click(suggestion)

    await longWaitFor(() => {
      const slots = screen.getAllByText(/turno disponible/i)
      expect(slots.length).toBeLessThanOrEqual(3)
    })
  })

  it('shows category type label in suggestions', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Clínicos')

    await longWaitFor(() => {
      expect(screen.getByText('Laboratorio')).toBeInTheDocument()
    })
  })

  it('hides suggestions when category is selected', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })

    const suggestion = screen.getByRole('button', { name: /Cardiología/i })
    fireEvent.click(suggestion)

    await longWaitFor(() => {
      const allCardiologyElements = screen.getAllByText('Cardiología')
      expect(allCardiologyElements.length).toBe(1)
    })
  })

  it('shows slots as clickable cards', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })

    const suggestion = screen.getByRole('button', { name: /Cardiología/i })
    fireEvent.click(suggestion)

    await longWaitFor(() => {
      const slots = screen.getAllByText(/turno disponible/i)
      expect(slots.length).toBeGreaterThan(0)
    })
  })

  it('clears selected category when search is cleared', async () => {
    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })

    const suggestion = screen.getByRole('button', { name: /Cardiología/i })
    fireEvent.click(suggestion)

    await longWaitFor(() => {
      expect(screen.getByRole('heading', { name: /turnos disponibles/i })).toBeInTheDocument()
    })

    await user.clear(searchInput)

    await longWaitFor(() => {
      expect(screen.queryByRole('heading', { name: /turnos disponibles/i })).not.toBeInTheDocument()
    })
  })
})

describe('HP-10: sin datos mock en producción', () => {
  beforeEach(() => {
    mock = new MockAdapter(api)
  })

  afterEach(() => {
    mock.restore()
  })

  it('muestra error visible cuando falla la API de categorías, sin datos mock', async () => {
    const errorSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mock.onGet('/appointments/categories').reply(500, { detail: 'Error del servidor' })

    render(<AppointmentSearch />, { wrapper: createWrapper() })

    await longWaitFor(() => {
      expect(screen.getByText(/no se pudieron cargar las especialidades/i)).toBeInTheDocument()
    })
    // No debe mostrarse ningún dato mock (Cardiología, Traumatología, etc.)
    expect(screen.queryByText('Cardiología')).not.toBeInTheDocument()
    expect(screen.queryByText('Traumatología')).not.toBeInTheDocument()
    expect(screen.queryByText('Análisis Clínicos')).not.toBeInTheDocument()
    errorSpy.mockRestore()
  })

  it('muestra error visible cuando falla la API de slots, sin datos mock', async () => {
    mock.onGet('/appointments/categories').reply(200, CATEGORIES)
    mock.onGet('/appointments/slots').reply(500, { detail: 'Error del servidor' })

    const user = userEvent.setup()
    render(<AppointmentSearch />, { wrapper: createWrapper() })

    const searchInput = screen.getByPlaceholderText(/buscar especialidad o laboratorio/i)
    await user.type(searchInput, 'Cardio')

    await longWaitFor(() => {
      expect(screen.getByText('Cardiología')).toBeInTheDocument()
    })

    const suggestion = screen.getByRole('button', { name: /Cardiología/i })
    fireEvent.click(suggestion)

    await longWaitFor(() => {
      expect(screen.getByText(/no se pudieron cargar los turnos disponibles/i)).toBeInTheDocument()
    })
    // No debe mostrarse ningún slot mock (enero 2026)
    expect(screen.queryByText(/turno disponible/i)).not.toBeInTheDocument()
  })
})
