# Casos del Excel + Jira, con juez (24 nov 2026)

Copia estos archivos sobre tu carpeta geminys-qa (Reemplazar los archivos en el destino).

| Archivo | Nuevo / cambio |
|---|---|
| scripts/importar-jira.mts | NUEVO · npm run jira: lee el Excel y, por cada clave GOOG, el Sub Test en Jira (solo lectura) |
| scripts/actualizar-excel.mts | NUEVO · npm run excel: escribe Estado, Observación y Fecha en el Excel |
| test/Casos de prueba/casos-jira/casos-jira.ts | NUEVO · convierte lo importado en casos normales (menú, juez, Word/PDF) |
| test/Casos de prueba/casos-de-prueba.ts | suma los casos de Jira a la lista |
| test/Casos de prueba/tipos.ts | categoría nueva «Casos de Jira (Excel)» |
| test/utils/reporte-casos.ts | guarda el resumen del juez en historial.json (para la Observación del Excel) |
| package.json | scripts jira y excel; dependencia exceljs |
| .env.example | variables de Jira y del Excel |
| README.md | sección «Casos del Excel + Jira» |

El juez no cambia: califica cada repetición contra el «Resultado esperado» del Sub Test.
