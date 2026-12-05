from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.user import UserRole


class UserCreate(BaseModel):
    """Schema for creating a user."""
    dni: str = Field(..., min_length=11, max_length=11, pattern=r"^\d{11}$", description="DNI/Cedula")
    password: str = Field(..., description="Password")
    full_name: str = Field(..., min_length=1, max_length=255, description="Full name")
    role: UserRole = Field(default=UserRole.PATIENT, description="User role")

    @field_validator("password", mode="before")
    @classmethod
    def validate_password(cls, v: str) -> str:
        """Longitud mínima de contraseña: regla central de 8 caracteres (F2-08)."""
        from app.core.password_policy import validate_min_password_length

        return validate_min_password_length(v)


class UserResponse(BaseModel):
    """Schema for user response."""
    model_config = ConfigDict(from_attributes=True)
    
    id: int
    dni: str
    full_name: str
    role: UserRole
    is_active: bool
    identity_verified: bool = False

    @field_validator("role", mode="before")
    @classmethod
    def normalize_role(cls, v):
        if isinstance(v, str):
            return v.lower()
        if hasattr(v, "value"):
            return v.value.lower()
        return v


class UserIdentityUpdate(BaseModel):
    """Schema para actualizar la propia identidad (DNI y nombre completo).

    Solo aplica mientras ``identity_verified`` sea False; una vez verificada
    la identidad, DNI y nombre son inmutables (ver PATCH /users/me).
    """

    dni: Optional[str] = Field(
        None,
        min_length=11,
        max_length=11,
        pattern=r"^\d{11}$",
        description="Nuevo DNI/Cedula",
    )
    full_name: Optional[str] = Field(
        None, min_length=1, max_length=255, description="Nombre completo"
    )
