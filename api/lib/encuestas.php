<?php
/**
 * Encuestas: clima laboral, confirmaciones y NOM-035 (Guía de referencia I).
 *
 * preguntas: [{id, tipo, texto, opciones?, obligatoria, seccion?, mostrar_si?}]
 *   tipo: si_no | opcion | varias | escala (1 a 5) | texto
 *   mostrar_si: {preguntas: [ids], valor: "si"} → solo se pregunta si alguna de
 *   esas respuestas es «sí» (así funciona la Guía I de la NOM-035).
 */
declare(strict_types=1);

const ENC_TIPOS = ['si_no', 'opcion', 'varias', 'escala', 'texto'];
const ENC_PREGUNTAS_MAX = 80;
const ENC_OPCIONES_MAX = 12;
const ENC_TEXTO_MAX = 1000;

/** Plantillas listas para usar. */
function plantillas_encuesta(): array
{
    $siNo = fn(string $id, string $txt, string $sec, ?array $si = null) => array_filter([
        'id' => $id, 'tipo' => 'si_no', 'texto' => $txt, 'obligatoria' => true, 'seccion' => $sec,
        'mostrar_si' => $si ? ['preguntas' => $si, 'valor' => 'si'] : null,
    ], fn($v) => $v !== null);
    $s1 = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    $secI = 'I. Acontecimiento traumático severo — ¿Ha presenciado o sufrido alguna vez, durante o con motivo del trabajo, un acontecimiento como los siguientes?';
    $secII = 'II. Recuerdos persistentes sobre el acontecimiento (durante el último mes)';
    $secIII = 'III. Esfuerzo por evitar circunstancias parecidas o asociadas al acontecimiento (durante el último mes)';
    $secIV = 'IV. Afectación (durante el último mes)';
    $escala = fn(string $id, string $txt, string $sec) => ['id' => $id, 'tipo' => 'escala', 'texto' => $txt, 'obligatoria' => true, 'seccion' => $sec];

    return [
        'nom035_guia1' => [
            'titulo' => 'NOM-035: Acontecimientos traumáticos severos',
            'descripcion' => "Cuestionario de la Guía de referencia I de la NOM-035-STPS-2018. Sirve para identificar a quien vivió un acontecimiento traumático severo en el trabajo y necesita valoración clínica.\n\nTus respuestas son confidenciales: solo las ve el área de Recursos Humanos responsable.",
            'anonima' => false,
            'plantilla' => 'nom035_guia1',
            'preguntas' => [
                $siNo('p1', '¿Accidente que tenga como consecuencia la muerte, la pérdida de un miembro o una lesión grave?', $secI),
                $siNo('p2', '¿Asaltos?', $secI),
                $siNo('p3', '¿Actos violentos que derivaron en lesiones graves?', $secI),
                $siNo('p4', '¿Secuestro?', $secI),
                $siNo('p5', '¿Amenazas?', $secI),
                $siNo('p6', '¿Cualquier otro que ponga en riesgo su vida o salud, y/o la de otras personas?', $secI),
                $siNo('p7', '¿Ha tenido recuerdos recurrentes sobre el acontecimiento que le provocan malestares?', $secII, $s1),
                $siNo('p8', '¿Ha tenido sueños de carácter recurrente sobre el acontecimiento, que le producen malestar?', $secII, $s1),
                $siNo('p9', '¿Se ha esforzado por evitar todo tipo de sentimientos, conversaciones o situaciones que le puedan recordar el acontecimiento?', $secIII, $s1),
                $siNo('p10', '¿Se ha esforzado por evitar todo tipo de actividades, lugares o personas que motivan recuerdos del acontecimiento?', $secIII, $s1),
                $siNo('p11', '¿Ha tenido dificultad para recordar alguna parte importante del evento?', $secIII, $s1),
                $siNo('p12', '¿Ha disminuido su interés en sus actividades cotidianas?', $secIII, $s1),
                $siNo('p13', '¿Se ha sentido usted alejado o distante de los demás?', $secIII, $s1),
                $siNo('p14', '¿Ha notado que tiene dificultad para expresar sus sentimientos?', $secIII, $s1),
                $siNo('p15', '¿Ha tenido la impresión de que su vida se va a acortar, que va a morir antes que otras personas o que tiene un futuro limitado?', $secIII, $s1),
                $siNo('p16', '¿Ha tenido usted dificultades para dormir?', $secIV, $s1),
                $siNo('p17', '¿Ha estado particularmente irritable o le han dado arranques de coraje?', $secIV, $s1),
                $siNo('p18', '¿Ha tenido dificultad para concentrarse?', $secIV, $s1),
                $siNo('p19', '¿Ha estado nervioso o constantemente en alerta?', $secIV, $s1),
                $siNo('p20', '¿Se ha sobresaltado fácilmente por cualquier cosa?', $secIV, $s1),
            ],
        ],
        'clima' => [
            'titulo' => 'Encuesta de clima laboral',
            'descripcion' => 'Queremos saber cómo te sientes en tu trabajo. Es anónima: nadie sabrá qué contestaste. Toma 2 minutos.',
            'anonima' => true,
            'plantilla' => 'clima',
            'preguntas' => [
                $escala('c1', 'Me siento a gusto trabajando aquí.', 'Del 1 (nada de acuerdo) al 5 (totalmente de acuerdo)'),
                $escala('c2', 'Tengo claro qué se espera de mi trabajo.', 'Del 1 (nada de acuerdo) al 5 (totalmente de acuerdo)'),
                $escala('c3', 'Mi jefe(a) me trata con respeto.', 'Del 1 (nada de acuerdo) al 5 (totalmente de acuerdo)'),
                $escala('c4', 'Tengo las herramientas que necesito para hacer bien mi trabajo.', 'Del 1 (nada de acuerdo) al 5 (totalmente de acuerdo)'),
                $escala('c5', 'Mi carga de trabajo es razonable.', 'Del 1 (nada de acuerdo) al 5 (totalmente de acuerdo)'),
                $escala('c6', 'Recomendaría esta empresa a un amigo para trabajar.', 'Del 1 (nada de acuerdo) al 5 (totalmente de acuerdo)'),
                ['id' => 'c7', 'tipo' => 'texto', 'texto' => '¿Qué podríamos mejorar?', 'obligatoria' => false],
            ],
        ],
        'evento' => [
            'titulo' => 'Confirma tu asistencia',
            'descripcion' => 'Ayúdanos a organizar el evento.',
            'anonima' => false,
            'plantilla' => 'evento',
            'preguntas' => [
                ['id' => 'e1', 'tipo' => 'si_no', 'texto' => '¿Vas a asistir?', 'obligatoria' => true],
                ['id' => 'e2', 'tipo' => 'opcion', 'texto' => '¿Cuántos acompañantes llevas?', 'opciones' => ['Ninguno', '1', '2', '3 o más'],
                    'obligatoria' => true, 'mostrar_si' => ['preguntas' => ['e1'], 'valor' => 'si']],
                ['id' => 'e3', 'tipo' => 'texto', 'texto' => '¿Alguna restricción de comida?', 'obligatoria' => false,
                    'mostrar_si' => ['preguntas' => ['e1'], 'valor' => 'si']],
            ],
        ],
    ];
}

