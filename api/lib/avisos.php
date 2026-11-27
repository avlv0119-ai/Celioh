<?php
/** Avisos: comunicados de RH y avisos automáticos (p. ej. corrección de una checada). */
declare(strict_types=1);

require_once __DIR__ . '/webpush.php';

const AVISO_TITULO_MAX = 120;
const AVISO_MENSAJE_MAX = 2000;

/** IDs de colaboradores activos según la audiencia elegida. */
function empleados_de_audiencia(int $orgId, string $audiencia, $valor): array
{
    switch ($audiencia) {
        case 'todos':
            return array_map('intval', array_column(filas('SELECT id FROM empleados WHERE organizacion_id = ? AND activo = 1', [$orgId]), 'id'));
        case 'sede':
            return array_map('intval', array_column(filas('SELECT id FROM empleados WHERE organizacion_id = ? AND activo = 1 AND sede_id = ?', [$orgId, (int) $valor]), 'id'));
        case 'departamento':
            return array_map('intval', array_column(filas('SELECT id FROM empleados WHERE organizacion_id = ? AND activo = 1 AND departamento = ?', [$orgId, (string) $valor]), 'id'));
        case 'personas':
            $ids = array_values(array_unique(array_filter(array_map('intval', (array) $valor))));
            if (!$ids) {
                return [];
            }
            $marcas = implode(',', array_fill(0, count($ids), '?'));
            // Solo los que pertenecen a esta empresa: nunca se confía en los IDs del navegador
            return array_map('intval', array_column(
                filas("SELECT id FROM empleados WHERE organizacion_id = ? AND activo = 1 AND id IN ({$marcas})", array_merge([$orgId], $ids)),
                'id'
            ));
    }
    return [];
}

/** Crea el aviso con sus destinatarios. Devuelve el ID. */
function crear_aviso(int $orgId, array $a, array $empleadoIds, ?int $adminId): int
{
    q(
        'INSERT INTO avisos (organizacion_id, titulo, mensaje, importancia, requiere_confirmacion, categoria, audiencia,
                             audiencia_detalle, creado_por, expira_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$orgId, $a['titulo'], $a['mensaje'], $a['importancia'] ?? 'normal', !empty($a['requiere_confirmacion']) ? 1 : 0,
         $a['categoria'] ?? 'aviso', $a['audiencia'] ?? 'personas', $a['audiencia_detalle'] ?? null, $adminId, $a['expira_en'] ?? null]
    );
    $id = (int) db()->lastInsertId();
    foreach (array_chunk($empleadoIds, 500) as $lote) {
        $marcas = implode(',', array_fill(0, count($lote), '(?, ?)'));
        $params = [];
        foreach ($lote as $e) {
            array_push($params, $id, $e);
        }
        q("INSERT IGNORE INTO avisos_destinatarios (aviso_id, empleado_id) VALUES {$marcas}", $params);
    }
    return $id;
}

/** Manda la notificación push del aviso y guarda el conteo. */
function notificar_aviso(int $orgId, int $avisoId, array $empleadoIds, string $titulo, string $mensaje): array
{
    $cuerpo = mb_strlen($mensaje) > 160 ? mb_substr($mensaje, 0, 157) . '…' : $mensaje;
    $r = wp_enviar_a_empleados($orgId, $empleadoIds, [
        'titulo' => $titulo,
        'cuerpo' => $cuerpo,
        'url' => './?aviso=' . $avisoId,
        'etiqueta' => 'aviso-' . $avisoId,
    ], 'aviso');
    q('UPDATE avisos SET push_enviados = push_enviados + ?, push_entregados = push_entregados + ? WHERE id = ?',
        [$r['enviados'], $r['entregados'], $avisoId]);
    return $r;
}

/** Aviso automático al colaborador cuando RH corrige una de sus checadas. */
function aviso_de_correccion(int $orgId, int $empleadoId, string $titulo, string $mensaje, int $adminId): void
{
    try {
        $id = crear_aviso($orgId, [
            'titulo' => $titulo,
            'mensaje' => $mensaje,
            'categoria' => 'correccion',
            'audiencia' => 'personas',
        ], [$empleadoId], $adminId);
        notificar_aviso($orgId, $id, [$empleadoId], $titulo, $mensaje);
    } catch (Throwable $e) {
        error_log('[celioh aviso] ' . $e->getMessage()); // el aviso nunca debe impedir la corrección
    }
}

/** Formato público de un aviso para el colaborador. */
function aviso_para_empleado(array $r): array
{
    return [
        'id' => (int) $r['id'],
        'titulo' => $r['titulo'],
        'mensaje' => $r['mensaje'],
        'importancia' => $r['importancia'],
        'requiere_confirmacion' => (bool) $r['requiere_confirmacion'],
        'categoria' => $r['categoria'],
        'autor' => $r['autor'] ?: 'Recursos Humanos',
        'creado_ms' => ms_desde_utc($r['creado_en']),
        'expira_ms' => $r['expira_en'] ? ms_desde_utc($r['expira_en']) : null,
        'leido_ms' => $r['leido_en'] ? ms_desde_utc($r['leido_en']) : null,
        'confirmado_ms' => $r['confirmado_en'] ? ms_desde_utc($r['confirmado_en']) : null,
    ];
}
