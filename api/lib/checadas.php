<?php
/** Registro idempotente de checadas y consulta con correcciones aplicadas. */
declare(strict_types=1);

require_once __DIR__ . '/antitrampa.php';
require_once __DIR__ . '/webauthn.php';

const ORIGENES_APP = ['pwa', 'android', 'android_bg'];
const VERIFICACIONES = ['biometria_web', 'biometria_nativa', 'pin', 'ninguna'];

/**
 * Guarda una checada que llegó del teléfono. Nunca duplica: si el UUID ya
 * existe devuelve "duplicada" y el teléfono la da por enviada.
 *
 * $ctx: sede (array|null), conf (config_org), servidor_ms, desfase_sync_ms (int|null)
 */
function registrar_checada(array $emp, $c, array $ctx): array
{
    if (!is_array($c)) {
        return ['uuid' => null, 'estado' => 'rechazada', 'error' => 'Formato inválido'];
    }
    $uuid = strtolower(trim((string) ($c['uuid'] ?? '')));
    $base = ['uuid' => $uuid];
    if (!es_uuid($uuid)) {
        return $base + ['estado' => 'rechazada', 'error' => 'UUID inválido'];
    }
    $tipo = (string) ($c['tipo'] ?? '');
    if (!in_array($tipo, TIPOS_CHECADA, true)) {
        return $base + ['estado' => 'rechazada', 'error' => 'Tipo de checada inválido'];
    }
    if (!isset($c['ts_ms']) || !is_numeric($c['ts_ms'])) {
        return $base + ['estado' => 'rechazada', 'error' => 'Falta la hora'];
    }
    $tsMs = (int) $c['ts_ms'];
    if ($tsMs < 946684800000 || $tsMs > 4102444800000) { // 2000-01-01 … 2100-01-01
        return $base + ['estado' => 'rechazada', 'error' => 'Hora fuera de rango'];
    }

    $existe = fila('SELECT id, empleado_id, sospechosa, fuera_radio, fuera_de_corte FROM checadas WHERE uuid = ?', [$uuid]);
    if ($existe) {
        if ((int) $existe['empleado_id'] !== (int) $emp['id']) {
            return $base + ['estado' => 'rechazada', 'error' => 'El identificador ya pertenece a otra checada'];
        }
        return $base + ['estado' => 'duplicada', 'id' => (int) $existe['id'], 'banderas' => banderas_de($existe)];
    }

    $sede = $ctx['sede'];
    $conf = $ctx['conf'];
    $tz = zona_valida($sede['zona_horaria'] ?? null, zona_valida($emp['org_zona'] ?? null));
    $ocurrida = utc_desde_ms($tsMs);
    $fechaLocal = $ocurrida->setTimezone(new DateTimeZone($tz))->format('Y-m-d');
    $servidorMs = (int) $ctx['servidor_ms'];
    $recibida = utc_desde_ms($servidorMs);

    // --- Ubicación y geocerca (recalculada en el servidor) ---
    $lat = isset($c['lat']) && is_numeric($c['lat']) && abs((float) $c['lat']) <= 90 ? (float) $c['lat'] : null;
    $lng = isset($c['lng']) && is_numeric($c['lng']) && abs((float) $c['lng']) <= 180 ? (float) $c['lng'] : null;
    $precision = isset($c['precision']) && is_numeric($c['precision']) ? max(0, min(999999, (float) $c['precision'])) : null;
    $distancia = null;
    if ($sede && $lat !== null && $lng !== null) {
        $distancia = haversine($lat, $lng, (float) $sede['latitud'], (float) $sede['longitud']);
    }
    $fueraRadio = 0;
    if ($emp['modalidad'] === 'sitio') {
        $fueraRadio = ($distancia === null || $distancia > (float) $sede['radio_metros']) ? 1 : 0;
    }
    $dentroApp = isset($c['dentro_radio']) ? ((bool) $c['dentro_radio'] ? 1 : 0) : null;

    // --- Antitrampa de hora ---
    $tolMs = max(1, (int) $conf['tolerancia_reloj_min']) * 60000;
    [$sospechosa, $motivos] = evaluar_hora($c, $servidorMs, $ctx['desfase_sync_ms'], $tolMs);

    // --- Verificación de identidad ---
    $verif = in_array($c['verificacion'] ?? '', VERIFICACIONES, true) ? $c['verificacion'] : 'ninguna';
    $bioValida = null;
    if ($verif === 'biometria_web') {
        $r = webauthn_verificar_checada($c + ['uuid' => $uuid], (int) $emp['id']);
        $bioValida = $r['ok'] ? 1 : 0;
        if (!$r['ok']) {
            $motivos[] = 'Biometría: ' . $r['error'];
        }
    }
    if (($conf['biometria'] ?? 'opcional') === 'requerida' && in_array($verif, ['ninguna', 'pin'], true)) {
        $motivos[] = $verif === 'pin' ? 'Verificada con PIN en lugar de biometría' : 'Sin verificación de identidad';
    }
    $sospechosa = count($motivos) > 0;

    // --- Corte de nómina ---
    $corte = corte_siguiente($ocurrida, (int) $conf['corte_dia'], (string) $conf['corte_hora'],
        zona_valida($emp['org_zona'] ?? null));
    $fueraCorte = $recibida > $corte ? 1 : 0;

    $ancla = is_array($c['ancla'] ?? null) ? $c['ancla'] : [];
    $intOrNull = fn($v) => isset($v) && is_numeric($v) ? (int) $v : null;
    $floatOrNull = fn($v) => isset($v) && is_numeric($v) ? round((float) $v, 3) : null;
    $origen = in_array($c['origen'] ?? '', ORIGENES_APP, true) ? $c['origen'] : 'pwa';

    try {
        q(
            'INSERT INTO checadas (uuid, organizacion_id, empleado_id, sede_id, tipo, ocurrida_utc, zona_horaria, fecha_local,
                ts_dispositivo_ms, latitud, longitud, precision_m, modalidad, dentro_radio_app, distancia_m, fuera_radio,
                verificacion, biometria_valida, perf_now_ms, ancla_servidor_ms, ancla_dispositivo_ms, ancla_perf_ms,
                desfase_sync_ms, max_visto_ms, sospechosa, motivo_sospecha, fuera_de_corte, corte_aplicable_utc, origen, recibida_utc)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [
                $uuid, $emp['organizacion_id'], $emp['id'], $sede['id'] ?? null, $tipo,
                $ocurrida->format('Y-m-d H:i:s.v'), $tz, $fechaLocal, $tsMs,
                $lat, $lng, $precision, $emp['modalidad'], $dentroApp,
                $distancia === null ? null : round($distancia, 2), $fueraRadio,
                $verif, $bioValida,
                $floatOrNull($c['perf_ms'] ?? null), $intOrNull($ancla['servidor_ms'] ?? null),
                $intOrNull($ancla['dispositivo_ms'] ?? null), $floatOrNull($ancla['perf_ms'] ?? null),
                $ctx['desfase_sync_ms'], $intOrNull($c['max_visto_ms'] ?? null),
                $sospechosa ? 1 : 0, $sospechosa ? mb_substr(implode(' · ', $motivos), 0, 255) : null,
                $fueraCorte, $corte->format('Y-m-d H:i:s'), $origen, $recibida->format('Y-m-d H:i:s.v'),
            ]
        );
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') { // llegó al mismo tiempo por otra vía (p. ej. el runner de Android)
            $existe = fila('SELECT id, empleado_id, sospechosa, fuera_radio, fuera_de_corte FROM checadas WHERE uuid = ?', [$uuid]);
            if ($existe && (int) $existe['empleado_id'] === (int) $emp['id']) {
                return $base + ['estado' => 'duplicada', 'id' => (int) $existe['id'], 'banderas' => banderas_de($existe)];
            }
        }
        throw $e;
    }

    $banderas = ['sospechosa' => $sospechosa, 'fuera_radio' => (bool) $fueraRadio, 'fuera_de_corte' => (bool) $fueraCorte];
    return $base + ['estado' => 'registrada', 'id' => (int) db()->lastInsertId(), 'banderas' => $banderas];
}

