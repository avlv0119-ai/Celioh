<?php
/** Conexión PDO única. Siempre sentencias preparadas, sesión en UTC. */
declare(strict_types=1);

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=utf8mb4',
        cfg('db.host', 'localhost'),
        cfg('db.nombre', '')
    );
    if (cfg('db.puerto')) {
        $dsn .= ';port=' . (int) cfg('db.puerto');
    }
    $pdo = new PDO($dsn, (string) cfg('db.usuario', ''), (string) cfg('db.clave', ''), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false,
    ]);
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}

/** Ejecuta una consulta preparada y devuelve el statement. */
function q(string $sql, array $params = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st;
}

function fila(string $sql, array $params = []): ?array
{
    $r = q($sql, $params)->fetch();
    return $r === false ? null : $r;
}

function filas(string $sql, array $params = []): array
{
    return q($sql, $params)->fetchAll();
}

function valor(string $sql, array $params = [])
{
    $r = q($sql, $params)->fetchColumn();
    return $r === false ? null : $r;
}

/** Fecha UTC en formato MySQL. */
function ahora_utc(string $modificar = ''): string
{
    $d = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    if ($modificar !== '') {
        $d = $d->modify($modificar);
    }
    return $d->format('Y-m-d H:i:s');
}
