// Archivo donde se guarda la sesión de Google tras el login manual (npm run auth).
// Contiene cookies de la cuenta: está en .gitignore, nunca se sube a git.
export const ARCHIVO_SESION = 'auth/sesion.json'

// piloto.geminisv.com solo es la puerta de entrada: tras los dos logins la app
// (Gemini Enterprise) vive en vertexaisearch.cloud.google. Esta es la página
// "Agentes" donde aparecen "Cree su SAS" y los demás agentes de la organización.
export const URL_AGENTES = process.env.AGENTES_URL ||
    'https://vertexaisearch.cloud.google/us/home/cid/6629224b-eb48-4011-a96e-617c19a1b0dc/r/agents'
export const HOST_APP = 'vertexaisearch.cloud.google'
