<?php
/**
 * Subir una imagen para un aviso (multipart, campo «imagen»).
 * POST → { archivo, url, ancho, alto }
 * La imagen se valida y se vuelve a codificar (sin metadatos como la ubicación
 * GPS). Se usa al crear el aviso pasando «archivo» en imagenes[].
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/archivos.php';

metodo('POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];

$datos = leer_subida('imagen', IMAGEN_MAX_BYTES);
[$contenido, $ext, $ancho, $alto] = procesar_imagen($datos);
$rel = guardar_archivo($org, 'avisos', $contenido, $ext);
responder(['archivo' => $rel, 'url' => url_imagen($rel), 'ancho' => $ancho, 'alto' => $alto], 201);
