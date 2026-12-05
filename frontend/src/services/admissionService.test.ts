import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import MockAdapter from 'axios-mock-adapter'
import api from '../lib/api'
import {
  submitAdmission,
  updateOwnIdentity,
  AdmissionServiceError,
  extractErrorDetail,
  type AdmissionPayload,
} from './admissionService'

const PATIENT_ID = 42

const basePayload: AdmissionPayload = {
  identification: {
    dni: '12345678901',
    firstName: 'Juan',
    lastName: 'Pérez',
    dateOfBirth: '1990-01-01',
    phone: '3001234567',
  },
  vitals: {
    temperature: 36.5,
    heartRate: 70,
    bloodPressureSystolic: 120,
    bloodPressureDiastolic: 80,
    oxygenSaturation: 98,
    weight: 70,
  },
  medicalHistory: {
    chronicDiseases: ['Diabetes'],
    allergies: ['Penicilina'],
    currentMedications: 'Metformina 500',
    symptoms: 'Dolor abdominal leve',
    emergencyContact: '3009876543',
  },
}

/** Serializa de forma segura los argumentos de una llamada a consola.
 * Nunca usa solo `args.join(' ')` (oculta objetos como "[object Object]").
 * Maneja referencias circulares sin lanzar.
 */
const serializeConsoleArgs = (args: unknown[]): string => {
  const seen = new WeakSet<object>()
  return args
    .map((arg) => {
      const stringify = (value: unknown): string => {
        if (value === null || value === undefined) {
          return String(value)
        }
        if (typeof value !== 'object') {
          return String(value)
        }
        if (seen.has(value as object)) {
          return '[Circular]'
        }
        seen.add(value as object)
        try {
          return JSON.stringify(value)
        } catch {
          return String(value)
        }
      }
      return stringify(arg)
    })
    .join(' ')
}

