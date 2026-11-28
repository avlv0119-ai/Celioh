<?php
/**
 * Avisos del colaborador.
 * GET  → { avisos: [...], sin_leer }       (últimos 120 días, vigentes y no retirados)
 * GET  ?desde_id=N → solo los avisos nuevos (lo usa el runner de Android)
 * POST { marcas: [ { id, confirmar: bool } ] } → marca como leído / confirmado
 *      (la app las acumula sin internet y las manda al sincronizar; es idempotente)
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/avisos.php';
require __DIR__ . '/../lib/flujos.php';

$m = metodo('GET', 'POST');
$emp = requerir_empleado();

function sin_leer(int $empleadoId, int $orgId): int
{
    return (int) valor(
        'SELECT COUNT(*) FROM avisos_destinatarios d JOIN avisos a ON a.id = d.aviso_id
          WHERE d.empleado_id = ? AND a.organizacion_id = ? AND d.leido_en IS NULL AND a.retirado_en IS NULL
            AND (a.expira_en IS NULL OR a.expira_en > UTC_TIMESTAMP())',
        [$empleadoId, $orgId]
    );
}

if ($m === 'POST') {
    $marcas = cuerpo_json()['marcas'] ?? [];
    if (!is_array($marcas) || count($marcas) > 200) {
        fallar('Marcas inválidas.', 422);
    }
    $hechas = 0;
    foreach ($marcas as $mk) {
        if (!is_array($mk) || empty($mk['id'])) {
            continue;
        }
        $hechas += q(
            'UPDATE avisos_destinatarios d JOIN avisos a ON a.id = d.aviso_id
                SET d.leido_en = COALESCE(d.leido_en, UTC_TIMESTAMP()),
                    d.confirmado_en = IF(? = 1 AND a.requiere_confirmacion = 1, COALESCE(d.confirmado_en, UTC_TIMESTAMP()), d.confirmado_en)
              WHERE d.aviso_id = ? AND d.empleado_id = ? AND a.organizacion_id = ?',
            [!empty($mk['confirmar']) ? 1 : 0, (int) $mk['id'], $emp['id'], $emp['organizacion_id']]
        )->rowCount();
    }
    responder(['actualizadas' => $hechas, 'sin_leer' => sin_leer((int) $emp['id'], (int) $emp['organizacion_id'])]);
}

// Pasos de bienvenida que ya le tocan (por si el cron no ha corrido); sin push: la app ya está abierta
try {
    ejecutar_flujos((int) $emp['organizacion_id'], (int) $emp['id'], false);
} catch (Throwable $e) {
    error_log('[celioh flujos] ' . $e->getMessage());
}

$where = 'd.empleado_id = ? AND a.organizacion_id = ? AND a.retirado_en IS NULL
          AND (a.expira_en IS NULL OR a.expira_en > UTC_TIMESTAMP())
          AND a.creado_en > UTC_TIMESTAMP() - INTERVAL 120 DAY';
$p = [$emp['id'], $emp['organizacion_id']];
if (isset($_GET['desde_id']) && is_numeric($_GET['desde_id'])) {
    $where .= ' AND a.id > ? AND d.leido_en IS NULL';
    $p[] = (int) $_GET['desde_id'];
}
$lista = filas(
    "SELECT a.*, adm.nombre AS autor, d.leido_en, d.confirmado_en
       FROM avisos_destinatarios d
       JOIN avisos a ON a.id = d.aviso_id
       LEFT JOIN administradores adm ON adm.id = a.creado_por
      WHERE {$where}
      ORDER BY a.id DESC
      LIMIT 100",
    $p
);
responder([
    'avisos' => array_map('aviso_para_empleado', $lista),
    'sin_leer' => sin_leer((int) $emp['id'], (int) $emp['organizacion_id']),
]);
