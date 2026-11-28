<?php
/**
 * Ficha del colaborador: validación y normalización de datos mexicanos.
 * Devuelve errores en lugar de cortar, para poder reportar fila por fila al importar.
 */
declare(strict_types=1);

const CAMPOS_FICHA = [
    'unidad', 'puesto', 'salario', 'salario_periodo', 'fecha_ingreso', 'nss', 'rfc', 'curp',
    'correo', 'celular', 'calle', 'numero_domicilio', 'colonia', 'cp',
    'tipo_sangre', 'emergencia_nombre', 'emergencia_telefono',
];
const TIPOS_SANGRE = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

const ETIQUETAS_FICHA = [
    'unidad' => 'Unidad', 'puesto' => 'Puesto', 'salario' => 'Salario', 'salario_periodo' => 'Periodo del salario',
    'fecha_ingreso' => 'Fecha de ingreso', 'nss' => 'NSS', 'rfc' => 'RFC', 'curp' => 'CURP',
    'correo' => 'Correo electrónico', 'celular' => 'Celular', 'calle' => 'Calle', 'numero_domicilio' => 'Número',
    'colonia' => 'Colonia', 'cp' => 'CP', 'tipo_sangre' => 'Tipo de sangre', 'emergencia_nombre' => 'Contacto de emergencia',
    'emergencia_telefono' => 'Teléfono de emergencia',
];

function mayusculas_sin_espacios(string $v): string
{
    return mb_strtoupper(preg_replace('/[\s\-.]+/u', '', $v));
}

/**
 * Valida solo los campos presentes en $d (los ausentes no se tocan).
 * Texto vacío = borrar el dato (NULL).
 * @return array{0: array, 1: array<string,string>}  [valores normalizados, errores por campo]
 */
