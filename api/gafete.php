<?php
/**
 * Verificación pública de un gafete (lo que se abre al escanear el QR).
 * GET ?g=<id>-<versión>-<firma>
 * Muestra si la persona es colaborador activo, con su foto, nombre y puesto.
 * No muestra datos sensibles (ni NSS, ni domicilio, ni contacto de emergencia).
 */
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/gafete.php';

metodo('GET');
$e = empleado_de_codigo((string) ($_GET['g'] ?? ''));
$estado = !$e ? 'invalido'
    : ((!(int) $e['activo'] || !(int) $e['org_activo']) ? 'baja'
    : ($e['_version_qr'] !== (int) $e['gafete_version'] ? 'reemplazado' : 'activo'));

$tz = new DateTimeZone(zona_valida($e ? (string) valor('SELECT zona_horaria FROM organizaciones WHERE id = ?', [$e['organizacion_id']]) : null));
$ahora = new DateTimeImmutable('now', $tz);
$meses = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
$cuando = $ahora->format('j') . ' de ' . $meses[(int) $ahora->format('n')] . ' de ' . $ahora->format('Y') . ', ' . $ahora->format('g:i') . ($ahora->format('A') === 'AM' ? ' a. m.' : ' p. m.');
$h = fn($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');

$titulos = [
    'activo' => ['Colaborador activo', 'ok'],
    'baja' => ['Este gafete ya no está vigente', 'mal'],
    'reemplazado' => ['Este gafete fue reemplazado', 'mal'],
    'invalido' => ['Código no válido', 'mal'],
];
[$titulo, $clase] = $titulos[$estado];
$texto = match ($estado) {
    'activo' => 'Trabaja actualmente en ' . $h(rtrim($e['org_nombre'], '.')) . '.',
    'baja' => $h($e['nombre']) . ' ya no aparece como colaborador activo de ' . $h(rtrim($e['org_nombre'], '.')) . '.',
    'reemplazado' => 'La empresa emitió un gafete nuevo para esta persona. Pídele que te muestre el actual en su app.',
    'invalido' => 'Este código no corresponde a ningún gafete de Celioh. Puede estar alterado.',
};
$foto = $estado === 'activo' ? foto_gafete_data_url($e['foto'] ?? null) : null;
$iniciales = $e ? implode('', array_map(fn($p) => mb_substr($p, 0, 1), array_slice(preg_split('/\s+/', trim(preg_replace('/\(.*?\)/', '', $e['nombre']))), 0, 2))) : '';

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header("Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'");
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
?><!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title><?= $h($titulo) ?> · Celioh.</title>
<style>
  :root { --cloud: #F8F6EC; --ink: #1F2A35; --ink2: #44505C; --cel: #4B7FAE; --mid: #2F567A; --ok: #2F567A; --okbg: #E1ECF5; --err: #A33F47; --errbg: #F9E4E5; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; background: var(--cloud); color: var(--ink);
    font: 500 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { width: 100%; max-width: 380px; background: #fff; border-radius: 24px; box-shadow: 0 12px 40px rgba(31,42,53,.12); overflow: hidden; text-align: center; }
  .cab { padding: 28px 24px 20px; }
  .cab--ok { background: linear-gradient(160deg, #C9C6EE, #ECE7B3); padding-bottom: 84px; }
  .cab--mal { background: var(--errbg); }
  .sello { width: 64px; height: 64px; border-radius: 50%; margin: 0 auto 12px; display: grid; place-items: center; font-size: 34px; font-weight: 800; color: #fff; }
  .sello--ok { background: var(--ok); }
  .sello--mal { background: var(--err); }
  h1 { margin: 0; font-size: 22px; line-height: 1.2; }
  .cab--mal h1 { color: var(--err); }
  .cuerpo { padding: 24px; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .foto { width: 132px; height: 132px; border-radius: 20px; object-fit: cover; border: 4px solid #fff; box-shadow: 0 4px 16px rgba(31,42,53,.15); margin-top: -64px; background: var(--okbg); }
  .ini { width: 132px; height: 132px; border-radius: 20px; display: grid; place-items: center; margin-top: -64px; background: var(--okbg); color: var(--mid); font-size: 44px; font-weight: 800; border: 4px solid #fff; }
  .nombre { font-size: 20px; font-weight: 800; margin-top: 8px; }
  .dato { color: var(--ink2); }
  p.txt { color: var(--ink2); margin: 8px 0 0; }
  .pie { border-top: 1px solid rgba(31,42,53,.08); padding: 14px 24px; font-size: 13px; color: var(--ink2); }
  .marca { font-weight: 800; color: var(--cel); letter-spacing: -.02em; }
</style>
</head>
<body>
<main>
  <div class="cab cab--<?= $clase ?>">
    <div class="sello sello--<?= $clase ?>" aria-hidden="true"><?= $clase === 'ok' ? '✓' : '!' ?></div>
    <h1><?= $h($titulo) ?></h1>
  </div>
  <div class="cuerpo">
    <?php if ($estado === 'activo'): ?>
      <?php if ($foto): ?><img class="foto" src="<?= $h($foto) ?>" alt="Foto de <?= $h($e['nombre']) ?>"><?php else: ?><div class="ini" aria-hidden="true"><?= $h(mb_strtoupper($iniciales)) ?></div><?php endif; ?>
      <div class="nombre"><?= $h($e['nombre']) ?></div>
      <?php if ($e['puesto']): ?><div class="dato"><?= $h($e['puesto']) ?></div><?php endif; ?>
      <div class="dato">No. de empleado <strong><?= $h($e['numero_empleado']) ?></strong></div>
    <?php endif; ?>
    <p class="txt"><?= $texto ?></p>
  </div>
  <div class="pie">Verificado el <?= $h($cuando) ?> con <span class="marca">Celioh.</span></div>
</main>
</body>
</html>
