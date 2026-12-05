import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.core.deps import get_current_user, require_role
from app.core.rate_limit import limiter
from app.models.patient import TriageData
from app.models.user import User, UserRole
from app.repositories.triage_repository import TriageRepository
from app.repositories.user_repository import UserRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.repositories.allowed_person_repository import AllowedPersonRepository
from app.schemas.patient import PatientExportData, TriageDataResponse, TriageDataUpdate
from app.schemas.medical_record import (
    MedicalRecordResponse,
    MedicalRecordEntryCreate,
    AllowedPersonBulkCreate,
)

router = APIRouter(prefix="/patients", tags=["patients"])


@router.patch("/{patient_id}/medical-history", response_model=TriageDataResponse)
async def update_medical_history(
    patient_id: int,
    data: TriageDataUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> TriageDataResponse:
    """
    Update or create patient medical history.
    
    This endpoint updates the medical_history field in the triage_data table.
    If no triage data exists for the patient, it creates a new record.
    
    Requires authentication. Patients can only update their own medical history.
    Medical professionals (doctor, admin, staff) can update any patient's history.

    Diseño (observación M3 de la revisión HP-02): este endpoint es el flujo de
    admisión/registro (lo consumen AdmissionForm y RegisterStep2), así que la
    escritura de admisión es de nivel 1 por diseño: un paciente autenticado puede
    PATCHear su propia admisión aunque su identidad no esté verificada. El control
    identity_verified gatea solo la LECTURA de datos clínicos (GET
    /medical-history, GET /medical-record, PDF), no la admisión. La propiedad se
    mantiene: escribir sobre datos de otro paciente devuelve 403; este endpoint no
    aplica el guard de identidad.
    """
    logger = logging.getLogger(__name__)

    try:
        # M3: escritura de admisión = nivel 1 por diseño; no hay guard
        # identity_verified aquí (gatean la lectura, no el registro). Solo ownership.
        # Check authorization: patients can only access their own data
        if current_user.role == UserRole.PATIENT and current_user.id != patient_id:
            logger.warning(f"Unauthorized access attempt: User {current_user.id} tried to update patient {patient_id}")
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No tiene permisos para acceder a los datos de otro paciente",
            )
        
        # Verify patient exists
        user_repo = UserRepository(db)
        patient = await user_repo.get_by_id(patient_id)
        if not patient:
            logger.error(f"Patient not found: {patient_id}")
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Paciente no encontrado",
            )
        
        # Data Mapping: If medication_allergies is in medical_history, use it for top-level allergies if empty
        # Pass None (not {}) when medical_history is not provided, so the repository does not overwrite an
        # existing history with an empty dict when the client only updates allergies.
        medical_history = (
            data.medical_history.model_dump(exclude_none=True)
            if data.medical_history is not None
            else None
        )
        if not medical_history:
            medical_history = None
        allergies = data.allergies
        
        if not allergies and medical_history and "medication_allergies" in medical_history:
            # Join list of allergies into a string if it's a list
            raw_allergies = medical_history["medication_allergies"]
            if isinstance(raw_allergies, list):
                allergies = ", ".join(raw_allergies)
            else:
                allergies = str(raw_allergies)
        
        # Get or create triage data
        triage_repo = TriageRepository(db)
        triage_data = await triage_repo.get_by_patient_id(patient_id)
        
        if triage_data:
            # Update existing triage data
            triage_data = await triage_repo.update(
                triage_data=triage_data,
                medical_history=medical_history,
                allergies=allergies,
            )
        else:
            # Create new triage data
            triage_data = await triage_repo.create(
                patient_id=patient_id,
                medical_history=medical_history,
                allergies=allergies,
            )
        
        # Auto-create medical record if it doesn't exist
        medical_record_repo = MedicalRecordRepository(db)
        medical_record = await medical_record_repo.get_by_patient_id(patient_id)
        if not medical_record and medical_history:
            await medical_record_repo.create(
                patient_id=patient_id,
                registration_survey=medical_history
            )

        # Una sola unidad transaccional: triaje e historia clínica se
        # persisten juntos; el commit ocurre solo tras crear ambas.
        await db.commit()
        
    except HTTPException:
        await db.rollback()
        raise
    except Exception as exc:  # noqa: BLE001
        await db.rollback()
        # F2-06: nunca registrar str(exc) ni su mensaje (pueden contener
        # credenciales, DSN o SQL). Diagnóstico server-side sanitizado: solo
        # el tipo de excepción, nunca el mensaje ni el rastro de pila crudo.
        logger.error("Failed to create medical record for patient %s: %s", patient_id, type(exc).__name__)
        raise

    return TriageDataResponse.model_validate(triage_data)


