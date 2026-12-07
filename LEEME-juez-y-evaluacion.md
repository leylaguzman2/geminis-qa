# Juez más lógico, 5 repeticiones y evaluación en el reporte con la plantilla GOES

Copia la carpeta geminys-qa encima del proyecto (solo trae los archivos que cambian).
Reemplaza a todas las versiones anteriores de geminys-qa-juez-evaluacion.zip.

## Reporte (plantilla GOES)
- Resumen: Sub Test · Caso · Resultado · Nota del juez · Qué se evaluó (sin «Anterior»).
- Cada caso: «Análisis: qué se evaluó y con cuánto pasó» (repeticiones, reglas fijas,
  criterios, 9 dimensiones, cálculos, correcciones de nota y escala).
- Sin «Ejecutado por» ni «Resultado anterior».
- Si el caso PASA, el reporte muestra la primera repetición que aprobó (con su nota).
- Sin hoja en blanco entre el resumen y el primer caso.

## Juez y repeticiones
- Juez por pasos, razonamiento "high", nota coherente con lo que encontró.
- Lee la nota aunque el modelo la devuelva anidada o con otro nombre; 3 intentos.
- REPETICIONES=5 por defecto: críticos 5 de 5, el resto 3 de 5.

## IMPORTANTE: tu .env.local dice REPETICIONES=3. Cámbialo a:
    REPETICIONES=5
    JUEZ_RAZONAMIENTO=high

## Probar
    npm run caso FIN-C-03
