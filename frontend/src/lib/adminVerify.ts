import api from './api'

/**
 * Paso real de confirmación de administrador (step-up).
 *
 * Llama a POST /auth/verify-admin (endpoint real del backend, rate-limit 3/min,
 * valida la contraseña contra el hash de system_config.admin_password) y, al
 * tener éxito, guarda una ventana de gracia de 5 minutos. Durante esa ventana
 * las acciones sensibles pueden ejecutarse sin volver a pedir la contraseña;
 * pasado el plazo se vuelve a solicitar.
 *
 * El módulo es un singleton compartido por los gestores de administrador, así
 * una verificación válida cubre p. ej. pestañas de horarios y DNIs en la misma
 * sesión. resetAdminVerify se expone para que las pruebas controlen el tiempo.
 */

const GRACE_MS = 5 * 60 * 1000 // 5 minutos

let lastVerifiedAt: number | null = null

/** Devuelve true si hubo una verificación exitosa en los últimos 5 minutos. */
export function isAdminVerified(): boolean {
    return lastVerifiedAt !== null && Date.now() - lastVerifiedAt < GRACE_MS
}

/** Vuelve al estado "no verificado". Útil en pruebas. */
export function resetAdminVerify(): void {
    lastVerifiedAt = null
}

/**
 * Verifica la contraseña de administrador contra POST /auth/verify-admin.
 * En 401/403 (contraseña incorrecta) rechaza sin tocar lastVerifiedAt, por lo
 * que la acción sensible no se ejecuta. En éxito actualiza la ventana de gracia.
 */
export async function verifyAdmin(password: string): Promise<void> {
    await api.post('/auth/verify-admin', { password })
    lastVerifiedAt = Date.now()
}
