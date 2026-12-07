# Sesión del portal de QA (26 nov 2026)

Copie la carpeta geminys-qa de este zip sobre su proyecto y acepte reemplazar (5 archivos).

Qué cambia:
- La sesión guardada queda "marcada" con su portal (auth/sesion-info.json). Si BASE_URL o la
  instancia cambian, npm run auth ya no reutiliza la sesión vieja: borra las cookies y entra limpio.
- npm run auth sabe elegir la sesión en la pantalla «Elegir una cuenta» de Google Cloud.
- npm run sesion usa un perfil de Chrome por portal y solo guarda si ve los agentes del portal de QA.
- Ids por defecto del portal de QA: SAS 8231967372710413740, NextGen 1606491557083703299.
  Finanzas personales queda pendiente: ponga AGENTE_FINANZAS_ID en .env.local.

Después de copiar:
    npm run auth
    npm run caso SAS-COM-04
