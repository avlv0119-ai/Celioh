<?php
/**
 * POST /api/empleado/sincronizar.php
 * {
 *   dispositivo_ms: hora del teléfono al enviar,
 *   pendientes: cuántas tenía pendientes el teléfono,
 *   checadas: [ { uuid, tipo, ts_ms, perf_ms, lat, lng, precision, dentro_radio,
 *                 ancla: {servidor_ms, dispositivo_ms, perf_ms}, max_visto_ms,
 *                 verificacion, webauthn: {...}, origen } ]
 * }
 * → { resultados: [ { uuid, estado: registrada|duplicada|rechazada, banderas, error } ] }
 *
 * Idempotente: reenviar el mismo lote nunca crea checadas dobles.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/checadas.php';
require __DIR__ . '/../lib/perfil.php';

const MAX_LOTE = 200;

metodo('POST');
$emp = requerir_empleado();
$d = cuerpo_json();
$lista = $d['checadas'] ?? [];
if (!is_array($lista)) {
    fallar('«checadas» debe ser una lista.', 422);
}
if (count($lista) > MAX_LOTE) {
    fallar('Máximo ' . MAX_LOTE . ' checadas por envío.', 413);
}

$servidorMs = servidor_ms();
$desfase = isset($d['dispositivo_ms']) && is_numeric($d['dispositivo_ms']) ? (int) $d['dispositivo_ms'] - $servidorMs : null;
$sede = sede_de($emp);
$conf = config_org((int) $emp['organizacion_id']);
$ctx = [
    'sede' => $sede,
    'conf' => $conf,
    'pedir_foto' => pide_foto($emp, $sede, $conf),
    'servidor_ms' => $servidorMs,
    'desfase_sync_ms' => $desfase,
];

$resultados = [];
$noGuardadas = 0;
foreach ($lista as $c) {
    $r = registrar_checada($emp, $c, $ctx);
    if ($r['estado'] === 'rechazada') {
        $noGuardadas++;
    }
    $resultados[] = $r;
}

q(
    'UPDATE empleados SET ultima_sincronizacion = UTC_TIMESTAMP(), pendientes_reportadas = ? WHERE id = ?',
    [$noGuardadas, $emp['id']]
);
$expira = renovar_sesion((int) $emp['_sesion']['id'], (int) cfg('token_empleado_dias', 30) * 86400);

responder([
    'resultados' => $resultados,
    'expira_ms' => $expira,
]);
