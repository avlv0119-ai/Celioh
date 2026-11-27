<?php
/** Helpers: configuración por empresa, auditoría, geografía, corte y validación. */
declare(strict_types=1);

const TIPOS_CHECADA = ['entrada', 'salida_comer', 'regreso_comer', 'salida'];

const CONFIG_DEFECTO = [
    'corte_dia' => '4',
    'corte_hora' => '20:00',
    'recordatorio_hora' => '16:00',
    'tolerancia_reloj_min' => '5',
    'precision_max_m' => '100',
    'biometria' => 'opcional',
    'ultimo_recordatorio' => '',
];

// ---------------------------------------------------------------------------
// Configuración por organización
// ---------------------------------------------------------------------------
/** Formato del código de empresa que se escribe en el login. */
const CODIGO_EMPRESA = '/^[a-z0-9\-]{2,30}$/';

/**
 * Empresa activa por su código de login. Si la empresa cambió su código en el
 * Hub, el anterior sigue funcionando (así nadie se queda fuera al renovar su sesión).
 */
function org_por_codigo(string $codigo): ?int
{
    $codigo = strtolower(trim($codigo));
    $id = valor('SELECT id FROM organizaciones WHERE codigo = ? AND activo = 1', [$codigo]);
    if ($id) {
        return (int) $id;
    }
    if (!preg_match(CODIGO_EMPRESA, $codigo)) {
        return null;
    }
    $id = valor(
        "SELECT c.organizacion_id FROM configuracion c JOIN organizaciones o ON o.id = c.organizacion_id
          WHERE c.clave = 'codigos_anteriores' AND o.activo = 1 AND CONCAT(',', c.valor, ',') LIKE ?
          ORDER BY c.organizacion_id LIMIT 1",
        ['%,' . $codigo . ',%']
    );
    return $id ? (int) $id : null;
}

function config_org(int $orgId): array
{
    $conf = CONFIG_DEFECTO;
    foreach (filas('SELECT clave, valor FROM configuracion WHERE organizacion_id = ?', [$orgId]) as $r) {
        $conf[$r['clave']] = $r['valor'];
    }
    return $conf;
}

function guardar_config(int $orgId, string $clave, string $valor): void
{
    q(
        'INSERT INTO configuracion (organizacion_id, clave, valor) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE valor = VALUES(valor)',
        [$orgId, $clave, $valor]
    );
}

// ---------------------------------------------------------------------------
// Auditoría
// ---------------------------------------------------------------------------
function auditar(int $orgId, string $actorTipo, ?int $actorId, ?string $actorNombre, string $accion,
                 string $entidad, ?int $entidadId, ?string $motivo = null, $antes = null, $despues = null): void
{
    $json = fn($v) => $v === null ? null : json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    q(
        'INSERT INTO auditoria (organizacion_id, actor_tipo, actor_id, actor_nombre, accion, entidad, entidad_id, motivo, antes, despues, ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$orgId, $actorTipo, $actorId, $actorNombre, $accion, $entidad, $entidadId, $motivo, $json($antes), $json($despues),
         substr((string) ($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45)]
    );
}

// ---------------------------------------------------------------------------
// Geografía
// ---------------------------------------------------------------------------
/** Distancia en metros entre dos coordenadas (fórmula de Haversine). */
function haversine(float $lat1, float $lng1, float $lat2, float $lng2): float
{
    $r = 6371000.0;
    $dLat = deg2rad($lat2 - $lat1);
    $dLng = deg2rad($lng2 - $lng1);
    $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;
    return 2 * $r * asin(min(1.0, sqrt($a)));
}

// ---------------------------------------------------------------------------
// Tiempo y corte de nómina
// ---------------------------------------------------------------------------
function zona_valida(?string $tz, string $defecto = 'America/Monterrey'): string
{
    return ($tz && in_array($tz, DateTimeZone::listIdentifiers(), true)) ? $tz : $defecto;
}

function utc_desde_ms(int $ms): DateTimeImmutable
{
    $seg = intdiv($ms, 1000);
    $resto = $ms - $seg * 1000;
    if ($resto < 0) { $seg--; $resto += 1000; }
    return (new DateTimeImmutable('@' . $seg))
        ->setTimezone(new DateTimeZone('UTC'))
        ->modify('+' . $resto . ' milliseconds');
}

function ms_desde_utc(string $mysqlUtc): int
{
    $d = new DateTimeImmutable($mysqlUtc, new DateTimeZone('UTC'));
    return (int) $d->format('U') * 1000 + (int) $d->format('v');
}

