<?php
/** Avisos: comunicados de RH y avisos automáticos (p. ej. corrección de una checada). */
declare(strict_types=1);

require_once __DIR__ . '/webpush.php';
require_once __DIR__ . '/archivos.php';

const AVISO_TITULO_MAX = 120;
const AVISO_MENSAJE_MAX = 2000;
const AVISO_IMAGENES_MAX = 4;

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
        case 'unidad':
            return array_map('intval', array_column(filas('SELECT id FROM empleados WHERE organizacion_id = ? AND activo = 1 AND unidad = ?', [$orgId, (string) $valor]), 'id'));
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
        'INSERT INTO avisos (organizacion_id, titulo, mensaje, imagenes, animacion, importancia, requiere_confirmacion, categoria, audiencia,
                             audiencia_detalle, creado_por, expira_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$orgId, $a['titulo'], $a['mensaje'], !empty($a['imagenes']) ? json_encode($a['imagenes'], JSON_UNESCAPED_SLASHES) : null,
         $a['animacion'] ?? null,
         $a['importancia'] ?? 'normal', !empty($a['requiere_confirmacion']) ? 1 : 0,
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

/**
 * Imágenes del aviso validadas: solo archivos subidos por esta empresa.
 * Recibe las rutas («archivo») que devolvió admin/archivos.php.
 */
function imagenes_de_aviso(int $orgId, $lista): array
{
    $l = [];
    foreach (array_slice(array_values(array_filter((array) $lista)), 0, AVISO_IMAGENES_MAX) as $x) {
        $rel = is_array($x) ? (string) ($x['archivo'] ?? '') : (string) $x;
        if (!str_starts_with($rel, $orgId . '/avisos/') || !ruta_archivo($rel)) {
            fallar('Una de las imágenes no es válida. Vuelve a subirla.', 422, ['campo' => 'imagenes']);
        }
        $info = @getimagesize(ruta_archivo($rel));
        $l[] = ['archivo' => $rel, 'ancho' => $info ? $info[0] : null, 'alto' => $info ? $info[1] : null];
    }
    return $l;
}

/** Imágenes guardadas en el aviso, con su URL. */
function imagenes_publicas(?string $json): array
{
    $l = $json ? (json_decode($json, true) ?: []) : [];
    return array_map(fn($i) => ['url' => url_imagen($i['archivo']), 'ancho' => $i['ancho'] ?? null, 'alto' => $i['alto'] ?? null], $l);
}

/** Manda la notificación push del aviso y guarda el conteo. */
function notificar_aviso(int $orgId, int $avisoId, array $empleadoIds, string $titulo, string $mensaje, ?string $imagen = null, ?string $url = null): array
{
    $cuerpo = mb_strlen($mensaje) > 160 ? mb_substr($mensaje, 0, 157) . '…' : $mensaje;
    $r = wp_enviar_a_empleados($orgId, $empleadoIds, [
        'titulo' => $titulo,
        'cuerpo' => $cuerpo,
        'url' => $url ?? './?aviso=' . $avisoId,
        'etiqueta' => 'aviso-' . $avisoId,
    ] + ($imagen ? ['imagen' => $imagen] : []), 'aviso');
    q('UPDATE avisos SET push_enviados = push_enviados + ?, push_entregados = push_entregados + ? WHERE id = ?',
        [$r['enviados'], $r['entregados'], $avisoId]);
    return $r;
}

/** Aviso automático al colaborador cuando RH corrige una de sus checadas. */
function aviso_de_correccion(int $orgId, int $empleadoId, string $titulo, string $mensaje, int $adminId): void
{
    aviso_automatico($orgId, $empleadoId, $titulo, $mensaje, $adminId, 'correccion');
}

/**
 * Aviso automático a una persona (corrección, respuesta a su solicitud…) con
 * notificación. Nunca falla: el aviso no debe impedir la acción que lo causó.
 */
function aviso_automatico(int $orgId, int $empleadoId, string $titulo, string $mensaje, ?int $adminId, string $categoria, ?string $url = null): ?int
{
    try {
        $id = crear_aviso($orgId, [
            'titulo' => $titulo,
            'mensaje' => $mensaje,
            'categoria' => $categoria,
            'audiencia' => 'personas',
        ], [$empleadoId], $adminId);
        notificar_aviso($orgId, $id, [$empleadoId], $titulo, $mensaje, null, $url);
        return $id;
    } catch (Throwable $e) {
        error_log('[celioh aviso] ' . $e->getMessage());
        return null;
    }
}

/** Formato público de un aviso para el colaborador. */
function aviso_para_empleado(array $r): array
{
    return [
        'id' => (int) $r['id'],
        'titulo' => $r['titulo'],
        'mensaje' => $r['mensaje'],
        'imagenes' => imagenes_publicas($r['imagenes'] ?? null),
        'animacion' => $r['animacion'] ?? null,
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
