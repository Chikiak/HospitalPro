import api from '../lib/api'

/**
 * Payload de admisión tal como lo emite el formulario (camelCase, zod-validado).
 * Este servicio solo se encarga de mapear y enviar los datos al endpoint de
 * historial médico (`PATCH /patients/{id}/medical-history`). Las claves enviadas
 * pertenecen al contrato de `MedicalHistoryWrite` del backend, no al PR #74
 * (que fue la validación de dígitos en `AdmissionForm`).
 */
export interface AdmissionVitals {
  temperature: number
  heartRate: number
  bloodPressureSystolic: number
  bloodPressureDiastolic: number
  oxygenSaturation: number
  weight: number
}

export interface AdmissionIdentification {
  dni: string
  firstName: string
  lastName: string
  dateOfBirth: string
  phone: string
}

export interface AdmissionMedicalHistory {
  chronicDiseases: string[]
  allergies: string[]
  currentMedications?: string
  symptoms: string
  emergencyContact: string
}

export interface AdmissionPayload {
  identification: AdmissionIdentification
  vitals: AdmissionVitals
  medicalHistory: AdmissionMedicalHistory
}

/** Respuesta del endpoint PATCH /patients/{id}/medical-history (reutilizada). */
export interface AdmissionSubmitResponse {
  ok: boolean
  patient_id: number
  medical_history?: Record<string, unknown>
  allergies?: string
}

/** Error tipado del servicio de admisión. Nunca expone el cuerpo del request. */
export class AdmissionServiceError extends Error {
  readonly status: number
  readonly detail?: string

  constructor(status: number, message: string, detail?: string) {
    super(message)
    this.name = 'AdmissionServiceError'
    this.status = status
    this.detail = detail
  }
}

/**
 * Extrae el `detail` de una respuesta de error 422 de FastAPI/Pydantic sin
 * exponer nunca el cuerpo de la petición (`input`).
 *
 * - Si `data.detail` es string, lo devuelve tal cual.
 * - Si `data.detail` es un array (formato estándar de validación Pydantic:
 *   `[{ loc, msg, type, input }]`), extrae solo `loc` y `msg` de cada entrada y
 *   las une en un string legible (p. ej. `body.medical_history.phone: ...`).
 *   Nunca incluye `input` para evitar filtrar `phone` o `emergency_contact`.
 * - Si no coincide con ninguna forma conocida, devuelve `undefined`.
 */
export const extractErrorDetail = (data: unknown): string | undefined => {
  if (!data || typeof data !== 'object') {
    return undefined
  }
  const detail = (data as { detail?: unknown }).detail

  if (typeof detail === 'string') {
    return detail
  }

  if (Array.isArray(detail)) {
    return detail
      .map((entry) => {
        if (!entry || typeof entry !== 'object') {
          return undefined
        }
        const loc = (entry as { loc?: unknown }).loc
        const msg = (entry as { msg?: unknown }).msg
        const locString = Array.isArray(loc) ? loc.join('.') : String(loc ?? '')
        const msgString = typeof msg === 'string' ? msg : String(msg ?? '')
        return locString ? `${locString}: ${msgString}` : msgString
      })
      .filter((s): s is string => Boolean(s))
      .join('; ')
  }

  return undefined
}

/**
 * Convierte el payload de admisión (camelCase) al cuerpo que espera el backend
 * en `PATCH /patients/{patient_id}/medical-history`:
 *  - `medical_history` dict en snake_case con las claves whitelisteadas por
 *    `MedicalHistoryWrite` del backend:
 *    (`phone`, `date_of_birth`, `emergency_contact`, `symptoms`, `vitals`,
 *    `current_medications`, `chronic_diseases`, `allergies`).
 *    `current_medications` se omite cuando es `undefined` (el backend lo acepta
 *    opcional). `symptoms` se envía con el límite de 2000 caracteres que ya
 *    acepta el endpoint.
 *  - `allergies` a nivel superior como string (aceptado por `TriageDataUpdate`).
 *
 * Los campos sensibles (`phone`, `emergency_contact`) viajan solo en el cuerpo
 * de la petición HTTPS; este servicio nunca los escribe en logs.
 */
const mapToBackendBody = (payload: AdmissionPayload) => {
  const { identification, vitals, medicalHistory } = payload
  const medicalHistoryBody: Record<string, unknown> = {
    phone: identification.phone,
    date_of_birth: identification.dateOfBirth,
    emergency_contact: medicalHistory.emergencyContact,
    symptoms: medicalHistory.symptoms,
    current_medications: medicalHistory.currentMedications,
    chronic_diseases: medicalHistory.chronicDiseases,
    allergies: medicalHistory.allergies,
    vitals: {
      temperature: vitals.temperature,
      heart_rate: vitals.heartRate,
      blood_pressure_systolic: vitals.bloodPressureSystolic,
      blood_pressure_diastolic: vitals.bloodPressureDiastolic,
      oxygen_saturation: vitals.oxygenSaturation,
      weight: vitals.weight,
    },
  }
  // current_medications es opcional en el backend: omitirlo si es undefined.
  if (medicalHistory.currentMedications === undefined) {
    delete medicalHistoryBody.current_medications
  }
  return {
    medical_history: medicalHistoryBody,
    allergies: medicalHistory.allergies.join(', '),
  }
}

