"""Pruebas de HP-05 (backend): síntomas en admisión e identidad inmutable.

Cubre los requisitos del despacho HP-05:
- Síntomas en el contrato de escritura de admisión con límite explícito
  (máximo 2000 caracteres, error claro al excederlo) y round-trip de lectura.
- Identidad inmutable tras validar: 409 al cambiar DNI/nombre de un usuario
  con identity_verified=true; permitido mientras sea false.
- Unicidad de DNI solo contra usuarios VALIDADOS (identity_verified=true);
  las colisiones entre no validados se permiten a propósito (regla
  documentada en app/models/user.py y app/api/endpoints/auth.py).
"""
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token
from app.models.user import User, UserRole


def _make_token(dni: str, role: str = "patient") -> str:
    return create_access_token(data={"sub": dni, "role": role})


async def _create_user(
    test_db: AsyncSession,
    dni: str,
    full_name: str,
    identity_verified: bool = False,
    role: UserRole = UserRole.PATIENT,
) -> User:
    """Crea un usuario directamente en la base de datos y lo devuelve."""
    test_db.add(
        User(
            dni=dni,
            hashed_password="hashed",
            full_name=full_name,
            role=role,
            is_active=True,
            identity_verified=identity_verified,
        )
    )
    await test_db.commit()
    result = await test_db.execute(select(User).where(User.dni == dni))
    return result.scalar_one()


# ── síntomas en la escritura de admisión ────────────────────────────────


@pytest.mark.asyncio
async def test_symptoms_round_trip_en_admision(
    client: AsyncClient, test_db: AsyncSession
):
    """El síntoma enviado en la admisión se guarda y se recupera (round-trip)."""
    patient = await _create_user(
        test_db, "60000000101", "Paciente Síntomas", identity_verified=True
    )
    token = _make_token(patient.dni)
    headers = {"Authorization": f"Bearer {token}"}

    symptoms = "Dolor abdominal leve y fiebre de 38.5 desde ayer"

    response = await client.patch(
        f"/patients/{patient.id}/medical-history",
        json={"medical_history": {"symptoms": symptoms}, "allergies": "Ninguna"},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["medical_history"]["symptoms"] == symptoms

    # Recuperado por GET (mismo contrato de lectura)
    get_response = await client.get(
        f"/patients/{patient.id}/medical-history", headers=headers
    )
    assert get_response.status_code == 200, get_response.text
    assert get_response.json()["medical_history"]["symptoms"] == symptoms


@pytest.mark.asyncio
async def test_symptoms_excede_limite_devuelve_422(
    client: AsyncClient, test_db: AsyncSession
):
    """Un síntoma de más de 2000 caracteres se rechaza con 422 claro."""
    patient = await _create_user(
        test_db, "60000000102", "Paciente Límite", identity_verified=True
    )
    token = _make_token(patient.dni)
    headers = {"Authorization": f"Bearer {token}"}

    long_symptoms = "x" * 2001

    response = await client.patch(
        f"/patients/{patient.id}/medical-history",
        json={"medical_history": {"symptoms": long_symptoms}},
        headers=headers,
    )
    assert response.status_code == 422, response.text

    # Exactamente 2000 caracteres se acepta (límite inclusivo)
    ok = await client.patch(
        f"/patients/{patient.id}/medical-history",
        json={"medical_history": {"symptoms": "y" * 2000}},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text


# ── identidad inmutable tras validar ────────────────────────────────────


@pytest.mark.asyncio
async def test_usuario_validado_no_puede_cambiar_identidad(
    client: AsyncClient, test_db: AsyncSession
):
    """Usuario validado que intenta cambiar DNI o nombre recibe 409."""
    patient = await _create_user(
        test_db, "60000000201", "Juan Pérez", identity_verified=True
    )
    token = _make_token(patient.dni)
    headers = {"Authorization": f"Bearer {token}"}

    response = await client.patch(
        "/auth/users/me",
        json={"dni": "60000000202", "full_name": "Juan Pérez Modificado"},
        headers=headers,
    )
    assert response.status_code == 409, response.text
    detail = response.json()["detail"].lower()
    assert "identidad" in detail or "verific" in detail

    # No cambió nada en la base de datos
    result = await test_db.execute(select(User).where(User.id == patient.id))
    unchanged = result.scalar_one()
    assert unchanged.dni == "60000000201"
    assert unchanged.full_name == "Juan Pérez"


@pytest.mark.asyncio
async def test_usuario_no_validado_puede_cambiar_identidad(
    client: AsyncClient, test_db: AsyncSession
):
    """Usuario NO validado puede cambiar DNI y nombre (200 y se persiste)."""
    patient = await _create_user(
        test_db, "60000000202", "Ana López", identity_verified=False
    )
    token = _make_token(patient.dni)
    headers = {"Authorization": f"Bearer {token}"}

    response = await client.patch(
        "/auth/users/me",
        json={"dni": "60000000203", "full_name": "Ana López Casada"},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["dni"] == "60000000203"
    assert data["full_name"] == "Ana López Casada"

    result = await test_db.execute(select(User).where(User.id == patient.id))
    updated = result.scalar_one()
    assert updated.dni == "60000000203"
    assert updated.full_name == "Ana López Casada"
    assert updated.identity_verified is False


# ── unicidad de DNI solo contra usuarios validados ──────────────────────


@pytest.mark.asyncio
async def test_dni_contra_validado_rechazado(
    client: AsyncClient, test_db: AsyncSession
):
    """Un no validado no puede adoptar el DNI de un usuario validado (409)."""
    validated = await _create_user(
        test_db, "60000000301", "Validado Uno", identity_verified=True
    )
    editor = await _create_user(
        test_db, "60000000302", "No Validado Dos", identity_verified=False
    )
    token = _make_token(editor.dni)
    headers = {"Authorization": f"Bearer {token}"}

    response = await client.patch(
        "/auth/users/me",
        json={"dni": validated.dni},
        headers=headers,
    )
    assert response.status_code == 409, response.text
    assert "validado" in response.json()["detail"].lower()


@pytest.mark.asyncio
async def test_dni_contra_otro_no_validado_permitido(
    client: AsyncClient, test_db: AsyncSession
):
    """Un no validado puede adoptar el DNI de otro no validado (200)."""
    a = await _create_user(
        test_db, "60000000401", "No Validado A", identity_verified=False
    )
    b = await _create_user(
        test_db, "60000000402", "No Validado B", identity_verified=False
    )
    token = _make_token(b.dni)
    headers = {"Authorization": f"Bearer {token}"}

    response = await client.patch(
        "/auth/users/me",
        json={"dni": a.dni},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["dni"] == a.dni

    result = await test_db.execute(select(User).where(User.id == b.id))
    assert result.scalar_one().dni == a.dni
