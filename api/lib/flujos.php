<?php
/**
 * Flujos automáticos de avisos.
 *  - ingreso:    una serie de avisos para cada persona según los días desde su
 *                fecha de ingreso (o desde su alta en Celioh si no la tiene).
 *  - recurrente: un aviso cada día, semana o mes a la hora elegida.
 *
 * Los ejecuta el cron (api/cron/flujos.php, cada 15 min), el Hub al abrir
 * Avisos y la app al pedir su bandeja (así llegan aunque falte el cron).
 * flujo_envios evita repetir: cada paso se manda una sola vez por persona
 * (ingreso) o por fecha (recurrente). Nada que tocara antes de activar el
 * flujo se manda, y lo que se atrasó más de 14 días ya no se manda.
 */
declare(strict_types=1);

require_once __DIR__ . '/avisos.php';

const FLUJO_ANIMACIONES = ['saludo', 'celebracion', 'destellos', 'cohete'];
const FLUJO_ATRASO_MAX_DIAS = 14;
const FLUJO_PASOS_MAX = 10;

function animacion_valida($v): ?string
{
    return in_array($v, FLUJO_ANIMACIONES, true) ? $v : null;
}

/** Colaboradores activos que cumplen la audiencia del flujo. */
function empleados_de_flujo(array $f, ?int $soloEmpleado = null): array
{
    $where = ['e.organizacion_id = ?', 'e.activo = 1'];
    $p = [(int) $f['organizacion_id']];
    if ($f['audiencia'] === 'sede') { $where[] = 'e.sede_id = ?'; $p[] = (int) $f['audiencia_valor']; }
    if ($f['audiencia'] === 'unidad') { $where[] = 'e.unidad = ?'; $p[] = (string) $f['audiencia_valor']; }
    if ($f['audiencia'] === 'departamento') { $where[] = 'e.departamento = ?'; $p[] = (string) $f['audiencia_valor']; }
    if ($soloEmpleado) { $where[] = 'e.id = ?'; $p[] = $soloEmpleado; }
    return filas('SELECT e.id, e.nombre, e.fecha_ingreso, e.creado_en FROM empleados e WHERE ' . implode(' AND ', $where), $p);
}

/** Momento local → UTC (DateTimeImmutable). */
function local_a_utc(string $ymd, string $hora, DateTimeZone $tz): DateTimeImmutable
{
    return (new DateTimeImmutable("{$ymd} {$hora}:00", $tz))->setTimezone(new DateTimeZone('UTC'));
}

/** Última ocurrencia (UTC) de un flujo recurrente que ya pasó, con su fecha local. */
function ultima_ocurrencia(array $f, DateTimeImmutable $ahoraUtc, DateTimeZone $tz): ?array
{
    $hoy = $ahoraUtc->setTimezone($tz);
    for ($i = 0; $i <= 31; $i++) {
        $d = $hoy->modify("-{$i} days");
        $ok = match ($f['frecuencia']) {
            'diaria' => true,
            'semanal' => (int) $d->format('N') === (int) $f['dia'],
            'mensual' => (int) $d->format('j') === (int) $f['dia'],
            default => false,
        };
        if (!$ok) {
            continue;
        }
        $momento = local_a_utc($d->format('Y-m-d'), $f['hora'], $tz);
        if ($momento <= $ahoraUtc) {
            return ['utc' => $momento, 'fecha' => $d->format('Y-m-d')];
        }
    }
    return null;
}

/** Próxima ocurrencia (UTC) de un flujo recurrente, para mostrarla en el Hub. */
function proxima_ocurrencia(array $f, DateTimeImmutable $ahoraUtc, DateTimeZone $tz): ?DateTimeImmutable
{
    $hoy = $ahoraUtc->setTimezone($tz);
    for ($i = 0; $i <= 62; $i++) {
        $d = $hoy->modify("+{$i} days");
        $ok = match ($f['frecuencia']) {
            'diaria' => true,
            'semanal' => (int) $d->format('N') === (int) $f['dia'],
            'mensual' => (int) $d->format('j') === (int) $f['dia'],
            default => false,
        };
        if ($ok && ($m = local_a_utc($d->format('Y-m-d'), $f['hora'], $tz)) > $ahoraUtc) {
            return $m;
        }
    }
    return null;
}

/** Reemplaza {nombre} y {empresa} en el texto del paso. */
function personalizar(string $t, string $nombre, string $empresa): string
{
    return strtr($t, ['{nombre}' => $nombre, '{empresa}' => $empresa]);
}

/** Crea el aviso de un paso para unos colaboradores y lo notifica. Devuelve el ID. */
function enviar_paso(array $f, array $paso, array $ids, string $titulo, string $mensaje, bool $push): int
{
    $org = (int) $f['organizacion_id'];
    $imagenes = $paso['imagenes'] ? (json_decode($paso['imagenes'], true) ?: []) : [];
    $avisoId = crear_aviso($org, [
        'titulo' => $titulo,
        'mensaje' => $mensaje,
        'imagenes' => $imagenes,
        'animacion' => animacion_valida($paso['animacion']),
        'importancia' => $paso['importancia'],
        'requiere_confirmacion' => (bool) (int) $paso['requiere_confirmacion'],
        'categoria' => 'flujo',
        'audiencia' => 'personas',
        'audiencia_detalle' => 'Flujo: ' . $f['nombre'],
    ], $ids, $f['creado_por'] ? (int) $f['creado_por'] : null);
    if ($push && (int) $f['enviar_push'] && wp_configurado()) {
        try {
            notificar_aviso($org, $avisoId, $ids, ($paso['importancia'] === 'importante' ? '⚠ ' : '') . $titulo, $mensaje,
                $imagenes ? url_imagen($imagenes[0]['archivo']) : null);
        } catch (Throwable $e) {
            error_log('[celioh flujo push] ' . $e->getMessage());
        }
    }
    return $avisoId;
}