describe('admissionService', () => {
  let mock: MockAdapter

  beforeEach(() => {
    mock = new MockAdapter(api)
    localStorage.clear()
    localStorage.setItem('access_token', 'test-token-123')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
  })

  afterEach(() => {
    mock.restore()
    vi.restoreAllMocks()
  })

  it('envía payload válido a PATCH /patients/{id}/medical-history con cuerpo snake_case y token Bearer', async () => {
    const expectedBody = {
      medical_history: {
        phone: '3001234567',
        date_of_birth: '1990-01-01',
        emergency_contact: '3009876543',
        symptoms: 'Dolor abdominal leve',
        current_medications: 'Metformina 500',
        chronic_diseases: ['Diabetes'],
        allergies: ['Penicilina'],
        vitals: {
          temperature: 36.5,
          heart_rate: 70,
          blood_pressure_systolic: 120,
          blood_pressure_diastolic: 80,
          oxygen_saturation: 98,
          weight: 70,
        },
      },
      allergies: 'Penicilina',
    }

    mock.onPatch(`/patients/${PATIENT_ID}/medical-history`).reply((config) => {
      expect(config.headers?.Authorization).toBe('Bearer test-token-123')
      expect(JSON.parse(config.data as string)).toEqual(expectedBody)
      return [200, { ok: true, patient_id: PATIENT_ID }]
    })

    const result = await submitAdmission(PATIENT_ID, basePayload)

    expect(result.ok).toBe(true)
    expect(result.patient_id).toBe(PATIENT_ID)
  })

  it('omite current_medications cuando es undefined y envía allergies: []', async () => {
    const payloadWithoutMedications: AdmissionPayload = {
      ...basePayload,
      medicalHistory: {
        ...basePayload.medicalHistory,
        currentMedications: undefined,
        allergies: [],
      },
    }

    const expectedBody = {
      medical_history: {
        phone: '3001234567',
        date_of_birth: '1990-01-01',
        emergency_contact: '3009876543',
        symptoms: 'Dolor abdominal leve',
        chronic_diseases: ['Diabetes'],
        allergies: [],
        vitals: {
          temperature: 36.5,
          heart_rate: 70,
          blood_pressure_systolic: 120,
          blood_pressure_diastolic: 80,
          oxygen_saturation: 98,
          weight: 70,
        },
      },
      allergies: '',
    }

    mock.onPatch(`/patients/${PATIENT_ID}/medical-history`).reply((config) => {
      expect(JSON.parse(config.data as string)).toEqual(expectedBody)
      return [200, { ok: true, patient_id: PATIENT_ID }]
    })

    const result = await submitAdmission(PATIENT_ID, payloadWithoutMedications)

    expect(result.ok).toBe(true)
    expect(result.patient_id).toBe(PATIENT_ID)
  })

  it('maneja error 401 con AdmissionServiceError', async () => {
    mock.onPatch(`/patients/${PATIENT_ID}/medical-history`).reply(401, {
      detail: 'Token expirado',
    })

    await expect(submitAdmission(PATIENT_ID, basePayload)).rejects.toMatchObject({
      status: 401,
      name: 'AdmissionServiceError',
    })
  })

  it('maneja error 422 con detail como string', async () => {
    mock.onPatch(`/patients/${PATIENT_ID}/medical-history`).reply(422, {
      detail: 'Clave desconocida en medical_history',
    })

    try {
      await submitAdmission(PATIENT_ID, basePayload)
      expect(true).toBe(false) // no debería llegar
    } catch (error) {
      expect(error).toBeInstanceOf(AdmissionServiceError)
      expect((error as AdmissionServiceError).status).toBe(422)
      expect((error as AdmissionServiceError).detail).toBe(
        'Clave desconocida en medical_history',
      )
    }
  })

  it('maneja error 422 real de FastAPI (array de errores Pydantic) sin filtrar input en el detail', async () => {
    mock.onPatch(`/patients/${PATIENT_ID}/medical-history`).reply(422, {
      detail: [
        {
          type: 'extra_forbidden',
          loc: ['body', 'medical_history', 'clave_x'],
          msg: 'Extra inputs are not permitted',
          input: '3001234567',
        },
      ],
    })

    try {
      await submitAdmission(PATIENT_ID, basePayload)
      expect(true).toBe(false) // no debería llegar
    } catch (error) {
      expect(error).toBeInstanceOf(AdmissionServiceError)
      expect((error as AdmissionServiceError).status).toBe(422)
      const detail = (error as AdmissionServiceError).detail
      expect(typeof detail).toBe('string')
      expect(detail).toContain('Extra inputs are not permitted')
      // No debe filtrar el valor de `input` (phone / emergency_contact).
      expect(detail).not.toContain('3001234567')
    }
  })

  it('extractErrorDetail devuelve undefined para datos sin forma conocida', () => {
    expect(extractErrorDetail(undefined)).toBeUndefined()
    expect(extractErrorDetail(null)).toBeUndefined()
    expect(extractErrorDetail('solo un string')).toBeUndefined()
    expect(extractErrorDetail({})).toBeUndefined()
    expect(extractErrorDetail({ detalle: 'x' })).toBeUndefined()
  })

  it('extractErrorDetail une loc y msg y nunca incluye input', () => {
    const data = {
      detail: [
        {
          type: 'extra_forbidden',
          loc: ['body', 'medical_history', 'phone'],
          msg: 'Extra inputs are not permitted',
          input: '3001234567',
        },
        {
          type: 'missing',
          loc: ['body', 'date_of_birth'],
          msg: 'Field required',
          input: NoneSentinel(),
        },
      ],
    }
    const detail = extractErrorDetail(data)
    expect(typeof detail).toBe('string')
    expect(detail).toContain('body.medical_history.phone: Extra inputs are not permitted')
    expect(detail).toContain('body.date_of_birth: Field required')
    expect(detail).not.toContain('3001234567')
  })

  it('maneja error 500 con mensaje genérico', async () => {
    mock.onPatch(`/patients/${PATIENT_ID}/medical-history`).reply(500)

    try {
      await submitAdmission(PATIENT_ID, basePayload)
      expect(true).toBe(false)
    } catch (error) {
      expect(error).toBeInstanceOf(AdmissionServiceError)
      expect((error as AdmissionServiceError).status).toBe(500)
    }
  })

  it('no escribe secretos (phone, emergency_contact) en logs', async () => {
    const errorSpy = vi.spyOn(console, 'error')
    const logSpy = vi.spyOn(console, 'log')
    const warnSpy = vi.spyOn(console, 'warn')
    const infoSpy = vi.spyOn(console, 'info')

    mock.onPatch(`/patients/${PATIENT_ID}/medical-history`).reply(500)

    try {
      await submitAdmission(PATIENT_ID, basePayload)
    } catch {
      // esperado
    }

    const loggedText = [
      ...errorSpy.mock.calls,
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...infoSpy.mock.calls,
    ]
      .map((args) => serializeConsoleArgs(args))
      .join(' ')

    expect(loggedText).not.toContain('3001234567')
    expect(loggedText).not.toContain('3009876543')
    expect(loggedText).not.toContain(basePayload.identification.phone)
    expect(loggedText).not.toContain(basePayload.medicalHistory.emergencyContact)
  })

  it('updateOwnIdentity envía PATCH /auth/users/me con dni y full_name y retorna 200', async () => {
    mock.onPatch('/auth/users/me').reply((config) => {
      expect(JSON.parse(config.data as string)).toEqual({
        dni: '60000000203',
        full_name: 'Ana López Casada',
      })
      return [
        200,
        { id: 7, dni: '60000000203', full_name: 'Ana López Casada', role: 'patient', is_active: true },
      ]
    })

    const result = await updateOwnIdentity({
      dni: '60000000203',
      firstName: 'Ana',
      lastName: 'López Casada',
    })

    expect(result.ok).toBe(true)
    expect(result.dni).toBe('60000000203')
    expect(result.full_name).toBe('Ana López Casada')
  })

  it('updateOwnIdentity envía solo los campos que se proporcionan (dni sin nombre)', async () => {
    mock.onPatch('/auth/users/me').reply((config) => {
      const body = JSON.parse(config.data as string)
      expect(body.dni).toBe('60000000203')
      expect(body.full_name).toBeUndefined()
      return [200, { id: 7, dni: '60000000203', role: 'patient', is_active: true }]
    })

    const result = await updateOwnIdentity({ dni: '60000000203' })
    expect(result.ok).toBe(true)
    expect(result.dni).toBe('60000000203')
  })

  it('updateOwnIdentity 409 (identidad ya verificada) lanza AdmissionServiceError con detail del servidor', async () => {
    mock.onPatch('/auth/users/me').reply(409, {
      detail: 'No se puede modificar la identidad de un usuario cuya identidad ya está verificada',
    })

    try {
      await updateOwnIdentity({ dni: '60000000203' })
      expect(true).toBe(false) // no debería llegar
    } catch (error) {
      expect(error).toBeInstanceOf(AdmissionServiceError)
      expect((error as AdmissionServiceError).status).toBe(409)
      expect((error as AdmissionServiceError).detail).toContain('ya está verificada')
    }
  })

  it('updateOwnIdentity 409 (DNI de usuario validado) lanza AdmissionServiceError con detail claro', async () => {
    mock.onPatch('/auth/users/me').reply(409, {
      detail: 'Ya existe un usuario validado con este DNI',
    })

    try {
      await updateOwnIdentity({ dni: '60000000301' })
      expect(true).toBe(false) // no debería llegar
    } catch (error) {
      expect(error).toBeInstanceOf(AdmissionServiceError)
      expect((error as AdmissionServiceError).status).toBe(409)
      expect((error as AdmissionServiceError).detail).toContain('validado')
    }
  })
})

function NoneSentinel(): unknown {
  return undefined
}