/**
 * Envía una admisión al backend.
 *
 * @param patientId - id del paciente autenticado (sobre su propio id)
 * @param payload - datos de admisión validados por el formulario
 * @returns la respuesta parseada del endpoint
 * @throws {AdmissionServiceError} con status 401/422/500 (u otro) y detail cuando aplica
 */
export const submitAdmission = async (
  patientId: number,
  payload: AdmissionPayload,
): Promise<AdmissionSubmitResponse> => {
  const body = mapToBackendBody(payload)

  try {
    const response = await api.patch(`/patients/${patientId}/medical-history`, body)
    return {
      ok: true,
      patient_id: patientId,
      ...(response.data as Record<string, unknown>),
    }
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status
    const data = (error as { response?: { data?: unknown } })?.response?.data
    const detail = extractErrorDetail(data)

    // 401 ya es gestionado por el interceptor de api (limpia sesión y redirige),
    // pero lo tipamos igual para que el llamante pueda mostrar UI coherente.
    if (status === 401) {
      throw new AdmissionServiceError(401, 'Sesión expirada. Inicie sesión nuevamente.', detail)
    }
    if (status === 422) {
      throw new AdmissionServiceError(
        422,
        'El servidor rechazó los datos de admisión. Revise los campos e intente nuevamente.',
        detail,
      )
    }
    if (status === 500) {
      throw new AdmissionServiceError(
        500,
        'Error interno del servidor al guardar la admisión. Intente nuevamente más tarde.',
        detail,
      )
    }
    throw new AdmissionServiceError(
      status ?? 0,
      'No se pudo enviar la admisión. Verifique su conexión e intente nuevamente.',
      detail,
    )
  }
}

/** Datos editables de la propia identidad (DNI y nombres) que el usuario
 * puede cambiar mientras su identidad no esté validada. */
export interface EditableIdentity {
  dni?: string
  firstName?: string
  lastName?: string
}

/** Respuesta de PATCH /auth/users/me (identidad del usuario autenticado).
 * El backend devuelve el objeto de usuario directamente a nivel raíz
 * (UserResponse), no envuelto bajo una clave `user`. */
export interface UpdateOwnIdentityResponse {
  ok: boolean
  id: number
  dni: string
  full_name: string
  role: string
  is_active: boolean
  detail?: string
}

/**
 * Actualiza la propia identidad del usuario autenticado mediante
 * `PATCH /auth/users/me`.
 *
 * Reglas del backend (HP-05):
 * - 409 si el usuario ya está validado (identidad inmutable).
 * - 409 si el nuevo DNI coincide con el de un usuario validado.
 * - 200 en caso correcto; se persiste y devuelve el usuario actualizado.
 *
 * @throws {AdmissionServiceError} con status 409 (y detail del servidor) cuando
 *   la identidad no se puede cambiar, 401/422/500 en otros fallos.
 */
export const updateOwnIdentity = async (
  data: EditableIdentity,
): Promise<UpdateOwnIdentityResponse> => {
  const body: Record<string, string> = {}
  if (data.dni !== undefined) {
    body.dni = data.dni
  }
  if (data.firstName !== undefined || data.lastName !== undefined) {
    body.full_name = `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim()
  }

  try {
    const response = await api.patch('/auth/users/me', body)
    // El backend devuelve el usuario (UserResponse) directamente a nivel raíz,
    // no envuelto bajo `user`. Lo tipamos como UpdateOwnIdentityResponse.
    const user = (response.data as unknown) as UpdateOwnIdentityResponse
    return { ...user, ok: true }
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status
    const dataResp = (error as { response?: { data?: unknown } })?.response?.data
    const detail = extractErrorDetail(dataResp)

    if (status === 409) {
      throw new AdmissionServiceError(
        409,
        'No se pudo actualizar la identidad. ' + (detail ?? ''),
        detail,
      )
    }
    if (status === 401) {
      throw new AdmissionServiceError(401, 'Sesión expirada. Inicie sesión nuevamente.', detail)
    }
    if (status === 422) {
      throw new AdmissionServiceError(
        422,
        'El servidor rechazó los datos de identidad. Revise los campos e intente nuevamente.',
        detail,
      )
    }
    if (status === 500) {
      throw new AdmissionServiceError(
        500,
        'Error interno del servidor al actualizar la identidad. Intente nuevamente más tarde.',
        detail,
      )
    }
    throw new AdmissionServiceError(
      status ?? 0,
      'No se pudo actualizar la identidad. Verifique su conexión e intente nuevamente.',
      detail,
    )
  }
}
