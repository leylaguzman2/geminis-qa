# Actualización al nuevo «Cree su SAS» (24 nov 2026)

Copia estos archivos sobre tu carpeta `geminys-qa` (reemplazan a los actuales).
No incluye `.env.local`, `auth/` ni `node_modules`: esos se quedan como están en tu PC.

| Archivo | Cambio |
|---|---|
| `test/utils/agentes.ts` | **Cree su SAS** apunta al agente nuevo (id `14171612121478543257`, ícono naranja). Los ids se pueden cambiar sin tocar código con `AGENTE_SAS_ID` / `AGENTE_FINANZAS_ID` en `.env.local`. |
| `test/pageobjects/chat-agente.page.ts` | El encabezado de cada respuesta acepta **"Gemini respondió"** (versión anterior) y **"Gemini ha respondido"** (versión nueva), tanto al esperar la respuesta como al leerla. |
| `.env.example` | Sin la clave de Groq (quedaba expuesta), correo corregido y los dos ids nuevos. |
| `README.md`, `CLAUDE.md`, `docs/manual.md` | Id, descripción y selector del agente nuevo. |

**El juez no cambia:** `test/utils/juez.ts` y su llamada en `casos-agentes.spec.ts` siguen igual. Cada repetición se
sigue calificando contra `esperado` con la función del agente de `agentes.ts`. Necesita la `GROQ_API_KEY` nueva
en `.env.local`; sin ella los casos quedan NO EVALUADO.

## Pasos en tu PC (PowerShell)

1. Copia los archivos de esta carpeta sobre `C:\Users\Usuario\Desktop\geminys-qa`.
2. En `.env.local` agrega (o cambia) estas líneas y pon tu clave NUEVA de Groq:
   ```
   AGENTE_SAS_ID=14171612121478543257
   AGENTE_FINANZAS_ID=4497583175443732261
   GROQ_API_KEY=<tu clave nueva>
   ```
3. Confirma que el agente y el selector funcionan:
   ```
   cd C:\Users\Usuario\Desktop\geminys-qa
   npm run explorar
   ```
4. Corre un solo caso con juez:
   ```
   npm run caso SAS-COM-06
   ```
   En consola debe aparecer «⚖️ Nota del juez: …/5».
