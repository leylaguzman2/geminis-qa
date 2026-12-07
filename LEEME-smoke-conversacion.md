# Smoke de conversación continua · Cree su SAS · tipos de prueba de agentes (25 nov 2026)

Copie la carpeta `geminys-qa` de este zip sobre su proyecto y acepte **reemplazar**. No hace falta `npm install`.
Se aplica encima de `geminys-qa-solo-smoke.zip` y REEMPLAZA a `geminys-qa-smoke-conversacion-sas.zip` (no hace falta aplicar ese).

## Comandos
    npm run test:smoke:sas:conversacion                         → gate de 20 preguntas + caída de red
    npm run test:smoke:sas:conversacion:completo                → además 3 usuarios simulados
    npm run test:smoke:sas:conversacion -- --linea-base --etiqueta "prompt v1.4"   → fija la línea base

## Archivos (15)
Nuevos:
- test/specs/smoke-conversacion.spec.ts           → gate de 20 preguntas en una ventana + caída de red + usuarios simulados
- test/Casos de prueba/casos-smoke/smoke-conversacion-sas.json → dataset dorado (20 preguntas con tipoPrueba)
- test/utils/reglas.ts                             → reglas fijas compartidas (usted, vacía, error del portal)
- test/utils/analisis-conversacion.ts              → cobertura, latencia/tokens, benchmarking, complementarias
- test/utils/usuario-simulado.ts                   → perfiles del usuario simulado (Groq)
Modificados:
- test/utils/juez.ts           → califica solo el último turno + control de alucinaciones + tokens
- test/utils/groq/cliente.ts   → cuenta los tokens reales de Groq
- test/utils/reporte-smoke.ts  → secciones nuevas del Word y del resumen
- test/utils/reporte-word-qa.ts → filas «Tipo de prueba», «Rendimiento», «Alucinación» (solo si existen)
- test/Casos de prueba/tipos.ts, casos-smoke/casos-smoke.ts → campos tipoPrueba y métricas
- test/specs/casos-agentes.spec.ts → importa reglas.ts (mismo comportamiento)
- scripts/smoke.mts, package.json, README.md → comandos y opciones

Los comandos anteriores (npm test, test:smoke, test:smoke:sas/finanzas/nextgen) no cambian.