@router.get("/{patient_id}/medical-history", response_model=TriageDataResponse)
async def get_medical_history(
    patient_id: int,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> TriageDataResponse:
    """
    Get patient medical history.
    
    Returns the patient's triage data including medical history and allergies.
    
    Requires authentication. Patients can only view their own medical history.
    Medical professionals (doctor, admin, staff) can view any patient's history.
    """
    # Check authorization: patients can only access their own data
    if current_user.role == UserRole.PATIENT and current_user.id != patient_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a los datos de otro paciente",
        )
    # Verify patient exists
    user_repo = UserRepository(db)
    patient = await user_repo.get_by_id(patient_id)
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Paciente no encontrado",
        )
    
    # Guard: patients must be identity-verified to view clinical data
    if current_user.role == UserRole.PATIENT and not patient.identity_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Su identidad no está verificada. Acérquese personalmente al hospital para validar su identidad y acceder a su historial clínico.",
        )
    
    # Get triage data
    triage_repo = TriageRepository(db)
    triage_data = await triage_repo.get_by_patient_id(patient_id)
    
    if not triage_data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró historial médico para este paciente",
        )
    
    return TriageDataResponse.model_validate(triage_data)


@router.get("/", response_model=list[PatientExportData])
async def list_all_patients(
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(require_role(["doctor", "admin", "staff"]))],
) -> list[PatientExportData]:
    """
    List all patients with their medical data for export.
    
    Returns all patients with their basic information and triage data.
    This endpoint is intended for staff to export patient data to Excel.
    Uses a single database query with a left join for optimal performance.
    
    Requires authentication and role: doctor, admin, or staff.
    Patients are not allowed to access this endpoint.
    """
    # Use a single query with left join to get patients and their triage data
    query = (
        select(User, TriageData)
        .outerjoin(TriageData, User.id == TriageData.patient_id)
        .where(User.role == UserRole.PATIENT)
        .order_by(User.id)
    )
    
    result = await db.execute(query)
    rows = result.all()
    
    # Build response from the joined results
    return [
        PatientExportData(
            id=user.id,
            dni=user.dni,
            full_name=user.full_name,
            is_active=user.is_active,
            medical_history=triage.medical_history if triage else None,
            allergies=triage.allergies if triage else None,
        )
        for user, triage in rows
    ]


@router.get("/{patient_id}/medical-record", response_model=MedicalRecordResponse)
async def get_medical_record(
    patient_id: int,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> MedicalRecordResponse:
    """
    Get patient's complete medical record.
    
    Returns the medical record including registration survey and all entries.
    
    Requires authentication. Patients can only view their own medical record.
    Medical professionals (doctor, admin, staff) can view any patient's record.
    """
    # Check authorization: patients can only access their own data
    if current_user.role == UserRole.PATIENT and current_user.id != patient_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a los datos de otro paciente",
        )
    # Verify patient exists
    user_repo = UserRepository(db)
    patient = await user_repo.get_by_id(patient_id)
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Paciente no encontrado",
        )
    
    # Guard: patients must be identity-verified to view clinical data
    if current_user.role == UserRole.PATIENT and not patient.identity_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Su identidad no está verificada. Acérquese personalmente al hospital para validar su identidad y acceder a su historia clínica.",
        )
    
    # Get medical record
    medical_record_repo = MedicalRecordRepository(db)
    medical_record = await medical_record_repo.get_by_patient_id(patient_id)
    
    if not medical_record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró historia clínica para este paciente",
        )
    
    return MedicalRecordResponse.model_validate(medical_record)


@router.post("/{patient_id}/medical-record/entries", response_model=MedicalRecordResponse)
async def add_medical_record_entry(
    patient_id: int,
    entry: MedicalRecordEntryCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(require_role(["doctor", "admin", "staff"]))],
) -> MedicalRecordResponse:
    """
    Add a new entry to patient's medical record.
    
    Entries can be consultations or laboratory results.
    
    Requires authentication and role: doctor, admin, or staff.
    Only medical professionals can add entries to medical records.
    """
    # Verify patient exists
    user_repo = UserRepository(db)
    patient = await user_repo.get_by_id(patient_id)
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Paciente no encontrado",
        )
    
    # Add entry to medical record
    medical_record_repo = MedicalRecordRepository(db)
    try:
        medical_record = await medical_record_repo.add_entry(
            patient_id=patient_id,
            entry=entry.model_dump()
        )
        return MedicalRecordResponse.model_validate(medical_record)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(e),
        )