function banderas_de(array $r): array
{
    return [
        'sospechosa' => (bool) $r['sospechosa'],
        'fuera_radio' => (bool) $r['fuera_radio'],
        'fuera_de_corte' => (bool) $r['fuera_de_corte'],
    ];
}

/**
 * Consulta checadas con su corrección vigente (la más reciente).
 * $where usa alias c (checadas), e (empleados), s (sedes), cr (corrección vigente).
 */
function checadas_efectivas(string $where, array $params, string $orden = 'ocurrida_ef ASC', ?int $limite = null, int $offset = 0): array
{
    $sql = "SELECT c.*, e.nombre AS empleado_nombre, e.numero_empleado, e.departamento, s.nombre AS sede_nombre,
                   cr.id AS corr_id, cr.accion AS corr_accion, cr.tipo_nuevo, cr.ocurrida_utc_nueva, cr.fecha_local_nueva,
                   cr.motivo AS corr_motivo, cr.creado_en AS corr_en, a.nombre AS corr_admin,
                   COALESCE(cr.tipo_nuevo, c.tipo) AS tipo_ef,
                   COALESCE(cr.ocurrida_utc_nueva, c.ocurrida_utc) AS ocurrida_ef,
                   COALESCE(cr.fecha_local_nueva, c.fecha_local) AS fecha_ef
              FROM checadas c
              JOIN empleados e ON e.id = c.empleado_id
              LEFT JOIN sedes s ON s.id = c.sede_id
              LEFT JOIN correcciones cr ON cr.id = (SELECT MAX(x.id) FROM correcciones x WHERE x.checada_id = c.id)
              LEFT JOIN administradores a ON a.id = cr.admin_id
             WHERE {$where}
             ORDER BY {$orden}";
    if ($limite !== null) {
        $sql .= ' LIMIT ' . max(1, $limite) . ' OFFSET ' . max(0, $offset);
    }
    return filas($sql, $params);
}

