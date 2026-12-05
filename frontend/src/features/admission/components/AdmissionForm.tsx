import React, { useEffect, useState, useRef } from 'react';
import {
  useForm,
  type SubmitHandler,
  type UseFormRegister,
  type FieldErrors,
  type UseFormWatch,
  type UseFormSetValue,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  admissionSchema,
  identificationSchema,
  vitalsSchema,
  medicalHistorySchema,
  type AdmissionData,
  COMMON_CHRONIC_DISEASES,
  COMMON_ALLERGIES,
} from '../schemas';
import { Wizard, WizardProgressBar, WizardNavigation, useWizard } from './Wizard/WizardContext';
import WizardStep from './Wizard/WizardStep';
import { HeartPulse } from 'lucide-react';
import { submitAdmission, updateOwnIdentity, type AdmissionServiceError } from '../../../services/admissionService';

const STORAGE_KEY = 'admission_form_draft';

// Step 1: Identification Component
const IdentificationStep: React.FC<{
  register: UseFormRegister<AdmissionData>;
  errors: FieldErrors<AdmissionData>;
  watch: UseFormWatch<AdmissionData>;
  /** Cuando la identidad del usuario ya está verificada, los campos de
   * identidad (DNI, nombre, apellidos) se deshabilitan porque son inmutables. */
  identityVerified?: boolean;
}> = ({ register, errors, watch, identityVerified }) => {
  const { setCanGoNext } = useWizard();

  useEffect(() => {
    const subscription = watch((value) => {
      const result = identificationSchema.safeParse(value.identification);
      setCanGoNext(result.success);
    });
    return () => subscription.unsubscribe();
  }, [watch, setCanGoNext]);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="dni" className="block text-sm font-medium text-gray-700 mb-1">
          DNI / Documento de Identidad *
        </label>
        <input
          id="dni"
          type="text"
          {...register('identification.dni')}
          disabled={identityVerified}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          placeholder="12345678"
        />
        {errors.identification?.dni && (
          <p className="mt-1 text-sm text-red-600">{errors.identification.dni.message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="firstName" className="block text-sm font-medium text-gray-700 mb-1">
            Nombre *
          </label>
          <input
            id="firstName"
            type="text"
            {...register('identification.firstName')}
            disabled={identityVerified}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="Juan"
          />
          {errors.identification?.firstName && (
            <p className="mt-1 text-sm text-red-600">{errors.identification.firstName.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="lastName" className="block text-sm font-medium text-gray-700 mb-1">
            Apellido *
          </label>
          <input
            id="lastName"
            type="text"
            {...register('identification.lastName')}
            disabled={identityVerified}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="Pérez"
          />
          {errors.identification?.lastName && (
            <p className="mt-1 text-sm text-red-600">{errors.identification.lastName.message}</p>
          )}
        </div>
      </div>

      <div>
        <label htmlFor="dateOfBirth" className="block text-sm font-medium text-gray-700 mb-1">
          Fecha de Nacimiento *
        </label>
        <input
          id="dateOfBirth"
          type="date"
          {...register('identification.dateOfBirth')}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        {errors.identification?.dateOfBirth && (
          <p className="mt-1 text-sm text-red-600">{errors.identification.dateOfBirth.message}</p>
        )}
      </div>

      <div>
        <label htmlFor="phone" className="block text-sm font-medium text-gray-700 mb-1">
          Teléfono de Contacto *
        </label>
        <input
          id="phone"
          type="tel"
          {...register('identification.phone')}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          placeholder="1234567890"
        />
        {errors.identification?.phone && (
          <p className="mt-1 text-sm text-red-600">{errors.identification.phone.message}</p>
        )}
      </div>
    </div>
  );
};

// Step 2: Vitals Component
const VitalsStep: React.FC<{
  register: UseFormRegister<AdmissionData>;
  errors: FieldErrors<AdmissionData>;
  watch: UseFormWatch<AdmissionData>;
}> = ({ register, errors, watch }) => {
  const { setCanGoNext } = useWizard();

  useEffect(() => {
    const subscription = watch((value) => {
      const vitalsData = {
        temperature: parseFloat(String(value.vitals?.temperature)) || 0,
        heartRate: parseFloat(String(value.vitals?.heartRate)) || 0,
        bloodPressureSystolic: parseFloat(String(value.vitals?.bloodPressureSystolic)) || 0,
        bloodPressureDiastolic: parseFloat(String(value.vitals?.bloodPressureDiastolic)) || 0,
        oxygenSaturation: parseFloat(String(value.vitals?.oxygenSaturation)) || 0,
        weight: parseFloat(String(value.vitals?.weight)) || 0,
      };
      const result = vitalsSchema.safeParse(vitalsData);
      setCanGoNext(result.success);
    });
    return () => subscription.unsubscribe();
  }, [watch, setCanGoNext]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="temperature" className="block text-sm font-medium text-gray-700 mb-1">
            Temperatura (°C) *
          </label>
          <input
            id="temperature"
            type="number"
            step="0.1"
            {...register('vitals.temperature', { valueAsNumber: true })}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="36.5"
          />
          {errors.vitals?.temperature && (
            <p className="mt-1 text-sm text-red-600">{errors.vitals.temperature.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="heartRate" className="block text-sm font-medium text-gray-700 mb-1">
            Frecuencia Cardíaca (bpm) *
          </label>
          <input
            id="heartRate"
            type="number"
            {...register('vitals.heartRate', { valueAsNumber: true })}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="70"
          />
          {errors.vitals?.heartRate && (
            <p className="mt-1 text-sm text-red-600">{errors.vitals.heartRate.message}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="bloodPressureSystolic" className="block text-sm font-medium text-gray-700 mb-1">
            Presión Arterial Sistólica (mmHg) *
          </label>
          <input
            id="bloodPressureSystolic"
            type="number"
            {...register('vitals.bloodPressureSystolic', { valueAsNumber: true })}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="120"
          />
          {errors.vitals?.bloodPressureSystolic && (
            <p className="mt-1 text-sm text-red-600">{errors.vitals.bloodPressureSystolic.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="bloodPressureDiastolic" className="block text-sm font-medium text-gray-700 mb-1">
            Presión Arterial Diastólica (mmHg) *
          </label>
          <input
            id="bloodPressureDiastolic"
            type="number"
            {...register('vitals.bloodPressureDiastolic', { valueAsNumber: true })}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="80"
          />
          {errors.vitals?.bloodPressureDiastolic && (
            <p className="mt-1 text-sm text-red-600">{errors.vitals.bloodPressureDiastolic.message}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="oxygenSaturation" className="block text-sm font-medium text-gray-700 mb-1">
            Saturación de Oxígeno (%) *
          </label>
          <input
            id="oxygenSaturation"
            type="number"
            {...register('vitals.oxygenSaturation', { valueAsNumber: true })}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="98"
          />
          {errors.vitals?.oxygenSaturation && (
            <p className="mt-1 text-sm text-red-600">{errors.vitals.oxygenSaturation.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="weight" className="block text-sm font-medium text-gray-700 mb-1">
            Peso (kg) *
          </label>
          <input
            id="weight"
            type="number"
            step="0.1"
            {...register('vitals.weight', { valueAsNumber: true })}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            placeholder="70"
          />
          {errors.vitals?.weight && (
            <p className="mt-1 text-sm text-red-600">{errors.vitals.weight.message}</p>
          )}
        </div>
      </div>
    </div>
  );
};

// Step 3: Medical History Component
const MedicalHistoryStep: React.FC<{
  register: UseFormRegister<AdmissionData>;
  errors: FieldErrors<AdmissionData>;
  watch: UseFormWatch<AdmissionData>;
  setValue: UseFormSetValue<AdmissionData>;
}> = ({ register, errors, watch, setValue }) => {
  const { setCanGoNext } = useWizard();
  const chronicDiseases = watch('medicalHistory.chronicDiseases') || [];
  const allergies = watch('medicalHistory.allergies') || [];

  useEffect(() => {
    const subscription = watch((value) => {
      const result = medicalHistorySchema.safeParse(value.medicalHistory);
      setCanGoNext(result.success);
    });
    return () => subscription.unsubscribe();
  }, [watch, setCanGoNext]);

  const toggleChronicDisease = (disease: string) => {
    const current = chronicDiseases || [];
    const updated = current.includes(disease)
      ? current.filter((d: string) => d !== disease)
      : [...current, disease];
    setValue('medicalHistory.chronicDiseases', updated);
  };

  const toggleAllergy = (allergy: string) => {
    const current = allergies || [];
    const updated = current.includes(allergy)
      ? current.filter((a: string) => a !== allergy)
      : [...current, allergy];
    setValue('medicalHistory.allergies', updated);
  };

  return (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Enfermedades Crónicas
        </label>
        <div className="flex flex-wrap gap-2">
          {COMMON_CHRONIC_DISEASES.map((disease) => (
            <button
              key={disease}
              type="button"
              onClick={() => toggleChronicDisease(disease)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                chronicDiseases.includes(disease)
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {disease}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Alergias
        </label>
        <div className="flex flex-wrap gap-2">
          {COMMON_ALLERGIES.map((allergy) => (
            <button
              key={allergy}
              type="button"
              onClick={() => toggleAllergy(allergy)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                allergies.includes(allergy)
                  ? 'bg-red-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {allergy}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="currentMedications" className="block text-sm font-medium text-gray-700 mb-1">
          Medicamentos Actuales
        </label>
        <textarea
          id="currentMedications"
          {...register('medicalHistory.currentMedications')}
          rows={3}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          placeholder="Liste los medicamentos que toma actualmente..."
        />
      </div>

      <div>
        <label htmlFor="symptoms" className="block text-sm font-medium text-gray-700 mb-1">
          Síntomas Actuales *
        </label>
        <textarea
          id="symptoms"
          {...register('medicalHistory.symptoms')}
          rows={4}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          placeholder="Describa detalladamente los síntomas que presenta..."
        />
        {errors.medicalHistory?.symptoms && (
          <p className="mt-1 text-sm text-red-600">{errors.medicalHistory.symptoms.message}</p>
        )}
      </div>

      <div>
        <label htmlFor="emergencyContact" className="block text-sm font-medium text-gray-700 mb-1">
          Contacto de Emergencia *
        </label>
        <input
          id="emergencyContact"
          type="tel"
          {...register('medicalHistory.emergencyContact')}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          placeholder="1234567890"
        />
        {errors.medicalHistory?.emergencyContact && (
          <p className="mt-1 text-sm text-red-600">{errors.medicalHistory.emergencyContact.message}</p>
        )}
      </div>
    </div>
  );
};

// Main Form Component
interface AdmissionFormContentProps {
  formRef?: React.RefObject<HTMLFormElement | null>;
}

const AdmissionFormContent: React.FC<AdmissionFormContentProps> = ({ formRef }) => {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<AdmissionData>({
    // Type assertion is necessary due to a known incompatibility between @hookform/resolvers
    // and TypeScript's verbatimModuleSyntax option. The zodResolver is correctly typed at runtime
    // but TypeScript's strict module syntax validation incorrectly flags it as incompatible.
    // This is a known issue: https://github.com/react-hook-form/resolvers/issues/630
    // The resolver works correctly and provides full type safety for form validation.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(admissionSchema) as any,
    mode: 'onChange',
    defaultValues: {
      identification: {
        dni: '',
        firstName: '',
        lastName: '',
        dateOfBirth: '',
        phone: '',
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
        currentMedications: '',
        symptoms: '',
        emergencyContact: '',
      },
    },
  });

  // Auto-save to localStorage
  useEffect(() => {
    const subscription = watch((value) => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  // Restore from localStorage on mount
  useEffect(() => {
    const savedData = localStorage.getItem(STORAGE_KEY);
    if (savedData) {
      try {
        const parsed = JSON.parse(savedData) as Partial<AdmissionData>;
        Object.keys(parsed).forEach((key) => {
          setValue(key as keyof AdmissionData, parsed[key as keyof AdmissionData] as never);
        });
      } catch (e) {
        console.error('Failed to restore form data:', e);
      }
    }
  }, [setValue]);

  // Estado del envío al servicio de admisión
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'success' | 'error'>('idle')
  const [submitMessage, setSubmitMessage] = useState('')
  // ¿La identidad del usuario autenticado ya está verificada? Si es así, los
  // campos de identidad (DNI, nombre, apellidos) no son editables. Se lee de
  // la sesión de usuario (mismo objeto que se usa para obtener el userId).
  const [identityVerified, setIdentityVerified] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    const userStr = localStorage.getItem('user')
    if (userStr) {
      try {
        const user = JSON.parse(userStr)
        setIdentityVerified(!!(user && user.identity_verified))
      } catch {
        setIdentityVerified(false)
      }
    }
  }, [])
  // Ref síncrona para prevenir el doble submit dentro del mismo tick (antes
  // de que React procese el re-render de useState/isSubmitting).
  const isSubmittingRef = useRef(false)

  const onSubmit: SubmitHandler<AdmissionData> = async (data) => {
    if (isSubmittingRef.current) {
      // Previene el doble submit síncrono en el mismo tick
      return
    }
    isSubmittingRef.current = true

    setIsSubmitting(true)
    setSubmitStatus('idle')
    setSubmitMessage('')

    try {
      // Identificación del paciente mediante el flujo de auth ya existente:
      // mismo patrón que RegisterStep2 (usuario guardado en localStorage).
      const userStr = localStorage.getItem('user')
      if (!userStr) {
        setSubmitStatus('error')
        setSubmitMessage('No se encontró información del usuario. Inicie sesión nuevamente.')
        return
      }

      let user: { id?: number }
      try {
        user = JSON.parse(userStr)
      } catch {
        setSubmitStatus('error')
        setSubmitMessage('Error al leer la información del usuario. Inicie sesión nuevamente.')
        return
      }

      const userId = user?.id
      if (typeof userId !== 'number' || !Number.isInteger(userId) || userId <= 0) {
        setSubmitStatus('error')
        setSubmitMessage('No se encontró el ID del usuario. Inicie sesión nuevamente.')
        return
      }

      // 1. Sincronizar la identidad (DNI, nombre, apellidos) con el backend
      //    antes de enviar la admisión. Si el usuario ya está validado (409),
      //    se muestra el error y NO se envía la admisión.
      const { dni, firstName, lastName } = data.identification
      try {
        await updateOwnIdentity({ dni, firstName, lastName })
      } catch (identityErr) {
        const err = identityErr as AdmissionServiceError
        if (err.status === 409) {
          setSubmitStatus('error')
          setSubmitMessage(
            err.detail ??
              'No se pudo actualizar la identidad: ya está verificada o el DNI pertenece a un usuario validado.',
          )
          return
        }
        throw err
      }

      // 2. Envío real al servicio de admisión: PATCH /patients/{patientId}/medical-history
      // `currentMedications` es opcional en el esquema del form (AdmissionMedicalHistory
      // lo declara como `currentMedications?: string`) y admissionService lo acepta como
      // `string | undefined`, por lo que `data` (AdmissionData) es compatible con
      // AdmissionPayload sin necesidad de cast.
      await submitAdmission(userId, data)

      setSubmitStatus('success')
      // El borrador de localStorage solo se borra tras un éxito 200
      localStorage.removeItem(STORAGE_KEY)
    } catch (error) {
      setSubmitStatus('error')
      const err = error as { message?: string }
      setSubmitMessage(err.message ?? 'No se pudo enviar la admisión. Intente nuevamente.')
    } finally {
      setIsSubmitting(false)
      isSubmittingRef.current = false
    }
  }

  const handleSave = () => {
    const currentData = watch();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentData));
    alert('Borrador guardado exitosamente!');
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit(onSubmit)} className="w-full">
      {submitStatus === 'success' && (
        <div className="bg-green-50 border border-green-200 text-green-800 rounded-lg px-4 py-3 mb-6">
          Admisión enviada correctamente. Los datos se guardaron en el historial médico del paciente.
        </div>
      )}
      {submitStatus === 'error' && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 mb-6">
          {submitMessage}
        </div>
      )}
      {isSubmitting && (
        <div className="bg-blue-50 border border-blue-200 text-blue-800 rounded-lg px-4 py-3 mb-6">
          Enviando admisión al historial médico...
        </div>
      )}
      <WizardProgressBar className="mb-8" />

      <WizardStep
        step={0}
        title="Identificación del Paciente"
        description="Ingrese los datos personales del paciente"
      >
        <IdentificationStep
          register={register}
          errors={errors}
          watch={watch}
          identityVerified={identityVerified}
        />
      </WizardStep>

      <WizardStep
        step={1}
        title="Signos Vitales"
        description="Registre los signos vitales del paciente"
      >
        <VitalsStep register={register} errors={errors} watch={watch} />
      </WizardStep>

      <WizardStep
        step={2}
        title="Historia Médica"
        description="Complete la información médica del paciente"
      >
        <MedicalHistoryStep
          register={register}
          errors={errors}
          watch={watch}
          setValue={setValue}
        />
      </WizardStep>

      <WizardNavigation onSave={handleSave} className="mt-8" />
    </form>
  );
};

// Wrapper Component
const AdmissionForm: React.FC = () => {
  const formRef = useRef<HTMLFormElement>(null)

  const handleComplete = () => {
    // El botón "Enviar" del wizard dispara el envío real del formulario:
    // su onSubmit (react-hook-form) valida y envía los datos al servicio de admisión.
    const form = formRef.current
    if (!form) return
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  };

  return (
    <div className="py-2">
      <div className="max-w-3xl mx-auto">
        <div className="bg-white rounded-xl shadow-lg p-8">
          <div className="flex items-center justify-center mb-6">
            <div className="bg-blue-100 p-3 rounded-full">
              <HeartPulse className="h-10 w-10 text-blue-600" />
            </div>
          </div>
          <h1 className="text-3xl font-bold text-gray-900 text-center mb-2">
            Triaje Digital
          </h1>
          <p className="text-gray-600 text-center mb-8">
            Complete el formulario de admisión del paciente
          </p>

          <Wizard totalSteps={3} onComplete={handleComplete}>
            <AdmissionFormContent formRef={formRef} />
          </Wizard>
        </div>
      </div>
    </div>
  );
};

export default AdmissionForm;
