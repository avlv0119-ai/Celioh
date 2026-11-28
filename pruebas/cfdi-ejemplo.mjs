// CFDI 4.0 de nómina 1.2 de EJEMPLO (no timbrado ante el SAT; datos ficticios) para pruebas.
import crypto from 'node:crypto';

export function cfdiNomina({
  rfc = 'TELC900101AB1', curp = 'TELC900101MNLRRR09', numero = '2001', nombre = 'CARLA TREVIÑO (PRUEBA)',
  fechaPago = '2026-11-15', inicio = '2026-11-01', fin = '2026-11-15', uuid = crypto.randomUUID().toUpperCase(),
  percepciones = [['001', 'Sueldo', 7500]], deducciones = [['002', 'ISR', 820.35], ['001', 'IMSS', 210.4]], otros = [],
  tipo = 'N',
} = {}) {
  const tp = percepciones.reduce((s, x) => s + x[2], 0);
  const td = deducciones.reduce((s, x) => s + x[2], 0);
  const to = otros.reduce((s, x) => s + x[2], 0);
  const total = (tp + to - td).toFixed(2);
  return `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:nomina12="http://www.sat.gob.mx/nomina12"
  xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Serie="NOM" Folio="${Math.floor(Math.random() * 99999)}"
  Fecha="${fechaPago}T10:00:00" SubTotal="${(tp + to).toFixed(2)}" Descuento="${td.toFixed(2)}" Moneda="MXN" Total="${total}"
  TipoDeComprobante="${tipo}" Exportacion="01" MetodoPago="PUE" LugarExpedicion="64000">
  <cfdi:Emisor Rfc="EKU9003173C9" Nombre="ESCUELA KEMPER URGATE (PRUEBA)" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="${rfc}" Nombre="${nombre}" DomicilioFiscalReceptor="64000" RegimenFiscalReceptor="605" UsoCFDI="CN01"/>
  <cfdi:Conceptos><cfdi:Concepto ClaveProdServ="84111505" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago de nómina"
    ValorUnitario="${(tp + to).toFixed(2)}" Importe="${(tp + to).toFixed(2)}" Descuento="${td.toFixed(2)}" ObjetoImp="01"/></cfdi:Conceptos>
  <cfdi:Complemento>
    <nomina12:Nomina Version="1.2" TipoNomina="O" FechaPago="${fechaPago}" FechaInicialPago="${inicio}" FechaFinalPago="${fin}"
      NumDiasPagados="15.000" TotalPercepciones="${tp.toFixed(2)}" TotalDeducciones="${td.toFixed(2)}"${otros.length ? ` TotalOtrosPagos="${to.toFixed(2)}"` : ''}>
      <nomina12:Emisor RegistroPatronal="Y5412345101"/>
      <nomina12:Receptor Curp="${curp}" NumSeguridadSocial="01234567890" TipoContrato="01" TipoRegimen="02"
        NumEmpleado="${numero}" PeriodicidadPago="04" ClaveEntFed="NLE" Puesto="Ejecutiva"/>
      <nomina12:Percepciones TotalSueldos="${tp.toFixed(2)}" TotalGravado="${tp.toFixed(2)}" TotalExento="0.00">
        ${percepciones.map(([c, n, i]) => `<nomina12:Percepcion TipoPercepcion="${c}" Clave="${c}" Concepto="${n}" ImporteGravado="${i.toFixed(2)}" ImporteExento="0.00"/>`).join('')}
      </nomina12:Percepciones>
      <nomina12:Deducciones TotalImpuestosRetenidos="0.00" TotalOtrasDeducciones="${td.toFixed(2)}">
        ${deducciones.map(([c, n, i]) => `<nomina12:Deduccion TipoDeduccion="${c}" Clave="${c}" Concepto="${n}" Importe="${i.toFixed(2)}"/>`).join('')}
      </nomina12:Deducciones>
      ${otros.length ? `<nomina12:OtrosPagos>${otros.map(([c, n, i]) => `<nomina12:OtroPago TipoOtroPago="${c}" Clave="${c}" Concepto="${n}" Importe="${i.toFixed(2)}"/>`).join('')}</nomina12:OtrosPagos>` : ''}
    </nomina12:Nomina>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="${uuid}" FechaTimbrado="${fechaPago}T10:05:00" RfcProvCertif="SPR190613I52"
      SelloCFD="PRUEBA" NoCertificadoSAT="30001000000500003456" SelloSAT="PRUEBA"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
}

/** PDF mínimo válido para pruebas. */
export function pdfEjemplo(texto = 'Recibo de PRUEBA') {
  const contenido = `BT /F1 18 Tf 72 720 Td (${texto}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

/** PNG de 2×2 (para probar imágenes de avisos). */
export const PNG_2X2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAA7EAAAOxAGVKw4bAAAAFklEQVQImWO0rdnFwMDAxMDAwMDAAAAREQF34nLRJwAAAABJRU5ErkJggg==', 'base64');