/** Convierte una fila de checadas_efectivas al JSON público. */
function formatear_checada(array $r, bool $detalleAdmin = false): array
{
    $accion = $r['corr_accion'] ?? null;
    $out = [
        'id' => (int) $r['id'],
        'uuid' => $r['uuid'],
        'tipo' => $r['tipo_ef'],
        'tipo_original' => $r['tipo'],
        'ocurrida_ms' => ms_desde_utc($r['ocurrida_ef']),
        'ocurrida_original_ms' => ms_desde_utc($r['ocurrida_utc']),
        'zona_horaria' => $r['zona_horaria'],
        'fecha_local' => $r['fecha_ef'],
        'modalidad' => $r['modalidad'],
        'origen' => $r['origen'],
        'banderas' => banderas_de($r) + [
            'anulada' => $accion === 'anular',
            'corregida' => in_array($accion, ['ajustar', 'anular'], true),
            'agregada' => $r['origen'] === 'admin',
        ],
        'motivo_sospecha' => $r['motivo_sospecha'],
        'correccion' => $r['corr_id'] ? [
            'accion' => $accion,
            'motivo' => $r['corr_motivo'],
            'por' => $r['corr_admin'] ?? null,
            'en_ms' => ms_desde_utc($r['corr_en']),
        ] : null,
        'recibida_ms' => ms_desde_utc($r['recibida_utc']),
    ];
    if ($detalleAdmin) {
        $out += [
            'empleado' => ['id' => (int) $r['empleado_id'], 'nombre' => $r['empleado_nombre'], 'numero' => $r['numero_empleado'],
                'departamento' => $r['departamento']],
            'sede' => $r['sede_id'] ? ['id' => (int) $r['sede_id'], 'nombre' => $r['sede_nombre']] : null,
            'ubicacion' => $r['latitud'] !== null ? [
                'lat' => (float) $r['latitud'], 'lng' => (float) $r['longitud'],
                'precision_m' => $r['precision_m'] !== null ? (float) $r['precision_m'] : null,
            ] : null,
            'distancia_m' => $r['distancia_m'] !== null ? (float) $r['distancia_m'] : null,
            'dentro_radio_app' => $r['dentro_radio_app'] === null ? null : (bool) $r['dentro_radio_app'],
            'verificacion' => $r['verificacion'],
            'biometria_valida' => $r['biometria_valida'] === null ? null : (bool) $r['biometria_valida'],
            'ts_dispositivo_ms' => (int) $r['ts_dispositivo_ms'],
            'desfase_sync_ms' => $r['desfase_sync_ms'] !== null ? (int) $r['desfase_sync_ms'] : null,
            'corte_aplicable_ms' => $r['corte_aplicable_utc'] ? ms_desde_utc($r['corte_aplicable_utc']) : null,
        ];
    }
    return $out;
}

/**
 * Agrega una checada a nombre del colaborador (checada olvidada). La crea un
 * administrador desde el Hub o al aprobar una solicitud. Queda marcada como
 * «agregada» (origen admin) con su motivo en correcciones.
 */
function agregar_checada_admin(int $org, array $emp, ?array $sede, string $tipo, DateTimeImmutable $local, string $tz, string $motivo, int $adminId): int
{
    $utc = $local->setTimezone(new DateTimeZone('UTC'));
    $conf = config_org($org);
    $corte = corte_siguiente($utc, (int) $conf['corte_dia'], (string) $conf['corte_hora'], zona_valida($emp['org_zona'] ?? null));
    $uuid = sprintf('%s-%s-4%s-%s%s-%s', bin2hex(random_bytes(4)), bin2hex(random_bytes(2)), substr(bin2hex(random_bytes(2)), 1),
        dechex(8 + random_int(0, 3)), substr(bin2hex(random_bytes(2)), 1), bin2hex(random_bytes(6)));
    q(
        "INSERT INTO checadas (uuid, organizacion_id, empleado_id, sede_id, tipo, ocurrida_utc, zona_horaria, fecha_local,
            ts_dispositivo_ms, modalidad, fuera_radio, verificacion, sospechosa, fuera_de_corte, corte_aplicable_utc, origen, recibida_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'ninguna', 0, ?, ?, 'admin', UTC_TIMESTAMP(3))",
        [$uuid, $org, $emp['id'], $sede['id'] ?? null, $tipo, $utc->format('Y-m-d H:i:s.v'), $tz, $local->format('Y-m-d'),
         (int) $utc->format('U') * 1000, $emp['modalidad'], time() > $corte->getTimestamp() ? 1 : 0, $corte->format('Y-m-d H:i:s')]
    );
    $checadaId = (int) db()->lastInsertId();
    q(
        'INSERT INTO correcciones (organizacion_id, checada_id, accion, tipo_nuevo, ocurrida_utc_nueva, fecha_local_nueva, motivo, admin_id)
         VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?)',
        [$org, $checadaId, 'agregar', $motivo, $adminId]
    );
    return $checadaId;
}
