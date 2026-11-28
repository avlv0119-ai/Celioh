<?php
/**
 * Lectura de recibos de nómina timbrados: CFDI 4.0 o 3.3 con complemento de
 * nómina 1.2 y Timbre Fiscal Digital. Celioh no timbra: lee lo que ya timbró
 * tu sistema de nómina o tu contador.
 */
declare(strict_types=1);

/** Devuelve los datos del recibo o lanza InvalidArgumentException con un mensaje legible. */
function leer_cfdi_nomina(string $xml): array
{
    if (strlen($xml) > XML_MAX_BYTES) {
        throw new InvalidArgumentException('El XML pesa más de 2 MB.');
    }
    if (stripos($xml, '<!DOCTYPE') !== false || stripos($xml, '<!ENTITY') !== false) {
        throw new InvalidArgumentException('El XML trae declaraciones no permitidas.');
    }
    $prev = libxml_use_internal_errors(true);
    $doc = new DOMDocument();
    $ok = $doc->loadXML($xml, LIBXML_NONET | LIBXML_NOBLANKS);
    libxml_clear_errors();
    libxml_use_internal_errors($prev);
    if (!$ok || !$doc->documentElement) {
        throw new InvalidArgumentException('No es un XML válido.');
    }
    $raiz = $doc->documentElement;
    if ($raiz->localName !== 'Comprobante') {
        throw new InvalidArgumentException('No es un CFDI (falta cfdi:Comprobante).');
    }
    if ($raiz->getAttribute('TipoDeComprobante') !== 'N') {
        throw new InvalidArgumentException('Este CFDI no es un recibo de nómina (su tipo no es «N»).');
    }
    $xp = new DOMXPath($doc);
    $uno = function (string $consulta, ?DOMNode $ctx = null) use ($xp): ?DOMElement {
        $n = $ctx ? $xp->query($consulta, $ctx) : $xp->query($consulta);
        $e = $n ? $n->item(0) : null;
        return $e instanceof DOMElement ? $e : null;
    };
    $nomina = $uno("//*[local-name()='Complemento']/*[local-name()='Nomina']");
    if (!$nomina) {
        throw new InvalidArgumentException('Falta el complemento de nómina.');
    }
    $tfd = $uno("//*[local-name()='Complemento']/*[local-name()='TimbreFiscalDigital']");
    if (!$tfd || !$tfd->getAttribute('UUID')) {
        throw new InvalidArgumentException('No está timbrado (falta el Timbre Fiscal Digital).');
    }
    $emisor = $uno("/*/*[local-name()='Emisor']");
    $receptor = $uno("/*/*[local-name()='Receptor']");
    $recNom = $uno("*[local-name()='Receptor']", $nomina);
    if (!$emisor || !$receptor) {
        throw new InvalidArgumentException('Faltan los datos del emisor o del receptor.');
    }

    $uuid = strtoupper(trim($tfd->getAttribute('UUID')));
    if (!preg_match('/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/', $uuid)) {
        throw new InvalidArgumentException('El folio fiscal (UUID) no es válido.');
    }
    $fecha = function (string $v, string $que): string {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
            throw new InvalidArgumentException("Falta o no es válida la {$que}.");
        }
        return $v;
    };
    $num = fn(?DOMElement $e, string $a) => $e && $e->getAttribute($a) !== '' ? round((float) $e->getAttribute($a), 2) : 0.0;

    $conceptos = function (string $nombre, callable $importe) use ($xp, $nomina): array {
        $l = [];
        foreach ($xp->query(".//*[local-name()='{$nombre}']", $nomina) as $e) {
            /** @var DOMElement $e */
            $l[] = [
                'tipo' => $e->getAttribute($nombre === 'Percepcion' ? 'TipoPercepcion' : ($nombre === 'Deduccion' ? 'TipoDeduccion' : 'TipoOtroPago')),
                'clave' => $e->getAttribute('Clave'),
                'concepto' => mb_substr($e->getAttribute('Concepto'), 0, 120),
                'importe' => round($importe($e), 2),
            ];
        }
        return $l;
    };
    $percepciones = $conceptos('Percepcion', fn($e) => (float) $e->getAttribute('ImporteGravado') + (float) $e->getAttribute('ImporteExento'));
    $deducciones = $conceptos('Deduccion', fn($e) => (float) $e->getAttribute('Importe'));
    $otros = $conceptos('OtroPago', fn($e) => (float) $e->getAttribute('Importe'));

    $fechaTimbrado = $tfd->getAttribute('FechaTimbrado');
    return [
        'version' => $raiz->getAttribute('Version'),
        'uuid' => $uuid,
        'serie' => mb_substr($raiz->getAttribute('Serie'), 0, 25) ?: null,
        'folio' => mb_substr($raiz->getAttribute('Folio'), 0, 40) ?: null,
        'emisor_rfc' => strtoupper($emisor->getAttribute('Rfc')),
        'emisor_nombre' => mb_substr($emisor->getAttribute('Nombre'), 0, 254) ?: null,
        'receptor_rfc' => strtoupper($receptor->getAttribute('Rfc')),
        'receptor_nombre' => $receptor->getAttribute('Nombre'),
        'curp' => $recNom ? strtoupper($recNom->getAttribute('Curp')) : '',
        'num_empleado' => $recNom ? trim($recNom->getAttribute('NumEmpleado')) : '',
        'tipo_nomina' => $nomina->getAttribute('TipoNomina') === 'E' ? 'E' : 'O',
        'fecha_pago' => $fecha($nomina->getAttribute('FechaPago'), 'fecha de pago'),
        'periodo_inicio' => $fecha($nomina->getAttribute('FechaInicialPago'), 'fecha inicial del periodo'),
        'periodo_fin' => $fecha($nomina->getAttribute('FechaFinalPago'), 'fecha final del periodo'),
        'dias_pagados' => $nomina->getAttribute('NumDiasPagados') !== '' ? (float) $nomina->getAttribute('NumDiasPagados') : null,
        'total_percepciones' => $num($nomina, 'TotalPercepciones'),
        'total_deducciones' => $num($nomina, 'TotalDeducciones'),
        'total_otros_pagos' => $num($nomina, 'TotalOtrosPagos'),
        'neto' => $num($raiz, 'Total'),
        'fecha_timbrado' => preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/', $fechaTimbrado) ? str_replace('T', ' ', $fechaTimbrado) : null,
        'detalle' => ['percepciones' => $percepciones, 'deducciones' => $deducciones, 'otros_pagos' => $otros],
    ];
}