/** Último corte (en UTC) que ocurrió en o antes de $momento. */
function corte_anterior(DateTimeImmutable $momento, int $dia, string $hora, string $tz): DateTimeImmutable
{
    [$h, $m] = array_map('intval', explode(':', $hora) + [0, 0]);
    $local = $momento->setTimezone(new DateTimeZone($tz));
    $diff = ((int) $local->format('N') - $dia + 7) % 7;
    $cand = $local->setTime($h, $m, 0, 0)->modify("-{$diff} days");
    if ($cand > $local) {
        $cand = $cand->modify('-7 days');
    }
    return $cand->setTimezone(new DateTimeZone('UTC'));
}

/** Primer corte (en UTC) que ocurre en o después de $momento: cierra el periodo de $momento. */
function corte_siguiente(DateTimeImmutable $momento, int $dia, string $hora, string $tz): DateTimeImmutable
{
    [$h, $m] = array_map('intval', explode(':', $hora) + [0, 0]);
    $local = $momento->setTimezone(new DateTimeZone($tz));
    $diff = ($dia - (int) $local->format('N') + 7) % 7;
    $cand = $local->setTime($h, $m, 0, 0)->modify("+{$diff} days");
    if ($cand < $local) {
        $cand = $cand->modify('+7 days');
    }
    return $cand->setTimezone(new DateTimeZone('UTC'));
}

function info_corte(array $conf, string $tz): array
{
    $ahora = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    $dia = (int) $conf['corte_dia'];
    $hora = (string) $conf['corte_hora'];
    $sig = corte_siguiente($ahora, $dia, $hora, $tz);
    $ant = corte_anterior($ahora, $dia, $hora, $tz);
    return [
        'dia' => $dia,
        'hora' => $hora,
        'zona_horaria' => $tz,
        'recordatorio_hora' => (string) $conf['recordatorio_hora'],
        'siguiente_ms' => (int) $sig->format('U') * 1000,
        'anterior_ms' => (int) $ant->format('U') * 1000,
    ];
}

// ---------------------------------------------------------------------------
// Validación y codificación
// ---------------------------------------------------------------------------
/** "viernes 27 de noviembre, 9:05 a. m." en la zona horaria dada. */
function fecha_hora_es(int $ms, string $tz): string
{
    if (class_exists('IntlDateFormatter')) {
        $f = new IntlDateFormatter('es_MX', IntlDateFormatter::NONE, IntlDateFormatter::NONE, $tz, null, "EEEE d 'de' MMMM, h:mm a");
        $t = $f->format(intdiv($ms, 1000));
        if ($t !== false) {
            return $t;
        }
    }
    return utc_desde_ms($ms)->setTimezone(new DateTimeZone($tz))->format('d/m/Y H:i');
}

function es_uuid(string $v): bool
{
    return (bool) preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v);
}

function b64url_encode(string $bin): string
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

function b64url_decode(string $txt): string
{
    $r = base64_decode(strtr($txt, '-_', '+/') . str_repeat('=', (4 - strlen($txt) % 4) % 4), true);
    return $r === false ? '' : $r;
}

function texto(array $d, string $k, int $max = 255, bool $requerido = false): ?string
{
    $v = isset($d[$k]) ? trim((string) $d[$k]) : '';
    if ($v === '') {
        if ($requerido) {
            fallar("El campo «{$k}» es obligatorio.", 422, ['campo' => $k]);
        }
        return null;
    }
    if (mb_strlen($v) > $max) {
        fallar("El campo «{$k}» es demasiado largo (máximo {$max}).", 422, ['campo' => $k]);
    }
    return $v;
}

function numero(array $d, string $k, ?float $min = null, ?float $max = null): ?float
{
    if (!isset($d[$k]) || $d[$k] === '' || $d[$k] === null) {
        return null;
    }
    if (!is_numeric($d[$k])) {
        fallar("El campo «{$k}» debe ser numérico.", 422, ['campo' => $k]);
    }
    $v = (float) $d[$k];
    if (($min !== null && $v < $min) || ($max !== null && $v > $max)) {
        fallar("El campo «{$k}» está fuera de rango.", 422, ['campo' => $k]);
    }
    return $v;
}

function hora_hhmm(?string $v): ?string
{
    if ($v === null || !preg_match('/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/', $v)) {
        return null;
    }
    return substr($v, 0, 5);
}

function fecha_ymd(?string $v): ?string
{
    if ($v === null || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
        return null;
    }
    [$y, $m, $d] = array_map('intval', explode('-', $v));
    return checkdate($m, $d, $y) ? $v : null;
}

function pin_valido(string $pin): bool
{
    return (bool) preg_match('/^\d{4,6}$/', $pin);
}
