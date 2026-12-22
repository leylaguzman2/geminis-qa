# Panel de ejecución QA · guía para el equipo

El panel es una página en su navegador para ejecutar los casos de prueba de los
agentes sin escribir comandos. Corre en **su** computadora y usa **su** cuenta
institucional de Gemini Enterprise.

## Instalación (una sola vez)

> Después de copiar esta versión ejecute `npm install` una vez (agrega la librería que lee PDF).


1. Instale **Node.js 24** (https://nodejs.org) y **Google Chrome**.
2. Copie la carpeta `geminis-qa` en su computadora (por ejemplo, en el Escritorio).
3. Abra **PowerShell** en esa carpeta y ejecute:

       npm install
       npx playwright install chromium

4. Copie `.env.example` como `.env.local` y complete **sus** datos:
   - `QA_USUARIO` = su correo @goes.gob.sv
   - `GROQ_API_KEY` = su clave de Groq (https://console.groq.com/keys)
   - `JIRA_EMAIL` y `JIRA_API_TOKEN` = su usuario y token de Jira
     (https://id.atlassian.com/manage-profile/security/api-tokens)
   - `PANEL_REGISTRO` = la carpeta compartida del equipo (opcional, para el historial)
   Nunca comparta este archivo: tiene sus claves.
5. Guarde su sesión de Gemini Enterprise:

       npm run sesion

   Se abre Chrome: inicie sesión con su cuenta institucional y siga las indicaciones.
   Repítalo cuando la sesión venza.

## Uso diario

    npm run panel

Se abre `http://localhost:4000`. Deje abierta la ventana de PowerShell mientras lo usa.

- **Ejecutar**: elija el agente, qué ejecutar (un caso, varios, un bloque de 5,
  todos o el smoke), las repeticiones y contra qué compara el juez. Pulse Ejecutar.
- **Inicio de sesión** (tarjeta en «1. Agente»): pruebas de pantalla del login del
  portal (HU GOOG-406, Test Execution GOOG-434, casos PORTAL-LOGIN-01 a 15). No usan
  el juez ni repeticiones. Usan la cuenta de GOOGLE_EMAIL; para no bloquearla,
  LOGIN-09 a LOGIN-13 quedan NO EVALUADO (manuales) y LOGIN-07 solo corre con
  PORTAL_PERMITIR_FALLO=1. Desde PowerShell: `npm run login` o `npm run caso PORTAL-LOGIN-01`.
- **Re-test de bugs** (en «Ejecutar», paso 2): lista los bugs de Jira en el estado
  elegido (por defecto «Lista para QA»; también Rechazado QA, En curso, Por hacer,
  Finalizada) con el Sub Test vinculado. Al marcar un bug se ejecuta su caso con las
  opciones de siempre. Jira solo se lee: el panel no cambia el estado del bug ni del
  Sub Test. Un bug sin Sub Test vinculado, o cuyo Sub Test no está en los casos del
  panel, aparece abajo como «Sin caso en el panel».
- **Generar casos**: lea un PDF o Word (de cualquier carpeta, también de Google
  Drive para escritorio) y el panel propone casos nuevos comparándolos con los Sub
  Tests que ya están en Jira (solo lectura). También avisa de casos existentes que
  el documento pudo haber cambiado (esos no se tocan: se revisan en Jira).
  Revise y edite cada caso, pulse «Vista previa» y luego «Confirmar creación en Jira».
  Solo se crean Sub Tests nuevos en el Test Execution del agente; no cambia estados
  ni edita casos existentes. Los creados aparecen de inmediato en «Ejecutar».
  Usa Groq: un documento largo gasta parte de la cuota diaria. Un Google Docs se
  descarga antes como PDF o Word (Archivo › Descargar).
  Desde PowerShell: `npm run generar -- --agente finanzas --documento "ruta.pdf"`.
  - **Agente sin Test Execution** (p. ej. Trámites con mi DUI): se puede analizar la ficha y
    descargar el borrador, pero no crear casos en Jira. En «1. Agente» aparece «Crear Test
    Execution»: escriba el nombre (por defecto «GOOG-486 | Ejecución de Prueba QA»), confirme y
    el panel lo crea en Jira (tipo Test Execution, en la épica de la historia del agente y
    vinculado a ella). Queda guardado en `agentes-te.json`: súbalo a git para el equipo.
  - **Limpiar** quita el documento y la propuesta del agente; **Marcar todos / Desmarcar todos**
    y el paginado de 10 están en «3. Revise la propuesta».
  - **Desde mi Excel** (tercera opción en «2. Origen de los casos»): cargue sus propios casos
    con la plantilla Excel.
    1. «Descargar plantilla vacía», o «Descargar Excel del agente (con sus casos)» para
       partir de los que ya tiene. Un caso por fila: obligatorio *Mensaje del usuario* y
       *Resultado esperado*; opcional Código (si va vacío se asigna el siguiente C-NN),
       Grupo, Criterios del juez (uno por línea), Precondición, Fuente, Crítico y el Sub Test
       si el caso ya existe en Jira. La hoja «Instrucciones» lo explica con un ejemplo.
    2. Guarde y cierre el Excel, elíjalo y pulse «Revisar Excel». Cada fila queda como
       *Nuevo*, *Ya existe* (mismo código, Sub Test o mensaje: no se cambia),
       *En el sistema, sin Jira* o *Con error* (dice qué falta).
    3. Marque los casos y elija:
       - **Cargar al sistema**: aparecen en «Ejecutar» y se pueden correr ya. Jira no se toca.
       - **Crear en Jira**: vista previa y confirmación; crea Sub Tests nuevos en el Test
         Execution del agente (requiere Test Execution). No cambia estados ni casos existentes.
    «Descargar borrador (Excel)» de la propuesta también sale en este formato: se edita y se
    vuelve a cargar por aquí.
  - **Excel de cada agente**: el mismo archivo de la plantilla sirve para «Actualizar Excel»
    (columnas Estado, Observación y Fecha). Póngalo en `.env.local` como `EXCEL_CASOS_<AGENTE>`
    (`EXCEL_CASOS_DUI`, `EXCEL_CASOS_CONSUMIDOR`, `EXCEL_CASOS_OPINIONES`…). Para crearlo desde
    PowerShell: `npm run plantilla -- --agente dui --carpeta "C:\...\Insumos para pruebas"`.
- **En curso**: avance, contadores y consola en vivo. Puede detener la ejecución.
- **Consola**: cualquier comando del proyecto (`npm run …`), con la salida en vivo.
- **Resultados**: estado de cada caso con su PDF y Word (plantilla GOES), publicar
  en el dashboard y subir la evidencia PASADO a Jira (primero la vista previa,
  luego «Confirmar subida»).
  - Columna **Bug**: en los casos *Con error*, **Redactar bug** compara la respuesta del agente
    con el resultado esperado del Sub Test y la ficha del agente (Claude o Groq, según «Juez»)
    y redacta el bug. Edite el texto, pulse **Vista previa: crear bug en Jira** y luego
    **Confirmar**: se crea el bug en GOOG (padre `BUG_PADRE`, sprint activo; *Asignado* y *QA Assignee*
    se eligen en listas desplegables, por defecto usted),
    enlazado con «Relates» al Sub Test y con el PDF adjunto. La columna muestra los bugs ya
    creados o vinculados a ese Sub Test para no duplicarlos. La descripción va ordenada en
    «Pasos para reproducir» y «Resultado actual» (con vista previa de cómo se verá en Jira), y el
    bug lleva la sección **EVIDENCIA** con las capturas de la ejecución y el PDF del reporte.
    Al crearlo, el Sub Test del caso pasa a **FALLIDO** (casilla «Pasar el Sub Test a FALLIDO»,
    marcada por defecto) y recibe un comentario con el enlace al bug.
    El bug lleva «Fecha de inicio» = el día en que se crea. Al crearlo, el bloque se cierra y la
    columna «Bug» muestra su número. En «Ejecutar», «Redactar bug» de un caso Con error lleva a
    Resultados y abre el bug de su última ejecución.
    Sirve para todos los agentes, también los que se agreguen después: usa la ficha guardada
    del agente («Generar casos») o, si aún no tiene, el campo «Qué hace el agente».
  - **Corregir resultado** (cuando el juez se equivocó): elija el resultado correcto, escriba el
    comentario de QA (obligatorio; «Otro motivo» va siempre y puede marcar además las otras causas).
    Se crea «<caso> · Revisión de QA» (Word + PDF): el mismo reporte de la ejecución con el apartado
    «Revisión de QA» al inicio, sin ningún comentario del juez y con los estados en el resultado de QA
    (CON ERROR → PASADO). El reporte original no se modifica. Si lo corrige a **Pasa** y deja marcada «Actualizar en Jira», tras
    confirmar: el Sub Test pasa a PASADO (FALLIDO → EN PROCESO → PASADO), se adjunta el PDF de la
    revisión y se agrega el comentario de QA con el motivo. «Deshacer» está disponible
    mientras la corrección no se ha subido a Jira (desde «Corregir resultado», «Actualizar en Jira» o
    «Enviar a Jira»); después ya no se puede deshacer.
- **Al terminar** (casillas en Ejecutar; recuerdan su última elección):
  - *Actualizar el Excel de casos*: corre `npm run excel` con el Excel del agente
    (`EXCEL_CASOS_SAS`, `EXCEL_CASOS_FINANZAS`, `EXCEL_CASOS_NEXTGEN`, `EXCEL_CASOS_DUI`,
    `EXCEL_CASOS_CONSUMIDOR`, `EXCEL_CASOS_OPINIONES` en `.env.local`).
    El Excel debe estar cerrado; se guarda una copia de respaldo.
  - *Publicar en el dashboard*: corre `npm run dashboard`. Necesita `DASHBOARD_CARPETA`
    (carpeta de Google Drive para escritorio). Espere a que Drive sincronice y pulse
    «Actualizar» en el dashboard.
  - Ambas cosas también están como botones en **Resultados**.
- **Historial**: ejecuciones de todo el equipo (si usan la misma `PANEL_REGISTRO`).
- **Agregar agente**: nombre, ID del agente en Gemini, Test Execution de Jira,
  prefijo y ficha. Sus casos se traen de los Sub Tests (Jira solo se lee).

### Generar casos desde la HU de Jira

En «Generar casos» › paso 2 › «Desde la HU de Jira»: escriba la clave de la historia (se propone la del
agente, p. ej. GOOG-486) y pulse «Analizar HU». Jira solo se lee.
- Se analizan los criterios de aceptación que definió el PO: cada criterio recibe de 1 a 3 casos
  (positivo y negativo o de borde) y cada caso dice de qué criterio sale (fuente «HU GOOG-486 · CA-2»).
- Los criterios que no se comprueban conversando con el agente (porcentajes de aprobación, registro de
  bugs…) se listan aparte con el motivo.
- Ficha: la que eligió en «Desde mi computadora» («Analizar HU + ficha») o, si no eligió, la ficha
  PDF/Word adjunta a la HU. La ficha manda en los datos. Sin ficha no se inventan montos, plazos ni teléfonos.
- La propuesta se revisa y se crea en Jira igual que la de la ficha (chip «De la HU»).
- Terminal: npm run generar -- --agente dui --hu GOOG-486 (con --documento "ficha.pdf" para HU + ficha).

Pantallas del portal (Inicio de sesión GOOG-406, Registro con Google GOOG-407, Recuperación de contraseña
GOOG-408): solo se generan «Desde la HU de Jira» (las otras opciones quedan desactivadas).
- Cada criterio recibe de 1 a 3 casos funcionales de la pantalla (Positivo, Negativo o Borde) con título,
  precondición, acción del usuario y resultado esperado; todo se puede editar antes de crearlo.
- Se crean como Sub Tests del Test Execution del módulo (GOOG-434, GOOG-450 o GOOG-451) con el mismo
  formato que los existentes (LOGIN-16, GOOGLE-12, RECUP-12…), y se agregan a test/Casos de prueba/casos-portal
  como manuales: aparecen en «Ejecutar» como NO EVALUADO hasta que se automaticen.
- Terminal: npm run generar -- --agente login --hu GOOG-406

«Desde Google Drive»: leer un enlace de Drive necesita que TI cree un acceso de Google (OAuth) para el panel;
mientras tanto, use Drive para escritorio (G:\Mi unidad) desde «Desde mi computadora».

### Resultados del smoke

Después de un smoke, la pestaña Resultados muestra sus casos (SMK-…), con el veredicto «Smoke aprobado /
rechazado», si cada caso es crítico y el Word/PDF del smoke. No tienen Sub Test, bug ni corrección de QA
porque el smoke no toca Jira. Se guardan aparte, en resultados/Smoke/historial-smoke.json.

### Smoke

En Ejecutar › «Smoke», el paso 3 muestra los casos que va a correr (1 repetición, criterios: 100 % de
los críticos y al menos 90 % del total).
- Cree su SAS, Finanzas y NextGen: su smoke propio (casos-smoke/smoke.json, SMK-SAS/FIN/NG-01 a 10).
- Los demás agentes (DUI, Defensa del consumidor, Opiniones y los que se agreguen): smoke automático,
  hasta 10 de sus casos: primero hasta 5 críticos («Nunca debe pasar» o severidad Alta) y luego del
  grupo con menos casos elegidos. Se identifican como SMK-<caso> (p. ej. SMK-OPI-C-31).
- Desde la terminal: node scripts/smoke.mts <agente> (p. ej. opiniones).

### EVIDENCIA del bug

En «Redactar bug», la EVIDENCIA trae las capturas sugeridas de la ejecución. Cada imagen tiene una ✕
para quitarla; «Agregar imagen» (o Ctrl+V sobre las imágenes) suma PNG o JPG propias (máx. 15).
Al crear el bug se adjuntan solo las que quedan, en ese orden, como EVIDENCIA-<caso>-1, -2…

### Pruebas del portal (épica GOOG-1)

Tres tarjetas en el paso 1, una por historia de la épica «Registro e inicio de sesión»:

| Tarjeta | HU | Test Execution | Casos | Automáticos |
|---|---|---|---|---|
| Inicio de sesión | GOOG-406 | GOOG-434 | PORTAL-LOGIN-01 a 15 | LOGIN-01 a 08, 14, 15 |
| Registro con Google | GOOG-407 | GOOG-450 | PORTAL-GOOGLE-01 a 11 | GOOGLE-01, 05, 11 |
| Recuperación de contraseña | GOOG-408 | GOOG-451 | PORTAL-RECUP-01 a 11 | RECUP-01 a 04 |

Son pruebas de pantalla (sin juez ni repeticiones). Los demás casos necesitan cuentas de Google de
prueba, enlaces del correo o bloquear una cuenta: quedan «No evaluado» y se hacen a mano.
RECUP-02 envía 1 correo de recuperación a la cuenta de GOOGLE_EMAIL (no cambia la contraseña).
Desde la terminal: `npm run login`, `npm run google`, `npm run recuperacion`.

### Dashboard

Pestaña **Dashboard**: un resumen de ejecución por agente, leído de Jira (no cambia nada en Jira).
Por cada Test Execution muestra Total CP, Ejecutados, Pasados, Fallidos, Faltantes y Bugs, la dona
de avance, la barra de resultado de los ejecutados, la lista de casos fallidos y faltantes (con
enlace a Jira) y los bugs vinculados con su estado.

- Pasados = PASADO · Fallidos = FALLIDO · Bloqueados = BLOQUEO (cuentan como ejecutados).
- Faltantes = NO EJECUTADO y EN PROCESO. NO APLICA no cuenta en el total.
- Bugs = incidencias de tipo Error o Bug vinculadas al Test Execution o a sus Sub Tests.
- «Actualizar desde Jira» vuelve a leer los datos (si no, se reutilizan por 2 minutos).

## Seguridad

- El panel solo se abre en su computadora (127.0.0.1); nadie de la red puede entrar.
- La consola solo acepta comandos del proyecto (`npm run …`), no comandos de Windows.
- Jira solo se lee; únicamente «Confirmar subida» agrega un comentario con el PDF
  a los Sub Tests PASADO, y nunca cambia estados.
- Una ejecución a la vez por computadora.