/** Colaborador de la empresa al que pertenece el recibo: por RFC, luego CURP, luego número. */
function empleado_de_recibo(int $orgId, array $r): ?array
{
    $buscar = function (string $col, string $valor) use ($orgId): ?array {
        if ($valor === '') {
            return null;
        }
        return fila("SELECT id, nombre, numero_empleado, activo FROM empleados WHERE organizacion_id = ? AND {$col} = ?
                      ORDER BY activo DESC, id DESC LIMIT 1", [$orgId, $valor]) ?: null;
    };
    foreach ([['rfc', $r['receptor_rfc'], 'RFC'], ['curp', $r['curp'], 'CURP'], ['numero_empleado', $r['num_empleado'], 'N° de empleado']] as [$col, $v, $como]) {
        if ($e = $buscar($col, (string) $v)) {
            return $e + ['como' => $como];
        }
    }
    return null;
}

/** Formato del recibo para la app y el Hub. */
function recibo_publico(array $r): array
{
    return [
        'id' => (int) $r['id'],
        'uuid' => $r['uuid'],
        'serie' => $r['serie'],
        'folio' => $r['folio'],
        'emisor' => ['rfc' => $r['emisor_rfc'], 'nombre' => $r['emisor_nombre']],
        'tipo_nomina' => $r['tipo_nomina'],
        'fecha_pago' => $r['fecha_pago'],
        'periodo_inicio' => $r['periodo_inicio'],
        'periodo_fin' => $r['periodo_fin'],
        'dias_pagados' => $r['dias_pagados'] !== null ? (float) $r['dias_pagados'] : null,
        'percepciones' => (float) $r['total_percepciones'],
        'deducciones' => (float) $r['total_deducciones'],
        'otros_pagos' => (float) $r['total_otros_pagos'],
        'neto' => (float) $r['neto'],
        'detalle' => $r['detalle'] ? json_decode($r['detalle'], true) : null,
        'fecha_timbrado' => $r['fecha_timbrado'],
        'tiene_pdf' => (bool) $r['archivo_pdf'],
        'subido_ms' => ms_desde_utc($r['subido_en']),
        'visto_ms' => $r['visto_en'] ? ms_desde_utc($r['visto_en']) : null,
        'acuse_ms' => $r['acuse_en'] ? ms_desde_utc($r['acuse_en']) : null,
    ];
}
