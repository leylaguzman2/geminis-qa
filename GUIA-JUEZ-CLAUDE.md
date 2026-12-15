# Juez con Claude (suscripción) o Groq

El juez puede calificar con **Claude, usando su suscripción** (Pro, Max, Ultra, Team o
Enterprise), o con **Groq**, como antes. Las instrucciones del juez son las mismas con los
dos: rúbrica v3, criterios por su sentido, lo que pide de más no se penaliza, lo pendiente
en la ficha no se exige, y la ficha del agente como fuente.

## Cómo se elige

En el panel, en **Ejecutar**, sección **«Juez: ¿quién califica los casos?»**:

| Opción | Qué hace |
|---|---|
| **Automático** (recomendado) | Claude si esta computadora tiene Claude Code con sesión; si no, Groq. |
| **Claude · su suscripción** | Siempre Claude. Sin sesión, los casos quedan NO EVALUADO. |
| **Groq** | Siempre Groq (GROQ_API_KEY). |

Debajo se ve si Claude y Groq están listos y quién va a calificar. El valor inicial sale de
`JUEZ_PROVEEDOR` en `.env.local` (`auto` si no está). En la terminal también vale:
`JUEZ_PROVEEDOR=claude`, `groq` o `auto`.

Así, en el equipo, quien tiene cuenta de Claude califica con Claude y quien no, con Groq,
sin cambiar nada. El reporte dice qué juez se usó: «Juez: Claude sonnet (suscripción)» o
«Juez: openai/gpt-oss-120b (Groq)».

## Instalar Claude Code (una vez por computadora)

1. En PowerShell (sin permisos de administrador):
   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```
2. Abra **otra** ventana de PowerShell y revise: `claude --version`
3. Inicie sesión con la cuenta de **su** suscripción: `claude auth login`
   (o escriba `claude`, siga los pasos del navegador y salga con `/exit`).
4. Revise: `claude auth status` (debe decir que hay sesión).
5. Cierre el panel (Ctrl+C), ábralo de nuevo y recargue con Ctrl+F5.
   En la consola sale: «⚖️ Juez: automático → Claude sonnet (suscripción)».

Cada persona usa **su propia cuenta**: la suscripción no se comparte.

## Opciones en .env.local

| Variable | Para qué |
|---|---|
| `JUEZ_PROVEEDOR` | `auto` (por defecto), `claude` o `groq` |
| `CLAUDE_MODELO` | `sonnet` (recomendado), `opus` (más preciso, gasta más) o `haiku` |
| `CLAUDE_ESFUERZO` | `low`, `medium` o `high`. Vacío = el «Razonamiento del juez» del panel |
| `CLAUDE_TIMEOUT_MS` | Tiempo máximo por calificación (por defecto 300000 = 5 min) |
| `CLAUDE_COMANDO` | Ruta de `claude.exe` si «claude» no se encuentra |
| `GENERAR_PROVEEDOR` | Quién genera los casos: `auto` (por defecto), `claude` o `groq`. El panel también lo deja elegir en «¿Quién genera los casos?» |

## Diferencias con Groq

- **Límite:** usa el límite de uso de su plan (el mismo de claude.ai y Claude Code), no los
  200,000 tokens diarios de Groq. Si se acaba, los casos quedan NO EVALUADO con la hora en
  que se renueva; mientras tanto puede elegir «Juez: Groq».
- **Nota:** con Claude no se puede fijar la temperatura en 0: la nota puede variar un poco
  entre ejecuciones (para eso están las repeticiones).
- **Tiempo:** cada calificación tarda unos segundos más.
- **Generar casos** puede usar Claude o Groq: «¿Quién genera los casos?» en el panel
  (Automático = Claude si tiene sesión; si no, Groq). Las instrucciones son las mismas.
- **Usuario simulado** sigue con Groq (necesita GROQ_API_KEY).

## Seguridad

- Claude se llama **sin herramientas ni MCP**, sin guardar la sesión y desde una carpeta
  vacía: solo lee el caso y devuelve la calificación.
- Si existe `ANTHROPIC_API_KEY` en el entorno, el juez la quita para usar la suscripción
  (no una API key de pago).
