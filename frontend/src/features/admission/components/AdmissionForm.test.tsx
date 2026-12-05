import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdmissionForm from './AdmissionForm';
import { submitAdmission, updateOwnIdentity } from '../../../services/admissionService';
import type { AdmissionData } from '../schemas';

vi.mock('../../../services/admissionService', () => ({
  submitAdmission: vi.fn(),
  updateOwnIdentity: vi.fn(),
}))

const mockSubmitAdmission = vi.mocked(submitAdmission)
const mockUpdateOwnIdentity = vi.mocked(updateOwnIdentity)

const fullDraft: AdmissionData = {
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
    chronicDiseases: [],
    allergies: [],
    currentMedications: 'Metformina 500',
    symptoms: 'Dolor abdominal leve y persistente',
    emergencyContact: '3009876543',
  },
}

const setAuthenticatedUser = (patientId: number) => {
  localStorage.setItem('user', JSON.stringify({ id: patientId, role: 'patient' }))
}

const prefillDraftAndRender = async () => {
  localStorage.setItem('admission_form_draft', JSON.stringify(fullDraft))
  render(<AdmissionForm />)
  await waitFor(() => {
    expect((screen.getByLabelText(/DNI/i) as HTMLInputElement).value).toBe('12345678901')
  })
}

const goToLastStepAndSubmit = async (user: ReturnType<typeof userEvent.setup>) => {
  // Paso 1 → 2 (el borrador ya se restauró con valores válidos)
  await waitFor(() => expect(screen.getByRole('button', { name: /Siguiente/i })).not.toBeDisabled(), { timeout: 3000 })
  await user.click(screen.getByRole('button', { name: /Siguiente/i }))
  await waitFor(() => expect(screen.getByText('Signos Vitales')).toBeInTheDocument())
  await user.clear(screen.getByLabelText(/Temperatura/i))
  await user.type(screen.getByLabelText(/Temperatura/i), '36.5')
  await waitFor(() => expect(screen.getByRole('button', { name: /Siguiente/i })).not.toBeDisabled())
  await user.click(screen.getByRole('button', { name: /Siguiente/i }))
  // Paso 2 → 3 y envío
  await waitFor(() => expect(screen.getByText('Historia Médica')).toBeInTheDocument())
  await user.clear(screen.getByLabelText(/Síntomas Actuales/i))
  await user.type(screen.getByLabelText(/Síntomas Actuales/i), fullDraft.medicalHistory.symptoms)
  await waitFor(() => expect(screen.getByRole('button', { name: /Enviar/i })).not.toBeDisabled())
  await user.click(screen.getByRole('button', { name: /Enviar/i }))
}