/** Registra el envío; si otro proceso ya lo hizo, devuelve false (no se repite). */
function reclamar_envio(int $pasoId, string $clave): bool
{
    return q('INSERT IGNORE INTO flujo_envios (flujo_paso_id, clave) VALUES (?, ?)', [$pasoId, $clave])->rowCount() === 1;
}

/**
 * Ejecuta los flujos activos. Devuelve cuántos avisos creó.
 * $orgId / $empleadoId limitan el alcance (la app solo revisa los suyos).
 */
function ejecutar_flujos(?int $orgId = null, ?int $empleadoId = null, bool $push = true, ?DateTimeImmutable $ahora = null): int
{
    $ahora = $ahora ?? new DateTimeImmutable('now', new DateTimeZone('UTC'));
    $flujos = filas(
        'SELECT f.*, o.zona_horaria AS org_zona, o.nombre AS org_nombre FROM flujos f JOIN organizaciones o ON o.id = f.organizacion_id
          WHERE f.activo = 1 AND o.activo = 1' . ($orgId ? ' AND f.organizacion_id = ?' : '') . ($empleadoId ? " AND f.tipo = 'ingreso'" : ''),
        $orgId ? [$orgId] : []
    );
    $creados = 0;
    foreach ($flujos as $f) {
        $tz = new DateTimeZone(zona_valida($f['org_zona']));
        $desde = new DateTimeImmutable($f['activo_desde'], new DateTimeZone('UTC'));
        $limite = $ahora->modify('-' . FLUJO_ATRASO_MAX_DIAS . ' days');
        $pasos = filas('SELECT * FROM flujo_pasos WHERE flujo_id = ? ORDER BY orden, id', [$f['id']]);
        if (!$pasos) {
            continue;
        }

        if ($f['tipo'] === 'ingreso') {
            $emps = empleados_de_flujo($f, $empleadoId);
            foreach ($pasos as $paso) {
                $enviados = array_flip(array_column(filas('SELECT clave FROM flujo_envios WHERE flujo_paso_id = ?', [$paso['id']]), 'clave'));
                foreach ($emps as $e) {
                    if (isset($enviados['e' . $e['id']])) {
                        continue;
                    }
                    $base = $e['fecha_ingreso']
                        ?: (new DateTimeImmutable($e['creado_en'], new DateTimeZone('UTC')))->setTimezone($tz)->format('Y-m-d');
                    $fecha = (new DateTimeImmutable($base))->modify('+' . (int) $paso['dias_despues'] . ' days')->format('Y-m-d');
                    $momento = local_a_utc($fecha, $f['hora'], $tz);
                    if ($momento > $ahora || $momento < $desde || $momento < $limite) {
                        continue;
                    }
                    if (!reclamar_envio((int) $paso['id'], 'e' . $e['id'])) {
                        continue;
                    }
                    $primer = explode(' ', trim(preg_replace('/\(.*?\)/', '', $e['nombre'])))[0] ?: $e['nombre'];
                    $avisoId = enviar_paso($f, $paso, [(int) $e['id']],
                        personalizar($paso['titulo'], $primer, $f['org_nombre']), personalizar($paso['mensaje'], $primer, $f['org_nombre']), $push);
                    q('UPDATE flujo_envios SET aviso_id = ? WHERE flujo_paso_id = ? AND clave = ?', [$avisoId, $paso['id'], 'e' . $e['id']]);
                    $creados++;
                }
            }
            continue;
        }

        // Recurrente: un aviso por ocurrencia con quienes cumplan la audiencia en ese momento
        $oc = ultima_ocurrencia($f, $ahora, $tz);
        if (!$oc || $oc['utc'] < $desde || $oc['utc'] < $ahora->modify('-1 day')) {
            continue;
        }
        foreach ($pasos as $paso) {
            if (!reclamar_envio((int) $paso['id'], 'r' . $oc['fecha'])) {
                continue;
            }
            $ids = array_map(fn($e) => (int) $e['id'], empleados_de_flujo($f));
            if (!$ids) {
                continue;
            }
            $avisoId = enviar_paso($f, $paso, $ids, personalizar($paso['titulo'], 'equipo', $f['org_nombre']),
                personalizar($paso['mensaje'], 'equipo', $f['org_nombre']), $push);
            q('UPDATE flujo_envios SET aviso_id = ? WHERE flujo_paso_id = ? AND clave = ?', [$avisoId, $paso['id'], 'r' . $oc['fecha']]);
            $creados++;
        }
    }
    return $creados;
}

/** Ejecuta los flujos de una empresa como máximo cada 5 minutos (desde el Hub). */
function ejecutar_flujos_si_toca(int $orgId): void
{
    try {
        $ultima = (int) (config_org($orgId)['flujos_ultima'] ?? 0);
        if (time() - $ultima < 300) {
            return;
        }
        guardar_config($orgId, 'flujos_ultima', (string) time());
        ejecutar_flujos($orgId);
    } catch (Throwable $e) {
        error_log('[celioh flujos] ' . $e->getMessage()); // nunca debe romper la pantalla
    }
}
