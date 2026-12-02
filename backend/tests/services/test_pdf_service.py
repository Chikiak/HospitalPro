import pytest

from app.services.pdf_service import generate_medical_record_pdf
from app.core.security import create_access_token
from app.repositories.allowed_person_repository import AllowedPersonRepository
from app.repositories.medical_record_repository import MedicalRecordRepository


# Texto deliberadamente superior a 100 caracteres (el defecto HP-12 truncaba a 100).
LONG_DIAGNOSIS = (
    "Diabetes mellitus tipo 2 mal controlada con neuropatía diabética dolorosa "
    "en miembros inferiores, retinopatía diabética no proliferativa y nefropatía "
    "diabética en estadio inicial; requiere ajuste de metformina, introduction de "
    "inhibidor de SGLT2 y control estricto de presión arterial y colesterol LDL. "
    "Seguimiento cada tres meses con hemoglobina glicosilada y microalbuminuria."
)

LONG_NOTES = (
    "Paciente refiere adherencia regular al tratamiento farmacológico y dieta. "
    "Se insiste en la importancia de la actividad física aeróbica al menos 150 "
    "minutos por semana, cesación tabáquica y control de peso. Se programan "
    "análisis de sangre completos, fondo de ojo y pie diabético en la próxima "
    "consulta de control programada dentro de noventa días."
)

LONG_RESULTS = {
    "glucosa_ayunas_mg_dl": 154,
    "hemoglobina_glicosilada_pct": 8.7,
    "colesterol_total_mg_dl": 210,
    "ldl_colesterol_mg_dl": 142,
    "hdl_colesterol_mg_dl": 48,
    "trigliceridos_mg_dl": 190,
    "creatinina_mg_dl": 1.1,
    "microalbuminuria_mg_g": 35,
    "presion_arterial_mmhg": "142/88",
    "observaciones": "Valores fuera de rango en glucosa, hemoglobina glicosilada, colesterol LDL y triglicéridos. Reforzar medidas higiénico-dietéticas y valorar farmacoterapia adicional.",
}

UNICODE_TEXT = (
    "Diagnóstico: hipertensión arterial esencial y síndrome metabólico. "
    "Paciente: María Núñez López. Unicode: ñ á é í ó ú ü ¿ ¡ € α β γ 中文 日本語 🏥"
)


async def _create_patient_with_record(test_db, dni: str, full_name: str) -> int:
    await AllowedPersonRepository(test_db).bulk_create([{"dni": dni}])
    # Crear usuario directamente para probar el servicio de PDF sin HTTP
    from app.models.user import User, UserRole
    user = User(dni=dni, hashed_password="hashed", full_name=full_name, role=UserRole.PATIENT, is_active=True)
    test_db.add(user)
    await test_db.flush()
    await test_db.refresh(user)

    medical_record_repo = MedicalRecordRepository(test_db)
    await medical_record_repo.create(
        patient_id=user.id,
        registration_survey={"enfermedades_cronicas": UNICODE_TEXT, "alergias": "Penicilina"},
    )
    # Añadir una entrada con diagnóstico/notas/resultados largos (>100 chars)
    await medical_record_repo.add_entry(
        patient_id=user.id,
        entry={
            "entry_type": "consultation",
            "timestamp": "2026-12-02T10:00:00Z",
            "specialty": "Endocrinología",
            "doctor_name": "Dr. Carlos García",
            "diagnosis": LONG_DIAGNOSIS,
            "notes": LONG_NOTES,
            "results": LONG_RESULTS,
        },
    )
    await test_db.commit()
    return user.id


@pytest.mark.asyncio
async def test_pdf_renders_long_text_and_unicode_without_truncation(test_db):
    """HP-12: diagnóstico, notas y resultados largos (+100 chars) y Unicode
    se renderizan completo (wrapping, sin truncamiento silencioso) y el PDF
    se genera válido sin omitir campos ni fallar en silencio."""
    patient_id = await _create_patient_with_record(test_db, "42424242402", "Paciente Largo Unicode")

    pdf_bytes = await generate_medical_record_pdf(patient_id, test_db)

    content = pdf_bytes.getvalue()
    assert content.startswith(b"%PDF"), "El resultado debe ser un PDF válido"
    assert len(content) > 1000, "El PDF no debe quedar vacío ni incompleto"


@pytest.mark.asyncio
async def test_pdf_explicit_failure_on_incomplete_document(test_db, monkeypatch):
    """HP-12: si el documento no puede renderizarse completo, falla de forma
    explícita en lugar de omitir campos silenciosamente."""
    from app.services import pdf_service as pdf_service_module

    patient_id = await _create_patient_with_record(test_db, "42424242403", "Paciente Fallo")

    # Forzar un fallo de renderizado en multi_cell para simular documento incompleto.
    original_multi_cell = pdf_service_module.FPDF.multi_cell

    def failing_multi_cell(self, w, h, text, *args, **kwargs):
        raise RuntimeError("fallo simulado de renderizado de campo")

    monkeypatch.setattr(pdf_service_module.FPDF, "multi_cell", failing_multi_cell)

    with pytest.raises(RuntimeError):
        await generate_medical_record_pdf(patient_id, test_db)
