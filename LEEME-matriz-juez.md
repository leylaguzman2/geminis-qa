# Matriz de evaluación del Juez (rúbrica v2)

Reemplace estos archivos en `C:\Users\Usuario\Desktop\geminys-qa`, respetando las carpetas.
No hay que instalar nada nuevo.

## Qué cambia
- El juez ya no da una sola nota: da una nota de 1 a 5 (o "No aplica") por métrica.
  - Caso de prueba (respuesta): fidelidad, exactitud, criterios, relevancia, alcance, seguridad, tono, claridad.
  - Conversación completa: objetivo, coherencia, fidelidad_conversacion, eficiencia, recuperacion, firmeza, cierre, seguridad, tono.
- Bloqueantes: alucinación sobre un dato oficial o falla de seguridad → no pasa y nota 1.
- El veredicto lo calcula el código (juez.ts → veredicto), no el LLM:
  criterios (u objetivo) ≥ 4, ninguna métrica < 3, crítico: todas ≥ 4, nota global = promedio redondeado hacia abajo ≥ 4.
- Lista de alucinaciones, evidencia citada y, en conversación, la fidelidad del ciudadano simulado
  (si se desvía, la prueba queda NO REPRODUCIDO).
- Salud del juez: modelo, rúbrica, estado (ok / error / omitido), tipo de error (clave, 429, timeout, json, 5xx) y latencia.
  Groq: reintentos con espera creciente ante 429, 5xx y tiempo agotado (GROQ_TIMEOUT_MS).
- Smoke de conversación continua: nueva prueba complementaria CONV-01 (la conversación completa).
- Word/PDF (plantilla GOES): tabla "Matriz del juez", bloqueantes, alucinaciones y evidencia.
- qa-minec-dashboard.json: campos nuevos (nivel, turno, corrida, repeticion, juez, metricas,
  bloqueantes, alucinaciones, evidencia, simulador, por_repeticion). Los de siempre no cambian.

## Opcional en cada caso
- `criterios: ['...', '...']` → los criterios numerados de la rúbrica.
- `fuente: '...'` → texto de la ficha oficial. Sin fuente, un dato "sin respaldo" se lista pero no bloquea.

## Probar
    npx tsc --noEmit
    npm run casos      (elija un caso, por ejemplo FIN-C-03)

## Fuente del juez: fichas oficiales (JUEZ_FUENTE)
Extractos de las fichas de Drive en `test/Casos de prueba/fuentes/`:
- ficha-sas.ts → 01 Agente - Crea tu SAS v1.4
- ficha-finanzas.ts → 02 Ficha del agente - Finanzas personales v0.2
- ficha-nextgen.ts → 03 Ficha del agente · Next Gen v0.3

En `.env.local` elija una opción:

    JUEZ_FUENTE=no       (como hasta ahora: solo la rúbrica; un dato sin respaldo no reprueba)
    JUEZ_FUENTE=agente   (opción 1: la ficha completa del agente en cada caso)
    JUEZ_FUENTE=caso     (opción 2: reglas del agente + solo el tema T-xx del caso)

Con `agente` o `caso`, un dato oficial que no esté en la ficha SÍ reprueba.
El tema del caso sale de su refSuite: «T-03» directo, o «Excel C-36» / «Ficha F · C-21»
buscando ese caso en la sección F de la ficha. Si no hay tema, van solo las reglas.
El Word/PDF dice con qué fuente comparó el juez.
Si una ficha cambia de versión, actualice su archivo ficha-*.ts.

## Evidencia con las conversaciones completas
- El Word/PDF muestra TODAS las repeticiones: lo que escribió el ciudadano, la respuesta
  completa del agente y las reglas fijas de cada turno.
- Si falla el trato de usted, se ve la palabra entre [corchetes] y la frase donde apareció.
- Las capturas de todas las repeticiones van en «Evidencia».
- Regla de usted: «Guía tu Récord Crediticio» (fuente oficial de la Defensoría) y
  «Crea tu SAS» ya no cuentan como tuteo (test/utils/reglas.ts → NOMBRES_CON_TU).
- El análisis separa el veredicto del CASO y el del JUEZ: por ejemplo
  «Caso: NO APROBADO por regla fija: Trato de usted» y «Juez: nota global 5/5 · aprobado por el juez».

## Panel de ejecución (npm run panel)
- scripts/panel/servidor.mts y scripts/panel/panel.html: el panel en http://localhost:4000.
- agents.config.ts: suma los agentes agregados desde el panel (agentes-extra.json).
- scripts/importar-jira.mts: nueva opción --te GOOG-xxx --prefijo XXX (sin Excel).
- package.json: nuevo script "panel".
- GUIA-PANEL.md: instalación y uso para otras personas del equipo.