/** Valida y limpia las preguntas que arma RH. */
function validar_preguntas($lista): array
{
    if (!is_array($lista) || !$lista) {
        fallar('Agrega al menos una pregunta.', 422, ['campo' => 'preguntas']);
    }
    if (count($lista) > ENC_PREGUNTAS_MAX) {
        fallar('Son demasiadas preguntas (máximo ' . ENC_PREGUNTAS_MAX . ').', 422, ['campo' => 'preguntas']);
    }
    $out = [];
    $ids = [];
    foreach (array_values($lista) as $i => $p) {
        $n = $i + 1;
        if (!is_array($p)) {
            fallar("La pregunta {$n} no es válida.", 422, ['campo' => 'preguntas']);
        }
        $tipo = (string) ($p['tipo'] ?? '');
        if (!in_array($tipo, ENC_TIPOS, true)) {
            fallar("Elige el tipo de la pregunta {$n}.", 422, ['campo' => 'preguntas']);
        }
        $texto = trim((string) ($p['texto'] ?? ''));
        if ($texto === '' || mb_strlen($texto) > 300) {
            fallar("Escribe la pregunta {$n} (máximo 300 caracteres).", 422, ['campo' => 'preguntas']);
        }
        $id = preg_match('/^[a-z0-9_]{1,12}$/', (string) ($p['id'] ?? '')) ? (string) $p['id'] : 'q' . $n;
        if (isset($ids[$id])) {
            $id = 'q' . $n . '_' . $i;
        }
        $ids[$id] = true;
        $q = ['id' => $id, 'tipo' => $tipo, 'texto' => $texto, 'obligatoria' => (bool) ($p['obligatoria'] ?? true)];
        if (in_array($tipo, ['opcion', 'varias'], true)) {
            $ops = array_values(array_unique(array_filter(array_map(fn($o) => mb_substr(trim((string) $o), 0, 120), (array) ($p['opciones'] ?? [])), 'strlen')));
            if (count($ops) < 2 || count($ops) > ENC_OPCIONES_MAX) {
                fallar("La pregunta {$n} necesita de 2 a " . ENC_OPCIONES_MAX . ' opciones.', 422, ['campo' => 'preguntas']);
            }
            $q['opciones'] = $ops;
        }
        if (!empty($p['seccion'])) {
            $q['seccion'] = mb_substr(trim((string) $p['seccion']), 0, 300);
        }
        if (!empty($p['mostrar_si']['preguntas']) && is_array($p['mostrar_si']['preguntas'])) {
            $q['mostrar_si'] = ['preguntas' => array_values(array_filter($p['mostrar_si']['preguntas'], fn($x) => isset($ids[$x]))), 'valor' => 'si'];
            if (!$q['mostrar_si']['preguntas']) {
                unset($q['mostrar_si']);
            }
        }
        $out[] = $q;
    }
    return $out;
}

/** ¿Se debe hacer esta pregunta, según lo que ya contestó? */
function pregunta_visible(array $p, array $resp): bool
{
    if (empty($p['mostrar_si'])) {
        return true;
    }
    foreach ($p['mostrar_si']['preguntas'] as $id) {
        if (($resp[$id] ?? null) === $p['mostrar_si']['valor']) {
            return true;
        }
    }
    return false;
}

/** Valida las respuestas del colaborador. Devuelve solo las de preguntas visibles. */
function validar_respuestas(array $preguntas, $resp): array
{
    if (!is_array($resp)) {
        fallar('Respuestas inválidas.', 422);
    }
    $out = [];
    foreach ($preguntas as $p) {
        if (!pregunta_visible($p, $out)) {
            continue;
        }
        $v = $resp[$p['id']] ?? null;
        $vacio = $v === null || $v === '' || $v === [];
        if ($vacio) {
            if ($p['obligatoria']) {
                fallar('Contesta: «' . $p['texto'] . '»', 422, ['campo' => $p['id']]);
            }
            continue;
        }
        switch ($p['tipo']) {
            case 'si_no':
                if (!in_array($v, ['si', 'no'], true)) {
                    fallar('Respuesta inválida.', 422, ['campo' => $p['id']]);
                }
                break;
            case 'opcion':
                if (!in_array($v, $p['opciones'], true)) {
                    fallar('Respuesta inválida.', 422, ['campo' => $p['id']]);
                }
                break;
            case 'varias':
                if (!is_array($v) || array_diff($v, $p['opciones'])) {
                    fallar('Respuesta inválida.', 422, ['campo' => $p['id']]);
                }
                $v = array_values(array_unique($v));
                break;
            case 'escala':
                if (!is_numeric($v) || (int) $v < 1 || (int) $v > 5) {
                    fallar('Elige del 1 al 5.', 422, ['campo' => $p['id']]);
                }
                $v = (int) $v;
                break;
            case 'texto':
                $v = mb_substr(trim((string) $v), 0, ENC_TEXTO_MAX);
                break;
        }
        $out[$p['id']] = $v;
    }
    return $out;
}

/**
 * NOM-035 Guía I: requiere valoración clínica si contestó «sí» en la sección I y
 * además: algún «sí» en la sección II, o 3 o más en la III, o 2 o más en la IV.
 */
function nom035_requiere_valoracion(array $r): bool
{
    $si = fn(array $ids) => count(array_filter($ids, fn($id) => ($r[$id] ?? null) === 'si'));
    if (!$si(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'])) {
        return false;
    }
    return $si(['p7', 'p8']) >= 1
        || $si(['p9', 'p10', 'p11', 'p12', 'p13', 'p14', 'p15']) >= 3
        || $si(['p16', 'p17', 'p18', 'p19', 'p20']) >= 2;
}

/** Resultados agregados por pregunta. */
function resultados_encuesta(array $preguntas, array $respuestas): array
{
    $out = [];
    foreach ($preguntas as $p) {
        $vals = [];
        foreach ($respuestas as $r) {
            if (array_key_exists($p['id'], $r)) {
                $vals[] = $r[$p['id']];
            }
        }
        $x = ['id' => $p['id'], 'tipo' => $p['tipo'], 'texto' => $p['texto'], 'seccion' => $p['seccion'] ?? null, 'respuestas' => count($vals)];
        if ($p['tipo'] === 'texto') {
            $x['textos'] = array_values(array_filter($vals, 'strlen'));
            shuffle($x['textos']); // el orden no debe delatar a nadie
        } elseif ($p['tipo'] === 'escala') {
            $x['conteo'] = array_fill_keys(['1', '2', '3', '4', '5'], 0);
            foreach ($vals as $v) {
                $x['conteo'][(string) $v]++;
            }
            $x['promedio'] = $vals ? round(array_sum($vals) / count($vals), 2) : null;
        } else {
            $ops = $p['tipo'] === 'si_no' ? ['si', 'no'] : $p['opciones'];
            $x['conteo'] = array_fill_keys($ops, 0);
            foreach ($vals as $v) {
                foreach ((array) $v as $u) {
                    if (isset($x['conteo'][$u])) {
                        $x['conteo'][$u]++;
                    }
                }
            }
        }
        $out[] = $x;
    }
    return $out;
}
