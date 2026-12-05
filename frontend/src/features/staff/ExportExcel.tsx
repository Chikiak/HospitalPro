import { useState } from 'react';
import { Download } from 'lucide-react';
import Button from '../../components/ui/Button';
import api from '../../lib/api';

export default function ExportExcel() {
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setIsExporting(true);
    setError(null);

    try {
      // Request Excel file from backend (server-side generation with openpyxl)
      const response = await api.get('/patients/export', {
        responseType: 'blob',
      });

      // Extract filename from Content-Disposition header, with fallback
      const contentDisposition = response.headers['content-disposition'];
      let filename = `pacientes_${new Date().toLocaleDateString('sv-SE')}.xlsx`;
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) {
          filename = match[1];
        }
      }

      // Create download link and trigger download
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

    } catch (err) {
      console.error('Error al exportar datos:', err);
      setError('Error al exportar los datos. Por favor, intente nuevamente.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Exportar Datos de Pacientes</h2>
          <p className="text-sm text-slate-500 mt-1">
            Descarga un archivo Excel con la información de todos los pacientes registrados
          </p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
          {error}
        </div>
      )}

      <div className="premium-card p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="bg-primary/10 p-3 rounded-xl">
              <Download className="h-6 w-6 text-primary" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900">Exportar a Excel</h3>
              <p className="text-sm text-slate-500 mt-1">
                El archivo incluirá: DNI, Nombre completo, Alergias y datos del historial médico
              </p>
            </div>
          </div>
          <Button
            onClick={handleExport}
            isLoading={isExporting}
            className="flex items-center gap-2 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {isExporting ? 'Exportando...' : 'Descargar Excel'}
          </Button>
        </div>
      </div>

      <div className="bg-blue-50 border border-blue-200 text-blue-700 px-4 py-3 rounded-lg">
        <p className="text-sm font-medium">
          <strong>Nota de Seguridad:</strong> Este archivo contiene información médica sensible. 
          Manéjelo con confidencialidad y de acuerdo a las políticas de privacidad del hospital.
        </p>
      </div>
    </div>
  );
}