@router.get("/{patient_id}/medical-record/pdf")
@limiter.limit("10/minute")
async def get_medical_record_pdf(
    request: Request,
    patient_id: int,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """
    Generate and download medical record as PDF.
    
    Rate limit: 10 requests per minute to prevent resource exhaustion from PDF generation.
    
    Requires authentication. Patients can only download their own medical record.
    Medical professionals (doctor, admin, staff) can download any patient's record.
    """
    # Check authorization: patients can only access their own data
    if current_user.role == UserRole.PATIENT and current_user.id != patient_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene permisos para acceder a los datos de otro paciente",
        )
    from app.services.pdf_service import generate_medical_record_pdf
    
    # Verify patient exists
    user_repo = UserRepository(db)
    patient = await user_repo.get_by_id(patient_id)
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Paciente no encontrado",
        )
    
    # Guard: patients must be identity-verified to view clinical data
    if current_user.role == UserRole.PATIENT and not patient.identity_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Su identidad no está verificada. Acérquese personalmente al hospital para validar su identidad y descargar su PDF clínico.",
        )
    
    # Generate PDF
    pdf_bytes = await generate_medical_record_pdf(patient_id, db)
    
    # Return as downloadable file
    return StreamingResponse(
        pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename=historia_clinica_{patient_id}.pdf"
        }
    )


@router.post("/allowed-persons/bulk", status_code=status.HTTP_201_CREATED)
async def bulk_create_allowed_persons(
    data: AllowedPersonBulkCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(require_role(["admin", "staff"]))],
):
    """
    Bulk create allowed persons (admin/staff only).
    
    Requires authentication and role: admin or staff.
    Only administrators can manage the allowed persons whitelist.
    """
    allowed_person_repo = AllowedPersonRepository(db)
    
    persons_data = [{"dni": p.dni, "full_name": p.full_name} for p in data.persons]
    created = await allowed_person_repo.bulk_create(persons_data)
    
    return {
        "message": f"Successfully created {len(created)} allowed persons",
        "count": len(created)
    }


@router.get("/export")
async def export_patients_excel(
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(require_role(["doctor", "admin", "staff"]))],
):
    """
    Export all patients to Excel.
    
    Generates an Excel file with all patients and their medical data
    (DNI, name, status, allergies, and medical history fields).
    
    Requires authentication and role: doctor, admin, or staff.
    """
    import io
    from datetime import datetime

    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    # Get all patients with triage data (same query as list_all_patients)
    query = (
        select(User, TriageData)
        .outerjoin(TriageData, User.id == TriageData.patient_id)
        .where(User.role == UserRole.PATIENT)
        .order_by(User.id)
    )

    result = await db.execute(query)
    rows = result.all()

    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No hay pacientes registrados para exportar",
        )

    # Create workbook and worksheet
    wb = Workbook()
    ws = wb.active
    ws.title = "Pacientes"

    # Headers
    headers = [
        "ID",
        "DNI",
        "Paciente",
        "Estado",
        "Alergias",
        "Enfermedades Crónicas",
        "Cirugías Previas",
        "Medicación Actual",
        "Antecedentes Familiares",
        "Hábitos",
        "Otros Datos Médicos",
    ]

    # Style for header row
    header_font = Font(bold=True)
    header_fill = PatternFill(type="solid", fgColor="FFE0E0E0")

    # Write headers
    for col, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=header)
        cell.font = header_font
        cell.fill = header_fill

    # Column widths
    widths = [10, 15, 30, 10, 30, 30, 30, 30, 30, 30, 30]
    for col, width in enumerate(widths, 1):
        ws.column_dimensions[chr(64 + col)].width = width

    # Write data rows
    for row_idx, (user, triage) in enumerate(rows, 2):
        medical_history = triage.medical_history if triage else {}
        if not isinstance(medical_history, dict):
            medical_history = {}

        ws.cell(row=row_idx, column=1, value=user.id)
        ws.cell(row=row_idx, column=2, value=user.dni)
        ws.cell(row=row_idx, column=3, value=user.full_name)
        ws.cell(
            row=row_idx, column=4, value="Activo" if user.is_active else "Inactivo"
        )
        ws.cell(row=row_idx, column=5, value=triage.allergies if triage else "N/A")
        ws.cell(
            row=row_idx,
            column=6,
            value=medical_history.get("chronic_diseases", "N/A"),
        )
        ws.cell(
            row=row_idx,
            column=7,
            value=medical_history.get("previous_surgeries", "N/A"),
        )
        ws.cell(
            row=row_idx,
            column=8,
            value=medical_history.get("current_medications", "N/A"),
        )
        ws.cell(
            row=row_idx,
            column=9,
            value=medical_history.get("family_history", "N/A"),
        )
        ws.cell(row=row_idx, column=10, value=medical_history.get("habits", "N/A"))
        ws.cell(
            row=row_idx,
            column=11,
            value=medical_history.get("other_medical_info", "N/A"),
        )

    # Save to BytesIO
    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    # Generate filename with current date
    date_str = datetime.now().strftime("%Y-%m-%d")
    filename = f"pacientes_{date_str}.xlsx"

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )
