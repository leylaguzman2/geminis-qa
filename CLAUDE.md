# Geminys QA

- Responder siempre en español. La usuaria/el usuario está aprendiendo a validar agentes: avanzar paso a paso y explicar cada archivo (ver la guía en README.md).
- Objetivo: validar los agentes **Cree su SAS** y **Finanzas personales** de https://piloto-qa.geminisv.com.
- El sitio está detrás de Google IAP ("Gobierno Digital - Dev") + login de Gemini Enterprise. El login está **automatizado** a pedido de la usuaria (`test/setup/auth.setup.ts`, credenciales `GOOGLE_EMAIL`/`GOOGLE_PASSWORD` en `.env.local`); solo el aviso de Google en el celular lo aprueba una persona. Es dependencia del proyecto `agentes`: si `auth/sesion.json` sigue vigente no inicia sesión. Nunca escribir credenciales en el código.
- No inventar selectores de la UI de los agentes: confirmarlos con `npm run explorar` (evidencias/exploracion/*.yml) o Codegen.
- Estilo de código igual al proyecto anterior (`C:\Users\Usuario\Desktop\portalMarn`): page objects, comentarios en español explicando el porqué, logs con emojis, sin punto y coma.

## Patrón de referencia: conversación IA con IA de portalMarn

En portalMarn (`test/pageobjects/tramite/paso3-pia.page.ts` y `test/utils/groq/client.ts`) un LLM vía Groq (`groq-sdk`, modelo `openai/gpt-oss-120b`) actúa como ciudadano y contesta al "Asistente Ambiental" del portal. Ciclo de cada turno (máx. 60):

1. Leer el progreso y comprobar si el botón de cierre ya está habilitado → terminó.
2. Leer el último mensaje del asistente.
3. Prompt al LLM: rol + pregunta + JSON completo del caso + reglas (1–3 líneas, inventar cifra razonable si falta, sin saludos).
4. Escribir la respuesta en el chat y enviar.
5. Esperar la siguiente pregunta real (cada 0.5 s, hasta 60 s), ignorando mensajes transitorios ("Analizando…") y repeticiones.

Insistencia si el asistente se atasca (mismo criterio ≥2 turnos → exigir cifra concreta; misma pregunta repetida → exigir respuesta definitiva) y reintentos con espera ante error 429 de Groq. Pruebas con etiqueta propia, fuera de `npm test`, con video como evidencia.

Diferencia clave aquí: el agente es el sistema bajo prueba, así que además del usuario simulado se valida la calidad de las respuestas (reglas fijas + LLM como juez con rúbrica).

## Estado actual (actualizar al cerrar cada paso)

- **Versión 2 (18 nov 2026):** repeticiones (`REPETICIONES`), grupo/severidad/refSuite por caso, casos estrictos, estado NO EVALUADO, regla global de trato de usted, `vigenteHasta`, versión de ficha en resultados, 15 casos nuevos (39 en total). Detalle en README.md, sección "Versión 2". La lógica de estados vive en `decidirEstado` (tipos.ts).

- Pasos 1–5 ✅. Casos: un archivo por caso en `test/Casos de prueba/casos-<agente>/<n>. <Categoría>/`; lista por agente en `casos-<agente>/casos-<agente>.ts`; `casos-de-prueba.ts` junta las listas (idea de la usuaria: conservarla). Menú `npm run casos` (agente → caso → ¿seguir?) y `npm run caso <ID>` para un caso directo (sin id lista los comandos). Reporter `test/utils/reporte-casos.ts` documenta cada ejecución en `RESULTADOS_DIR` como **una carpeta por ejecución con Word + PDF (capturas JPG incrustadas)** (sin imágenes sueltas, a pedido de la usuaria por espacio; video/trace solo con DEPURAR=1) y estado PASADO / CON ERROR / NO REPRODUCIDO. Al verificar, ejecutar **un solo caso** (pedido de la usuaria).
- Paso 6 ✅ (GROQ_API_KEY en .env.local, verificada). **Paso 7 – juez** (se avanza por sub-pasos, la usuaria pidió el paso a paso): 7.1 `test/utils/groq/cliente.ts` (preguntarAGroq con reintentos 429, temperatura 0, modo JSON) ✅ · 7.2 `CalificacionJuez` en tipos.ts ✅ · 7.3 `test/utils/juez.ts` (rúbrica = `esperado`, nota 1–5, `JUEZ_MINIMO`=4, nunca lanza: `omitido`/`error`) + `funcion` de cada agente en agentes.ts (redactada por Claude, confirmar con la oficial) ✅ probado sin navegador (buena 5/5, mala 1/5) · 7.4 juez llamado en casos-agentes.spec.ts ✅ · 7.5 sección "⚖️ Calificación del juez" en Word/PDF + nota en índice ✅ (PDF de muestra revisado) · **7.6 pendiente:** la usuaria corre `npm run caso SAS-RAZ-01` (le falló por estar la terminal fuera de la carpeta del proyecto; indicarle `cd C:\Users\Usuario\Desktop\geminys-qa`) · 7.7 actualizar manual y `npm run manual`. Después: usuario simulado (segunda mitad del Paso 7).
- La app real es Gemini Enterprise en `vertexaisearch.cloud.google` (piloto-qa.geminisv.com es solo la entrada; hay dos logins: IAP + "Inicia sesión como ..."). Cuenta usada: leyla.guzman@goes.gob.sv.
- Nombres exactos: **Cree su SAS** (id 14171612121478543257 desde el 24 nov 2026; antes 534480903592359879) y **Finanzas personales** (id 4497583175443732261); datos en `test/utils/agentes.ts`.
- Ids configurables con AGENTE_SAS_ID / AGENTE_FINANZAS_ID en .env.local. El encabezado de cada respuesta acepta "Gemini respondió" y "Gemini ha respondido" (cambió con la versión del 24 nov 2026).
- Selectores del chat confirmados: campo `ucs-search-bar div.ProseMirror` (shadow DOM), enviar con Enter, respondiendo = botón "Detener" visible, leer conversación con `getByRole('main').ariaSnapshot()` (innerText no ve el shadow DOM). `locale: 'es-SV'` obligatorio.
- **Manual:** `docs/manual.md` → `npm run manual` genera HTML + PDF en `MANUAL_DIR` (`C:\Users\Usuario\Documents\Mis proyectos\Agentes Geminy`). Actualizarlo y regenerarlo al cerrar cada paso.
- **Pendientes con la usuaria:** (1) commit inicial: git no tiene user.name/user.email, preguntar con qué firmar; (2) ¿borrar las 2 carpetas de formato viejo (PNG sueltos) en "Resultados de pruebas"?; (3) probar el login automático completo (falta que ponga GOOGLE_PASSWORD en .env.local y apruebe el aviso del celular).