describe('AdmissionForm', () => {
  beforeEach(() => {
    // Clear localStorage before each test
    localStorage.clear();
    // Mock console methods
    vi.spyOn(console, 'log').mockImplementation(() => { });
    vi.spyOn(console, 'error').mockImplementation(() => { });
  });

  it('renders the form with initial step', () => {
    render(<AdmissionForm />);

    expect(screen.getByText('Triaje Digital')).toBeInTheDocument();
    expect(screen.getByText('Identificación del Paciente')).toBeInTheDocument();
    expect(screen.getByLabelText(/DNI/i)).toBeInTheDocument();
  });

  it('shows progress bar with correct initial state', () => {
    render(<AdmissionForm />);

    expect(screen.getByText('Paso 1 de 3')).toBeInTheDocument();
  });

  describe('Step Navigation', () => {
    it('has "Next" button disabled when identification step is invalid', async () => {
      render(<AdmissionForm />);

      const nextButton = screen.getByRole('button', { name: /Siguiente/i });

      // Initially, the button should be disabled (empty form)
      expect(nextButton).toBeDisabled();
    });

    it('enables "Next" button when identification step is valid', async () => {
      const user = userEvent.setup();
      render(<AdmissionForm />);

      const nextButton = screen.getByRole('button', { name: /Siguiente/i });

      // Fill in all required fields
      await user.type(screen.getByLabelText(/DNI/i), '12345678901');
      await user.type(screen.getByLabelText(/Nombre/i), 'Juan');
      await user.type(screen.getByLabelText(/Apellido/i), 'Pérez');
      await user.type(screen.getByLabelText(/Fecha de Nacimiento/i), '1990-01-01');
      await user.type(screen.getByLabelText(/Teléfono de Contacto/i), '1234567890');

      // Wait for validation to complete
      await waitFor(() => {
        expect(nextButton).not.toBeDisabled();
      }, { timeout: 2000 });
    });

    it('rechaza un teléfono con letras aunque tenga 10 caracteres', async () => {
      const user = userEvent.setup();
      render(<AdmissionForm />);

      const nextButton = screen.getByRole('button', { name: /Siguiente/i });
      const phoneInput = screen.getByLabelText(/Teléfono de Contacto/i);

      // Datos válidos excepto el teléfono, que tiene 10 caracteres pero son letras
      await user.type(screen.getByLabelText(/DNI/i), '12345678901');
      await user.type(screen.getByLabelText(/Nombre/i), 'Juan');
      await user.type(screen.getByLabelText(/Apellido/i), 'Pérez');
      await user.type(screen.getByLabelText(/Fecha de Nacimiento/i), '1990-01-01');
      await user.type(phoneInput, 'aaaaaaaaaa');

      // El campo no es numérico: el error aparece y el botón de avance permanece deshabilitado
      await waitFor(() => {
        expect(screen.getByText(/Teléfono debe contener solo dígitos/i)).toBeInTheDocument();
        expect(nextButton).toBeDisabled();
      });

      // Al reemplazar por dígitos válidos, el error desaparece y el botón se habilita
      // (phone era lo único bloqueando el avance del paso)
      await user.clear(phoneInput);
      await user.type(phoneInput, '1234567890');

      await waitFor(() => {
        expect(screen.queryByText(/Teléfono debe contener solo dígitos/i)).not.toBeInTheDocument();
        expect(nextButton).not.toBeDisabled();
      });
    });

    it('rechaza un contacto de emergencia con letras aunque tenga 10 caracteres', async () => {
      const user = userEvent.setup();
      render(<AdmissionForm />);

      // --- Paso 1: Identificación (válido) ---
      await user.type(screen.getByLabelText(/DNI/i), '12345678901');
      await user.type(screen.getByLabelText(/Nombre/i), 'Juan');
      await user.type(screen.getByLabelText(/Apellido/i), 'Pérez');
      await user.type(screen.getByLabelText(/Fecha de Nacimiento/i), '1990-01-01');
      await user.type(screen.getByLabelText(/Teléfono de Contacto/i), '1234567890');

      const nextButtonStep1 = screen.getByRole('button', { name: /Siguiente/i });
      await waitFor(() => expect(nextButtonStep1).not.toBeDisabled());
      await user.click(nextButtonStep1);

      // --- Paso 2: Signos Vitales (valores por defecto ya válidos; se dispara el watch
      // con un cambio para que el botón de avance se habilite) ---
      await waitFor(() => {
        expect(screen.getByText('Signos Vitales')).toBeInTheDocument();
      });
      const tempInput = screen.getByLabelText(/Temperatura/i);
      await user.clear(tempInput);
      await user.type(tempInput, '36.5');
      const nextButtonStep2 = screen.getByRole('button', { name: /Siguiente/i });
      await waitFor(() => expect(nextButtonStep2).not.toBeDisabled());
      await user.click(nextButtonStep2);

      // --- Paso 3: Historia Médica ---
      await waitFor(() => {
        expect(screen.getByText('Historia Médica')).toBeInTheDocument();
      });

      // Síntomas válidos (mínimo 10 caracteres)
      await user.type(screen.getByLabelText(/Síntomas Actuales/i), 'Dolor de cabeza persistente');

      // Contacto de emergencia con letras (10 caracteres, no dígitos)
      const emergencyContactInput = screen.getByLabelText(/Contacto de Emergencia/i);
      await user.type(emergencyContactInput, 'aaaaaaaaaa');

      // En el último paso el botón de avance se llama "Enviar"
      const submitButton = screen.getByRole('button', { name: /Enviar/i });

      await waitFor(() => {
        expect(screen.getByText(/Contacto de emergencia debe contener solo dígitos/i)).toBeInTheDocument();
        expect(submitButton).toBeDisabled();
      });

      // Al ingresar dígitos válidos, el error desaparece y el botón se habilita
      await user.clear(emergencyContactInput);
      await user.type(emergencyContactInput, '1234567890');

      await waitFor(() => {
        expect(
          screen.queryByText(/Contacto de emergencia debe contener solo dígitos/i)
        ).not.toBeInTheDocument();
        expect(submitButton).not.toBeDisabled();
      });
    });

    it('navigates to second step when "Next" is clicked', async () => {
      const user = userEvent.setup();
      render(<AdmissionForm />);

      // Fill in identification step
      await user.type(screen.getByLabelText(/DNI/i), '12345678901');
      await user.type(screen.getByLabelText(/Nombre/i), 'Juan');
      await user.type(screen.getByLabelText(/Apellido/i), 'Pérez');
      await user.type(screen.getByLabelText(/Fecha de Nacimiento/i), '1990-01-01');
      await user.type(screen.getByLabelText(/Teléfono de Contacto/i), '1234567890');

      // Wait for "Next" button to be enabled
      const nextButton = screen.getByRole('button', { name: /Siguiente/i });
      await waitFor(() => {
        expect(nextButton).not.toBeDisabled();
      });

      // Click next
      await user.click(nextButton);

      // Should now be on step 2
      await waitFor(() => {
        expect(screen.getByText('Signos Vitales')).toBeInTheDocument();
      });
      expect(screen.getByText('Paso 2 de 3')).toBeInTheDocument();
    });

    it('can navigate back to previous step', async () => {
      const user = userEvent.setup();
      render(<AdmissionForm />);

      // Navigate to step 2
      await user.type(screen.getByLabelText(/DNI/i), '12345678901');
      await user.type(screen.getByLabelText(/Nombre/i), 'Juan');
      await user.type(screen.getByLabelText(/Apellido/i), 'Pérez');
      await user.type(screen.getByLabelText(/Fecha de Nacimiento/i), '1990-01-01');
      await user.type(screen.getByLabelText(/Teléfono de Contacto/i), '1234567890');

      const nextButton = screen.getByRole('button', { name: /Siguiente/i });
      await waitFor(() => expect(nextButton).not.toBeDisabled());
      await user.click(nextButton);

      await waitFor(() => {
        expect(screen.getByText('Signos Vitales')).toBeInTheDocument();
      });

      // Click previous
      const previousButton = screen.getByRole('button', { name: /Anterior/i });
      await user.click(previousButton);

      // Should be back on step 1
      await waitFor(() => {
        expect(screen.getByText('Identificación del Paciente')).toBeInTheDocument();
      });
    });
  });

  describe('LocalStorage functionality', () => {
    it('saves form data to localStorage when fields change', async () => {
      const user = userEvent.setup();
      render(<AdmissionForm />);

      // Fill in a field
      await user.type(screen.getByLabelText(/DNI/i), '12345678901');

      // Wait for auto-save
      await waitFor(() => {
        const savedData = localStorage.getItem('admission_form_draft');
        expect(savedData).toBeTruthy();

        if (savedData) {
          const parsed = JSON.parse(savedData);
          expect(parsed.identification.dni).toBe('12345678901');
        }
      }, { timeout: 1000 });
    });

    it('restores form data from localStorage on mount', async () => {
      // Pre-populate localStorage
      const mockData = {
        identification: {
          dni: '12345678901',
          firstName: 'Maria',
          lastName: 'Garcia',
          dateOfBirth: '1985-05-15',
          phone: '9876543210',
        },
        vitals: {
          temperature: 37.2,
          heartRate: 75,
          bloodPressureSystolic: 125,
          bloodPressureDiastolic: 82,
          oxygenSaturation: 97,
          weight: 65,
        },
        medicalHistory: {
          chronicDiseases: [],
          allergies: [],
          currentMedications: '',
          symptoms: '',
          emergencyContact: '',
        },
      };

      localStorage.setItem('admission_form_draft', JSON.stringify(mockData));

      // Render the form
      render(<AdmissionForm />);

      // Wait for restoration
      await waitFor(() => {
        const dniInput = screen.getByLabelText(/DNI/i) as HTMLInputElement;
        expect(dniInput.value).toBe('12345678901');
      });

      const firstNameInput = screen.getByLabelText(/Nombre/i) as HTMLInputElement;
      expect(firstNameInput.value).toBe('Maria');

      const lastNameInput = screen.getByLabelText(/Apellido/i) as HTMLInputElement;
      expect(lastNameInput.value).toBe('Garcia');
    });
  });

  describe('Envío al servicio de admisión', () => {
    beforeEach(() => {
      mockSubmitAdmission.mockReset()
      mockSubmitAdmission.mockResolvedValue({ ok: true, patient_id: 7 })
      mockUpdateOwnIdentity.mockReset()
      mockUpdateOwnIdentity.mockResolvedValue({
        ok: true,
        id: 7,
        dni: '12345678901',
        full_name: 'Juan Pérez',
        role: 'patient',
        is_active: true,
      })
    })

    it('envía los datos al servicio con el patientId del usuario autenticado', async () => {
      setAuthenticatedUser(7)
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() => expect(mockSubmitAdmission).toHaveBeenCalledTimes(1))
      expect(mockSubmitAdmission).toHaveBeenCalledWith(7, expect.objectContaining({
        identification: expect.objectContaining({
          dni: '12345678901',
          phone: '3001234567',
        }),
        vitals: expect.objectContaining({
          temperature: 36.5,
          heartRate: 70,
        }),
        medicalHistory: expect.objectContaining({
          emergencyContact: '3009876543',
          symptoms: 'Dolor abdominal leve y persistente',
          chronicDiseases: [],
          allergies: [],
        }),
      }))
    })

    it('muestra mensaje de éxito y borra el borrador de localStorage solo tras éxito 200', async () => {
      setAuthenticatedUser(7)
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() => expect(screen.getByText(/admisión enviada correctamente/i)).toBeInTheDocument())
      await waitFor(() => expect(localStorage.getItem('admission_form_draft')).toBeNull())
    })

    it('muestra el error del servidor y no borra el borrador cuando falla el envío (422)', async () => {
      mockSubmitAdmission.mockRejectedValueOnce(
        new Error('El servidor rechazó los datos de admisión. Revise los campos e intente nuevamente.'),
      )
      setAuthenticatedUser(7)
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() => expect(screen.getByText(/servidor rechazó los datos de admisión/i)).toBeInTheDocument())
      expect(localStorage.getItem('admission_form_draft')).not.toBeNull()
      expect(mockSubmitAdmission).toHaveBeenCalledTimes(1)
    })

    it('previene el doble submit aunque se dispare el envío dos veces seguidas', async () => {
      let resolveAdmission: ((value: unknown) => void) | undefined
      mockSubmitAdmission.mockImplementation(() => new Promise((resolve) => {
        resolveAdmission = resolve as (value: unknown) => void
      }))
      setAuthenticatedUser(7)
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)
      // Segundo envío inmediato mientras el primero está en curso
      await user.click(screen.getByRole('button', { name: /Enviar/i }))

      expect(mockSubmitAdmission).toHaveBeenCalledTimes(1)

      resolveAdmission!({ ok: true, patient_id: 7 })
      await waitFor(() => expect(screen.getByText(/admisión enviada correctamente/i)).toBeInTheDocument())
    })

    it('no permite doble submit síncrono en el mismo tick (dos eventos submit sin re-render intermedio)', async () => {
      mockSubmitAdmission.mockResolvedValue({ ok: true, patient_id: 7 })
      setAuthenticatedUser(7)
      await prefillDraftAndRender()
      const user = userEvent.setup()

      // Navegar al último paso con datos válidos (sin disparar el envío todavía)
      await waitFor(() => expect(screen.getByRole('button', { name: /Siguiente/i })).not.toBeDisabled(), { timeout: 3000 })
      await user.click(screen.getByRole('button', { name: /Siguiente/i }))
      await waitFor(() => expect(screen.getByText('Signos Vitales')).toBeInTheDocument())
      await user.clear(screen.getByLabelText(/Temperatura/i))
      await user.type(screen.getByLabelText(/Temperatura/i), '36.5')
      await waitFor(() => expect(screen.getByRole('button', { name: /Siguiente/i })).not.toBeDisabled())
      await user.click(screen.getByRole('button', { name: /Siguiente/i }))
      await waitFor(() => expect(screen.getByText('Historia Médica')).toBeInTheDocument())
      await user.clear(screen.getByLabelText(/Síntomas Actuales/i))
      await user.type(screen.getByLabelText(/Síntomas Actuales/i), fullDraft.medicalHistory.symptoms)
      await waitFor(() => expect(screen.getByRole('button', { name: /Enviar/i })).not.toBeDisabled())

      // Dos eventos submit en el mismo tick, sin await ni re-render intermedio entre ellos
      const form = document.querySelector('form')
      expect(form).not.toBeNull()
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

      await waitFor(() => expect(mockSubmitAdmission).toHaveBeenCalledTimes(1))
    })

    it('no envía ni llama al servicio cuando user en localStorage es JSON malformado', async () => {
      localStorage.setItem('user', '{ "id": 7, "role": "patient" broken')
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() => expect(screen.getByText(/error al leer la información del usuario/i)).toBeInTheDocument())
      expect(mockSubmitAdmission).not.toHaveBeenCalled()
    })

    it('no envía ni llama al servicio cuando el id del usuario es inválido (no entero o <= 0)', async () => {
      localStorage.setItem('user', JSON.stringify({ id: 'abc', role: 'patient' }))
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() => expect(screen.getByText(/no se encontró el id del usuario/i)).toBeInTheDocument())
      expect(mockSubmitAdmission).not.toHaveBeenCalled()
    })

    it('reporta error cuando no hay usuario autenticado en localStorage', async () => {
      // Sin 'user' en localStorage
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() => expect(screen.getByText(/no se encontró información del usuario/i)).toBeInTheDocument())
      expect(mockSubmitAdmission).not.toHaveBeenCalled()
      expect(localStorage.getItem('admission_form_draft')).not.toBeNull()
    })

    it('sincroniza la identidad mediante PATCH /auth/users/me antes de enviar la admisión', async () => {
      setAuthenticatedUser(7)
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() => expect(mockUpdateOwnIdentity).toHaveBeenCalledTimes(1))
      expect(mockUpdateOwnIdentity).toHaveBeenCalledWith({
        dni: '12345678901',
        firstName: 'Juan',
        lastName: 'Pérez',
      })
      await waitFor(() => expect(mockSubmitAdmission).toHaveBeenCalledTimes(1))
    })

    it('error 409 de identidad verificada se muestra y no se envía la admisión', async () => {
      mockUpdateOwnIdentity.mockRejectedValueOnce({
        status: 409,
        message:
          'No se pudo actualizar la identidad. No se puede modificar la identidad de un usuario cuya identidad ya está verificada',
        detail: 'No se puede modificar la identidad de un usuario cuya identidad ya está verificada',
      })
      setAuthenticatedUser(7)
      await prefillDraftAndRender()
      const user = userEvent.setup()

      await goToLastStepAndSubmit(user)

      await waitFor(() =>
        expect(screen.getByText(/ya está verificada/i)).toBeInTheDocument(),
      )
      expect(mockSubmitAdmission).not.toHaveBeenCalled()
      expect(localStorage.getItem('admission_form_draft')).not.toBeNull()
    })

    it('los campos de identidad quedan deshabilitados cuando el usuario ya está validado', async () => {
      localStorage.setItem(
        'user',
        JSON.stringify({
          id: 7,
          dni: '12345678901',
          full_name: 'Juan Pérez',
          role: 'patient',
          is_active: true,
          identity_verified: true,
        }),
      )
      render(<AdmissionForm />)

      await waitFor(() => {
        expect((screen.getByLabelText(/DNI/i) as HTMLInputElement).disabled).toBe(true)
      })
      expect((screen.getByLabelText(/Nombre/i) as HTMLInputElement).disabled).toBe(true)
      expect((screen.getByLabelText(/Apellido/i) as HTMLInputElement).disabled).toBe(true)
    })
  });
});