function validar_ficha(array $d): array
{
    $v = [];
    $e = [];
    $texto = function (string $k, int $max) use ($d, &$v, &$e) {
        $t = trim((string) $d[$k]);
        if ($t === '') { $v[$k] = null; return; }
        if (mb_strlen($t) > $max) { $e[$k] = ETIQUETAS_FICHA[$k] . " demasiado largo (máximo {$max})."; return; }
        $v[$k] = $t;
    };

    foreach (CAMPOS_FICHA as $k) {
        if (!array_key_exists($k, $d)) {
            continue;
        }
        $crudo = $d[$k];
        $vacio = $crudo === null || trim((string) $crudo) === '';
        switch ($k) {
            case 'unidad': case 'puesto': case 'colonia': case 'emergencia_nombre': $texto($k, 120); break;
            case 'tipo_sangre':
                if ($vacio) { $v[$k] = null; break; }
                $t = strtoupper(str_replace([' ', 'POSITIVO', 'NEGATIVO', 'POS', 'NEG'], ['', '+', '-', '+', '-'], mb_strtoupper(trim((string) $crudo))));
                $t = str_replace('0', 'O', $t);
                if (!in_array($t, TIPOS_SANGRE, true)) { $e[$k] = 'Tipo de sangre inválido (O+, O-, A+, A-, B+, B-, AB+ o AB-).'; break; }
                $v[$k] = $t;
                break;
            case 'emergencia_telefono':
                if ($vacio) { $v[$k] = null; break; }
                $t = preg_replace('/\D/', '', (string) $crudo);
                if (strlen($t) === 12 && str_starts_with($t, '52')) $t = substr($t, 2);
                if (!preg_match('/^\d{10}$/', $t)) { $e[$k] = 'El teléfono de emergencia debe tener 10 dígitos.'; break; }
                $v[$k] = $t;
                break;
            case 'calle': $texto($k, 150); break;
            case 'numero_domicilio': $texto($k, 20); break;
            case 'salario':
                if ($vacio) { $v[$k] = null; break; }
                $n = str_replace([',', '$', ' ', 'MXN'], '', (string) $crudo);
                if (!is_numeric($n) || (float) $n < 0 || (float) $n > 99999999) { $e[$k] = 'Salario inválido.'; break; }
                $v[$k] = round((float) $n, 2);
                break;
            case 'salario_periodo':
                if ($vacio) { $v[$k] = null; break; }
                $p = mb_strtolower(trim((string) $crudo));
                if (!in_array($p, ['diario', 'semanal', 'quincenal', 'mensual'], true)) { $e[$k] = 'Periodo del salario inválido.'; break; }
                $v[$k] = $p;
                break;
            case 'fecha_ingreso':
                if ($vacio) { $v[$k] = null; break; }
                $f = fecha_ymd(trim((string) $crudo));
                if (!$f || $f < '1950-01-01' || $f > date('Y-m-d', strtotime('+1 year'))) { $e[$k] = 'Fecha de ingreso inválida (usa AAAA-MM-DD).'; break; }
                $v[$k] = $f;
                break;
            case 'nss':
                if ($vacio) { $v[$k] = null; break; }
                $n = preg_replace('/\D/', '', (string) $crudo);
                if (strlen($n) === 10) $n = '0' . $n; // Excel quita el cero inicial
                if (!preg_match('/^\d{11}$/', $n)) { $e[$k] = 'El NSS debe tener 11 dígitos.'; break; }
                $v[$k] = $n;
                break;
            case 'rfc':
                if ($vacio) { $v[$k] = null; break; }
                $r = mayusculas_sin_espacios((string) $crudo);
                if (!preg_match('/^[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}$/u', $r)) { $e[$k] = 'RFC inválido (13 caracteres: 4 letras, fecha AAMMDD y homoclave).'; break; }
                $v[$k] = $r;
                break;
            case 'curp':
                if ($vacio) { $v[$k] = null; break; }
                $c = mayusculas_sin_espacios((string) $crudo);
                if (!preg_match('/^[A-Z][AEIOUX][A-Z]{2}\d{6}[HMX][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/', $c)) { $e[$k] = 'CURP inválida (18 caracteres).'; break; }
                $v[$k] = $c;
                break;
            case 'correo':
                if ($vacio) { $v[$k] = null; break; }
                $m = mb_strtolower(trim((string) $crudo));
                if (!filter_var($m, FILTER_VALIDATE_EMAIL) || strlen($m) > 190) { $e[$k] = 'Correo electrónico inválido.'; break; }
                $v[$k] = $m;
                break;
            case 'celular':
                if ($vacio) { $v[$k] = null; break; }
                $t = preg_replace('/\D/', '', (string) $crudo);
                if (strlen($t) === 12 && str_starts_with($t, '52')) $t = substr($t, 2);
                if (strlen($t) === 13 && str_starts_with($t, '521')) $t = substr($t, 3);
                if (!preg_match('/^\d{10}$/', $t)) { $e[$k] = 'El celular debe tener 10 dígitos.'; break; }
                $v[$k] = $t;
                break;
            case 'cp':
                if ($vacio) { $v[$k] = null; break; }
                $t = preg_replace('/\D/', '', (string) $crudo);
                if (strlen($t) === 4) $t = '0' . $t; // Excel quita el cero inicial (p. ej. 06600)
                if (!preg_match('/^\d{5}$/', $t)) { $e[$k] = 'El CP debe tener 5 dígitos.'; break; }
                $v[$k] = $t;
                break;
        }
    }
    if (array_key_exists('salario', $v) && $v['salario'] !== null && empty($v['salario_periodo']) && !array_key_exists('salario_periodo', $d)) {
        $v['salario_periodo'] = 'mensual';
    }
    return [$v, $e];
}

/** CURP, RFC o NSS que ya usa otro colaborador activo de la misma empresa. */
function duplicados_ficha(int $org, array $valores, ?int $exceptoId = null): array
{
    $e = [];
    foreach (['curp' => 'CURP', 'rfc' => 'RFC', 'nss' => 'NSS'] as $k => $etiqueta) {
        if (empty($valores[$k])) {
            continue;
        }
        $otro = fila(
            "SELECT nombre, numero_empleado FROM empleados WHERE organizacion_id = ? AND activo = 1 AND {$k} = ?" . ($exceptoId ? ' AND id <> ?' : '') . ' LIMIT 1',
            $exceptoId ? [$org, $valores[$k], $exceptoId] : [$org, $valores[$k]]
        );
        if ($otro) {
            $e[$k] = "{$etiqueta} ya registrado para {$otro['nombre']} (No. {$otro['numero_empleado']}).";
        }
    }
    return $e;
}

/** Corta la petición con el primer error de la ficha (para formularios). */
function ficha_o_fallar(int $org, array $d, ?int $exceptoId = null): array
{
    [$v, $e] = validar_ficha($d);
    $e += duplicados_ficha($org, $v, $exceptoId);
    if ($e) {
        $campo = array_key_first($e);
        fallar($e[$campo], 422, ['campo' => $campo, 'errores' => $e]);
    }
    return $v;
}
