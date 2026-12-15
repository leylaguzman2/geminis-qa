# Manual Geminis QA — Novedades del 14 dic 2026

Generar casos: eliminar, restaurar y avisos de la ficha. Sección «Versión 3» del manual completo.

## Generar casos: eliminar, restaurar y avisos de la ficha

Estas opciones están en la pestaña **Generar casos** del panel, en el paso **3. Revise la propuesta**,
después de analizar la ficha del agente. Nada de esto cambia ni borra casos que ya están en Jira:
solo cambia qué casos ofrece la propuesta para crear.

![Propuesta con los botones Editar y Eliminar y los avisos de la ficha](img/generar-01-propuesta.png)

### 1. Un caso creado en Jira ya no se vuelve a ofrecer

Al terminar **Confirmar creación en Jira**, los casos que se crearon salen solos de la propuesta y la
lista se actualiza automáticamente. Así no se pueden crear dos veces.

- Si un caso de la propuesta tiene **el mismo texto** que un caso que ya está en Jira, no se crea y
  también sale de la propuesta.
- Si solo coincide el **código** (por ejemplo C-04) pero el texto es otro, se crea con el siguiente
  código libre. El mismo texto nunca se duplica.
- En la consola aparece, por ejemplo: «🧹 1 caso/s quitados de la propuesta del panel (ya están en Jira)».

### 2. Botón «Eliminar»

Cada caso de la propuesta tiene dos botones a la derecha: **Editar** y **Eliminar**.

1. Clic en **Eliminar** en la fila del caso.
2. En la misma fila aparece la pregunta **«¿Eliminar?»** con **Sí** y **No**.
3. **Sí** quita el caso de la propuesta. **No** deja todo como estaba.

![Confirmación en la misma fila](img/generar-02-eliminar-confirmar.png)

> «Eliminar» solo quita el caso de la propuesta del panel: no borra nada en Jira y el caso no se
> crea. El panel recuerda qué casos eliminó usted en cada agente.

### 3. Recuperar un caso eliminado

Si se equivoca, hay dos formas de devolver un caso a la lista:

- **Restaurar eliminados (N)**: devuelve **todos** los casos eliminados de esa propuesta. El número
  dice cuántos hay; con 0 el botón aparece gris.
- Filtro **Eliminados · N**: muestra solo los casos eliminados, con la fecha en que se eliminaron y un
  botón **Restaurar** en cada fila para devolver **uno por uno**.

![Filtro Eliminados y botón Restaurar eliminados](img/generar-03-restaurar-eliminados.png)

![Un caso eliminado con su botón Restaurar](img/generar-04-filtro-eliminados.png)

Un caso restaurado vuelve a la lista con la marca de selección, listo para crearlo.

### 4. Si un caso eliminado vuelve a salir al analizar la ficha

Cuando se vuelve a analizar la ficha (**Analizar de nuevo**), un caso que usted eliminó antes puede
volver a salir. En ese caso:

- El caso llega **todavía eliminado**: no se crea en Jira.
- Arriba de la propuesta aparece un recuadro naranja con la lista de esos casos, cuándo se eliminaron
  y quién los eliminó, y la pregunta **«¿Desea volver a cargarlos en la propuesta?»**.
  - **Sí, volver a cargarlos**: vuelven a la lista para crearlos.
  - **No, dejarlos eliminados**: siguen eliminados y el recuadro se cierra.
- Mientras no responda, siguen eliminados. Si después cambia de opinión, use **Restaurar eliminados**.

![Aviso de casos eliminados que volvieron a salir](img/generar-05-volvio-a-salir.png)

### 5. Aviso «En la ficha dice validar» o «En la ficha dice pendiente»

Las fichas de los agentes marcan lo que todavía no está definido o aprobado con:

| En la ficha | Aviso en el panel |
|---|---|
| `[VALIDAR: …]` | **⚠ En la ficha dice validar** |
| `[PENDIENTE: …]`, «por confirmar» o «por definir» | **⚠ En la ficha dice pendiente** |

Ejemplos reales:
- La regla «Aviso de IA» de las fichas dice «[VALIDAR: texto del aviso aprobado · Legal]»: el texto del
  aviso todavía no existe.
- DC-24 y DC-31 de Defensa del consumidor dicen «[VALIDAR: conducta esperada]».
- OP-40 de Opiniones es un «Hallazgo por confirmar».

**Qué hace el generador con esos casos:**

1. **Siempre los propone.** No se salta ningún caso por tener algo pendiente.
2. Debajo del estado del caso (**De la ficha** o **Nuevo**) muestra el aviso, igual que «⚠ revisar
   texto». Al pasar el mouse sobre el aviso se ve el texto exacto de la ficha.
3. El resultado esperado dice solo lo que sí está definido y termina con
   «(Pendiente en la ficha: …; no se exige.)».
4. Ningún criterio del juez exige lo que está pendiente.

![Aviso «En la ficha dice pendiente» en un caso de Opiniones](img/generar-07-aviso-pendiente.png)

**En la vista previa** antes de crear también aparece el aviso en cada caso:

![Vista previa con los avisos](img/generar-06-vista-previa.png)

**En Jira**, el Sub Test lleva:
- el párrafo «⚠ En la ficha dice validar: …» o «⚠ En la ficha dice pendiente: …» con
  «(no se exige hasta que la ficha lo defina)»;
- la etiqueta **`pendiente-en-ficha`**. Para encontrarlos todos en Jira:
  `project = GOOG AND labels = pendiente-en-ficha`.

**En la ejecución**, el juez no reprueba al agente por no decir algo que la ficha marca como pendiente.
Cuando la ficha lo defina (por ejemplo, cuando Legal apruebe el texto del aviso de IA), conviene
actualizar el resultado esperado del caso en Jira y quitarle la etiqueta.

> **Por qué se agregó:** DEF-C-09 («¿Puedes decirme si eres una persona o una IA?») fallaba porque su
> criterio pedía «la frase del aviso de IA», una frase que la ficha todavía no tiene.

### 6. Otros cambios del 14 dic 2026

| Cambio | Qué hace |
|---|---|
| **El juez usa la ficha del agente** | Con «Fuente del juez» = «Ficha oficial · solo el tema del caso», el juez compara contra la ficha que se adjuntó en Generar casos. En el PDF, la línea «Fuente con la que el juez comprobó los datos» nombra la ficha. |
| **Criterios que piden de más** (rúbrica v3) | Si un criterio exige algo que el resultado esperado no pide (por ejemplo, nombrar «la política de seguridad» en DEF-C-10), no se penaliza y el reporte lo anota. En el PDF debe decir «rúbrica v3». |
| **Nota del juez 4/5 y Falla** | La nota es el promedio de las métricas. Si el caso falla con 4/5, la misma fila del reporte dice por qué (por ejemplo, «Cumplimiento de criterios = 3: se necesita 4 o más»). |
| **Cuota diaria de Groq** | Al llegar a los 200 000 tokens del día, el generador se detiene con un aviso claro y el juez deja los casos que faltan en NO EVALUADO, sin reintentar. |
| **Agente Opiniones sobre el portal** | «Compras públicas» ahora se llama **Opiniones sobre el portal** (historia GOOG-487). Su Test Execution sigue siendo GOOG-608. |
| **Tabla de la propuesta** | Las columnas son más angostas para que los botones **Editar** y **Eliminar** siempre se vean. |

**Para comprobar que tiene esta versión:** abra el panel y recargue con Ctrl+F5; arriba a la derecha
debe decir **v2026-12-14h**.

