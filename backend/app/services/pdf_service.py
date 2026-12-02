import logging
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path

from fpdf import FPDF
from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.medical_record_repository import MedicalRecordRepository
from app.repositories.user_repository import UserRepository

logger = logging.getLogger(__name__)

# Path to fonts directory
FONT_DIR = Path(__file__).parent / "fonts"


class MedicalRecordPDF(FPDF):
    """Custom PDF class for medical records."""
    
    def __init__(self):
        """Initialize PDF with UTF-8 font support."""
        super().__init__()
        
        # Default fallback
        self._font_family = "Helvetica"
        
        # Register DejaVu fonts for UTF-8 support (accents, tildes)
        font_path = FONT_DIR / "DejaVuSans.ttf"
        if font_path.exists():
            try:
                self.add_font("DejaVu", "", str(font_path), uni=True)
                self.add_font("DejaVu", "B", str(FONT_DIR / "DejaVuSans-Bold.ttf"), uni=True)
                self.add_font("DejaVu", "I", str(FONT_DIR / "DejaVuSans-Oblique.ttf"), uni=True)
                self._font_family = "DejaVu"
            except Exception as e:
                # If fonts are corrupted (as seen in the logs), fall back to Helvetica
                logger.warning("Failed to load custom fonts, falling back to Helvetica: %s", e)
                self._font_family = "Helvetica"
    
    def header(self):
        """Add header to each page."""
        self.set_font(self._font_family, 'B', 16)
        self.cell(0, 10, 'HospitalPro - Historia Clínica', align='C', new_x='LMARGIN', new_y='NEXT')
        self.ln(5)
    
    def footer(self):
        """Add footer to each page."""
        self.set_y(-15)
        self.set_font(self._font_family, 'I', 8)
        self.cell(0, 10, f'Página {self.page_no()}', align='C')


async def generate_medical_record_pdf(patient_id: int, db: AsyncSession) -> BytesIO:
    """
    Generate a PDF of a patient's medical record.
    
    Args:
        patient_id: The patient's user ID
        db: Database session
        
    Returns:
        BytesIO object containing the PDF data
    """
    # Get patient data
    user_repo = UserRepository(db)
    patient = await user_repo.get_by_id(patient_id)
    
    if not patient:
        raise ValueError(f"Patient {patient_id} not found")
    
    # Get medical record
    medical_record_repo = MedicalRecordRepository(db)
    medical_record = await medical_record_repo.get_by_patient_id(patient_id)
    
    if not medical_record:
        raise ValueError(f"No medical record found for patient {patient_id}")
    
    # Create PDF
    pdf = MedicalRecordPDF()
    pdf.add_page()
    
    # Patient Information
    pdf.set_font(pdf._font_family, 'B', 14)
    pdf.cell(0, 10, 'Datos del Paciente', new_x='LMARGIN', new_y='NEXT')
    pdf.set_font(pdf._font_family, '', 12)
    pdf.cell(0, 8, f'Nombre: {patient.full_name}', new_x='LMARGIN', new_y='NEXT')
    pdf.cell(0, 8, f'DNI: {patient.dni}', new_x='LMARGIN', new_y='NEXT')
    pdf.ln(5)
    
    # Registration Survey: los registros legacy pueden guardar
    # registration_survey como un valor JSON no-dict (string/número/lista);
    # la columna no restringe el tipo. No se asuma dict: un valor no-dict se
    # trata como encuesta vacía y la sección se omite, en lugar de lanzar
    # AttributeError y devolver 500 al descargar la historia clínica.
    survey = medical_record.registration_survey
    if isinstance(survey, dict) and survey:
        pdf.set_font(pdf._font_family, 'B', 14)
        pdf.cell(0, 10, 'Encuesta de Registro', new_x='LMARGIN', new_y='NEXT')
        pdf.set_font(pdf._font_family, '', 11)
        
        for key, value in survey.items():
            # Format key nicely
            formatted_key = key.replace('_', ' ').title()
            # Handle different value types sin truncamiento silencioso (HP-12).
            if isinstance(value, (list, dict)):
                value_str = str(value)
            else:
                value_str = str(value) if value else "N/A"
            
            # multi_cell renderiza con wrapping automático: texto largo no se trunca
            # y nunca se omite un campo en silencio; cualquier fallo se registra
            # y se propaga para que el documento no quede incompleto sin avisar.
            try:
                pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, f'{formatted_key}: {value_str}')
            except Exception as exc:
                logger.error("Fallo al renderizar campo de encuesta '%s': %s", formatted_key, exc)
                raise
        
        pdf.ln(5)
    
    # Medical History Entries
    if medical_record.entries:
        pdf.set_font(pdf._font_family, 'B', 14)
        pdf.cell(0, 10, 'Historial de Consultas y Laboratorios', new_x='LMARGIN', new_y='NEXT')
        
        for idx, entry in enumerate(medical_record.entries, 1):
            pdf.set_font(pdf._font_family, 'B', 12)
            pdf.cell(0, 8, f'Entrada #{idx}', new_x='LMARGIN', new_y='NEXT')
            
            pdf.set_font(pdf._font_family, '', 11)
            
            # Entry details sin truncamiento silencioso (HP-12): multi_cell con
            # wrapping, valores completos y fallo explícito si un campo no
            # renderiza (el documento nunca queda incompleto sin avisar).
            try:
                if 'timestamp' in entry:
                    pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, f"Fecha: {entry['timestamp']}")
                
                if 'entry_type' in entry:
                    entry_type = entry['entry_type']
                    type_label = 'Consulta' if entry_type == 'consultation' else 'Resultado de Laboratorio'
                    pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, f"Tipo: {type_label}")
                
                if 'specialty' in entry and entry['specialty']:
                    pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, f"Especialidad: {entry['specialty']}")
                
                if 'doctor_name' in entry and entry['doctor_name']:
                    pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, f"Doctor: {entry['doctor_name']}")
                
                if 'diagnosis' in entry and entry['diagnosis']:
                    pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, f"Diagnóstico: {entry['diagnosis']}")
                
                if 'notes' in entry and entry['notes']:
                    pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, f"Notas: {entry['notes']}")
                
                if 'results' in entry and entry['results']:
                    # Format results dict nicely
                    if isinstance(entry['results'], dict):
                        results_text = "Resultados: " + ", ".join([f"{k}: {v}" for k, v in entry['results'].items()])
                    else:
                        results_text = f"Resultados: {str(entry['results'])}"
                    pdf.multi_cell(pdf.w - pdf.l_margin - pdf.r_margin, 6, results_text)
            except Exception as exc:
                logger.error("Fallo al renderizar entrada #%d del historial médico: %s", idx, exc)
                raise
            
            pdf.ln(3)
    
    # Footer with generation date
    pdf.ln(10)
    pdf.set_font(pdf._font_family, 'I', 10)
    generation_date = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')
    pdf.cell(0, 8, f'Fecha de generación: {generation_date}', align='R', new_x='LMARGIN', new_y='NEXT')
    
    # Output to BytesIO
    pdf_bytes = BytesIO()
    pdf_output = pdf.output()
    pdf_bytes.write(pdf_output)
    pdf_bytes.seek(0)
    
    return pdf_bytes
