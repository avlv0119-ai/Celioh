<?php
/** GET /api/hora.php — hora del servidor (ancla antitrampa y prueba de conexión). */
require __DIR__ . '/lib/bootstrap.php';
metodo('GET');
responder(['version' => '1.0.0']);
