import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import api from '../lib/api'
import RegisterStep2 from './RegisterStep2'

// Mock the API module
vi.mock('../lib/api', () => ({
  default: {
    patch: vi.fn(),
  },
}))

// Mock useNavigate from react-router-dom
const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

describe('RegisterStep2', () => {
  it('renders the medical history form', () => {
    render(
      <BrowserRouter>
        <RegisterStep2 />
      </BrowserRouter>
    )

    // Check for main heading
    expect(screen.getByText(/información médica/i)).toBeInTheDocument()

    // Check for form fields
    expect(screen.getByText(/antecedentes de enfermedades crónicas/i)).toBeInTheDocument()
    const allergyElements = screen.getAllByText(/alergias a medicamentos/i)
    expect(allergyElements.length).toBeGreaterThan(0)
    expect(screen.getByText(/otros datos de interés/i)).toBeInTheDocument()

    // Check for submit button
    expect(screen.getByRole('button', { name: /completar registro/i })).toBeInTheDocument()
  })

  it('displays step indicator', () => {
    render(
      <BrowserRouter>
        <RegisterStep2 />
      </BrowserRouter>
    )

    expect(screen.getByText(/paso 2: historial médico/i)).toBeInTheDocument()
  })

  it('has skip link', () => {
    render(
      <BrowserRouter>
        <RegisterStep2 />
      </BrowserRouter>
    )

    expect(screen.getByText(/omitir este paso por ahora/i)).toBeInTheDocument()
  })
})

describe('HP-09: no expone datos médicos ni errores de Axios en consola', () => {
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

  beforeEach(() => {
    localStorage.setItem(
      'user',
      JSON.stringify({ id: 7, dni: '12345678', full_name: 'Paciente Prueba', role: 'patient', is_active: true }),
    )
  })

  afterEach(() => {
    logSpy.mockClear()
    errorSpy.mockClear()
    localStorage.clear()
  })

  afterAll(() => {
    logSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('no escribe el payload médico en console.log al guardar el historial', async () => {
    vi.mocked(api.patch).mockResolvedValueOnce({} as never)
    const user = userEvent.setup()
    render(
      <BrowserRouter>
        <RegisterStep2 />
      </BrowserRouter>,
    )

    fireEvent.change(screen.getByPlaceholderText(/diabetes/i), { target: { value: 'Diabetes tipo 2' } })
    await user.click(screen.getByRole('button', { name: /completar registro/i }))

    await waitFor(() => {
      expect(screen.getByText(/guardada correctamente/i)).toBeInTheDocument()
    })

    const logged = logSpy.mock.calls.flat().join(' ')
    expect(logged).not.toMatch(
      /chronic_diseases|medication_allergies|other_information|Diabetes tipo 2|Saving medical history|medical history data/,
    )
  })

  it('no escribe el error Axios completo en console.error al fallar el guardado', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce({
      response: { status: 400, data: { detail: 'Historial inválido' } },
      config: { headers: { Authorization: 'Bearer token-privado-de-prueba' } },
    } as never)
    const user = userEvent.setup()
    render(
      <BrowserRouter>
        <RegisterStep2 />
      </BrowserRouter>,
    )

    fireEvent.change(screen.getByPlaceholderText(/diabetes/i), { target: { value: 'Diabetes tipo 2' } })
    await user.click(screen.getByRole('button', { name: /completar registro/i }))

    await waitFor(() => {
      expect(screen.getByText(/Historial inválido/i)).toBeInTheDocument()
    })

    await new Promise((resolve) => setTimeout(resolve, 0))
    const errored = errorSpy.mock.calls.flat().join(' ')
    expect(errored).not.toMatch(
      /Authorization|Bearer|token-privado|config|response|Medical history update error details/,
    )
  })
})
