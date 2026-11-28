<?php
/**
 * Gafete virtual del colaborador.
 * GET → { gafete: {nombre, puesto, foto (data URL), verificar_url, …} }
 * La app lo guarda en el teléfono para mostrarlo sin internet.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/gafete.php';

metodo('GET');
$emp = requerir_empleado();
responder(['gafete' => datos_gafete($emp, $emp['org_nombre'])]);
