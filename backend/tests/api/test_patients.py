from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token
from app.models.user import User, UserRole
from app.repositories.allowed_person_repository import AllowedPersonRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.repositories.triage_repository import TriageRepository


@pytest.mark.asyncio
async def test_list_all_patients_empty(client: AsyncClient, test_db: AsyncSession):
    """Test listing patients when database is empty."""
    # Create staff user directly in DB (not via public registration)
    test_db.add(
        User(
            dni="99999999999",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()
    
    # Create token for staff
    token = create_access_token({"sub": "99999999999", "role": "staff"})
    headers = {"Authorization": f"Bearer {token}"}
    
    response = await client.get("/patients/", headers=headers)
    
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, list)
    assert len(data) == 0


@pytest.mark.asyncio
async def test_list_all_patients_with_data(client: AsyncClient, test_db: AsyncSession):
    """Test listing patients with patient data."""
    # Create staff user directly in DB (not via public registration)
    test_db.add(
        User(
            dni="99999999999",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()
    
    # Add patient DNI to allowed persons list
    allowed_repo = AllowedPersonRepository(test_db)
    await allowed_repo.bulk_create([{"dni": "98765432101"}])
    
    # Create a patient user via public registration
    patient_response = await client.post(
        "/auth/users/register",
        json={
            "dni": "98765432101",
            "password": "testpassword123",
            "full_name": "Test Patient",
            "role": "patient",
        },
    )
    assert patient_response.status_code == 201
    patient = patient_response.json()
    patient_id = patient["id"]
    
    # Create token for staff to add medical history
    staff_token = create_access_token({"sub": "99999999999", "role": "staff"})
    staff_headers = {"Authorization": f"Bearer {staff_token}"}
    
    # Add medical history for the patient
    await client.patch(
        f"/patients/{patient_id}/medical-history",
        json={
            "medical_history": {
                "chronic_diseases": "Diabetes",
                "current_medications": "Metformin"
            },
            "allergies": "Penicillin"
        },
        headers=staff_headers,
    )
    
    # List all patients
    response = await client.get("/patients/", headers=staff_headers)
    
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, list)
    assert len(data) >= 1
    
    # Find our test patient
    test_patient = next((p for p in data if p["dni"] == "98765432101"), None)
    assert test_patient is not None
    assert test_patient["full_name"] == "Test Patient"
    assert test_patient["allergies"] == "Penicillin"
    assert test_patient["medical_history"]["chronic_diseases"] == "Diabetes"


@pytest.mark.asyncio
async def test_list_patients_excludes_non_patients(client: AsyncClient, test_db: AsyncSession):
    """Test that listing patients only returns users with patient role."""
    # Create staff user directly in DB (not via public registration)
    test_db.add(
        User(
            dni="99999999999",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()
    
    # Create a patient
    allowed_repo = AllowedPersonRepository(test_db)
    await allowed_repo.bulk_create([{"dni": "11111111111"}])
    
    await client.post(
        "/auth/users/register",
        json={
            "dni": "11111111111",
            "password": "testpassword123",
            "full_name": "Patient User",
            "role": "patient",
        },
    )
    
    # Create a doctor directly in DB (not via public registration)
    test_db.add(
        User(
            dni="22222222222",
            hashed_password="hashed",
            full_name="Doctor User",
            role=UserRole.DOCTOR,
            is_active=True,
        )
    )
    await test_db.commit()
    
    # Create token for staff
    token = create_access_token({"sub": "99999999999", "role": "staff"})
    headers = {"Authorization": f"Bearer {token}"}
    
    # List all patients
    response = await client.get("/patients/", headers=headers)
    
    assert response.status_code == 200
    data = response.json()
    
    # Check that only patient role users are returned
    patient_dnis = [p["dni"] for p in data]
    assert "11111111111" in patient_dnis
    assert "22222222222" not in patient_dnis


@pytest.mark.asyncio
async def test_list_patients_without_medical_history(client: AsyncClient, test_db: AsyncSession):
    """Test listing patients who haven't filled medical history yet."""
    # Create staff user directly in DB (not via public registration)
    test_db.add(
        User(
            dni="99999999999",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()
    
    # Create a patient without medical history
    allowed_repo = AllowedPersonRepository(test_db)
    await allowed_repo.bulk_create([{"dni": "33333333333"}])
    
    patient_response = await client.post(
        "/auth/users/register",
        json={
            "dni": "33333333333",
            "password": "testpassword123",
            "full_name": "New Patient",
            "role": "patient",
        },
    )
    assert patient_response.status_code == 201
    
    # Create token for staff
    token = create_access_token({"sub": "99999999999", "role": "staff"})
    headers = {"Authorization": f"Bearer {token}"}
    
    # List all patients
    response = await client.get("/patients/", headers=headers)
    
    assert response.status_code == 200
    data = response.json()
    
    # Find our test patient
    test_patient = next((p for p in data if p["dni"] == "33333333333"), None)
    assert test_patient is not None
    assert test_patient["full_name"] == "New Patient"
    assert test_patient["medical_history"] is None
    assert test_patient["allergies"] is None


@pytest.mark.asyncio
async def test_update_allergies_preserves_medical_history(client: AsyncClient, test_db: AsyncSession):
    """Regression: updating only allergies must not erase existing medical_history."""
    # Staff user
    test_db.add(
        User(
            dni="99999999999",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()

    # Allowed person + patient
    allowed_repo = AllowedPersonRepository(test_db)
    await allowed_repo.bulk_create([{"dni": "55555555555"}])

    patient_response = await client.post(
        "/auth/users/register",
        json={
            "dni": "55555555555",
            "password": "testpassword123",
            "full_name": "Test Patient",
            "role": "patient",
        },
    )
    assert patient_response.status_code == 201
    patient_id = patient_response.json()["id"]

    # Seed medical history via staff
    staff_token = create_access_token({"sub": "99999999999", "role": "staff"})
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    seed_response = await client.patch(
        f"/patients/{patient_id}/medical-history",
        json={
            "medical_history": {
                "chronic_diseases": "Diabetes",
                "current_medications": "Metformin",
            },
            "allergies": "Penicillin",
        },
        headers=staff_headers,
    )
    assert seed_response.status_code == 200

    # Update ONLY allergies (no medical_history key in payload)
    update_response = await client.patch(
        f"/patients/{patient_id}/medical-history",
        json={"allergies": "Sulfonamides"},
        headers=staff_headers,
    )
    assert update_response.status_code == 200
    update_data = update_response.json()
    assert update_data["allergies"] == "Sulfonamides"
    assert update_data["medical_history"] is not None
    assert update_data["medical_history"]["chronic_diseases"] == "Diabetes"
    assert update_data["medical_history"]["current_medications"] == "Metformin"

    # medical_history must be preserved
    response = await client.get(
        f"/patients/{patient_id}/medical-history", headers=staff_headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["allergies"] == "Sulfonamides"
    assert data["medical_history"] is not None
    assert data["medical_history"]["chronic_diseases"] == "Diabetes"
    assert data["medical_history"]["current_medications"] == "Metformin"


@pytest.mark.asyncio
async def test_update_allergies_with_empty_medical_history_preserves_existing(
    client: AsyncClient, test_db: AsyncSession
):
    """Regression: PATCH with medical_history={} must not erase existing history.

    Covers the branch ``if not medical_history: medical_history = None``: an empty
    object is normalized to None and the repository leaves the stored value intact.
    """
    # Staff user
    test_db.add(
        User(
            dni="99999999999",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()

    # Allowed person + patient
    allowed_repo = AllowedPersonRepository(test_db)
    await allowed_repo.bulk_create([{"dni": "66666666666"}])

    patient_response = await client.post(
        "/auth/users/register",
        json={
            "dni": "66666666666",
            "password": "testpassword123",
            "full_name": "Test Patient",
            "role": "patient",
        },
    )
    assert patient_response.status_code == 201
    patient_id = patient_response.json()["id"]

    # Seed medical history + allergies via staff
    staff_token = create_access_token({"sub": "99999999999", "role": "staff"})
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    seed_response = await client.patch(
        f"/patients/{patient_id}/medical-history",
        json={
            "medical_history": {
                "chronic_diseases": "Diabetes",
                "current_medications": "Metformin",
            },
            "allergies": "Penicillin",
        },
        headers=staff_headers,
    )
    assert seed_response.status_code == 200

    # Update allergies with an empty medical_history object
    update_response = await client.patch(
        f"/patients/{patient_id}/medical-history",
        json={"medical_history": {}, "allergies": "Latex"},
        headers=staff_headers,
    )
    assert update_response.status_code == 200
    update_data = update_response.json()
    assert update_data["allergies"] == "Latex"
    assert update_data["medical_history"] is not None
    assert update_data["medical_history"]["chronic_diseases"] == "Diabetes"
    assert update_data["medical_history"]["current_medications"] == "Metformin"

    # Confirmed by a subsequent GET
    response = await client.get(
        f"/patients/{patient_id}/medical-history", headers=staff_headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["allergies"] == "Latex"
    assert data["medical_history"] is not None
    assert data["medical_history"]["chronic_diseases"] == "Diabetes"
    assert data["medical_history"]["current_medications"] == "Metformin"


async def _create_patient_for_triage(client: AsyncClient, test_db: AsyncSession, dni: str) -> int:
    """Crea un paciente y devuelve su id; el staff ya debe existir en test_db."""
    allowed_repo = AllowedPersonRepository(test_db)
    await allowed_repo.bulk_create([{"dni": dni}])
    response = await client.post(
        "/auth/users/register",
        json={
            "dni": dni,
            "password": "testpassword123",
            "full_name": "Test Patient",
            "role": "patient",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.mark.asyncio
async def test_update_medical_history_creates_triage_and_record_atomically(
    client: AsyncClient, test_db: AsyncSession
):
    """Camino feliz: triaje e historia clínica se persisten en una sola transacción."""
    test_db.add(
        User(
            dni="81111111100",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()

    patient_id = await _create_patient_for_triage(client, test_db, "81111111101")

    staff_token = create_access_token({"sub": "81111111100", "role": "staff"})
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    medical_history = {
        "chronic_diseases": "Diabetes",
        "current_medications": "Metformin",
    }

    response = await client.patch(
        f"/patients/{patient_id}/medical-history",
        json={"medical_history": medical_history, "allergies": "Penicillin"},
        headers=staff_headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["medical_history"] == medical_history
    assert body["allergies"] == "Penicillin"

    # Ambas escrituras persisten en la misma unidad transaccional
    triage_repo = TriageRepository(test_db)
    triage_data = await triage_repo.get_by_patient_id(patient_id)
    assert triage_data is not None
    assert triage_data.medical_history == medical_history
    assert triage_data.allergies == "Penicillin"

    medical_record_repo = MedicalRecordRepository(test_db)
    medical_record = await medical_record_repo.get_by_patient_id(patient_id)
    assert medical_record is not None
    assert medical_record.registration_survey == medical_history


@pytest.mark.asyncio
async def test_update_medical_history_falla_entre_triage_e_historia_hace_rollback(
    client: AsyncClient, test_db: AsyncSession
):
    """Si falla la creación de la historia clínica, se revierte también el triaje y el cliente recibe error."""
    test_db.add(
        User(
            dni="81111111200",
            hashed_password="hashed",
            full_name="Staff User",
            role=UserRole.STAFF,
            is_active=True,
        )
    )
    await test_db.commit()

    patient_id = await _create_patient_for_triage(client, test_db, "81111111201")

    staff_token = create_access_token({"sub": "81111111200", "role": "staff"})
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    # Inyecta un fallo entre la escritura de triaje y la creación de historia
    with patch.object(
        MedicalRecordRepository,
        "create",
        new_callable=AsyncMock,
        side_effect=Exception("fallo forzado: historia clínica"),
    ):
        response = await client.patch(
            f"/patients/{patient_id}/medical-history",
            json={
                "medical_history": {"chronic_diseases": "Diabetes"},
                "allergies": "Penicillin",
            },
            headers=staff_headers,
        )

    # El cliente recibe una respuesta de error, no éxito engañoso
    assert response.status_code == 500, response.text

    # Rollback de ambas escrituras: no triaje huérfano, no historia
    triage_repo = TriageRepository(test_db)
    assert await triage_repo.get_by_patient_id(patient_id) is None

    medical_record_repo = MedicalRecordRepository(test_db)
    assert await medical_record_repo.get_by_patient_id(patient_id) is None
